import { createError } from 'h3'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * The founder console acts across every organization on the instance, so its
 * gate is the thing worth testing hardest: who gets in (allowlist + verified
 * email), what everyone else sees (a 404, never a hint), and what a mutation
 * additionally needs (same origin, a recent sign-in). The pilot tests prove a
 * time-boxed plan actually ends and never touches Stripe-managed rows.
 */

const envState = { FOUNDER_EMAILS: 'founder@reqcore.com, Second@Reqcore.com' as string | undefined }
vi.mock('../../server/utils/env', () => ({
  env: new Proxy({}, { get: (_, key: string) => (envState as Record<string, unknown>)[key] }),
  STRIPE_BILLING_ENV_KEYS: [],
  isStripeBillingConfigured: () => false,
}))

const limiterCalls: unknown[] = []
let session: any = null
let headers: Record<string, string | undefined> = {}

// Stubbed at module level: the imports below run before any hook would.
{
  vi.stubGlobal('createError', createError)
  vi.stubGlobal('createRateLimiter', () => {
    const limiter = async (event: unknown) => { limiterCalls.push(event) }
    limiter.record = () => {}
    return limiter
  })
  vi.stubGlobal('getCachedSession', async () => session)
  vi.stubGlobal('getRequestURL', () => new URL('https://app.reqcore.com/api/founder/workspaces'))
  vi.stubGlobal('getHeader', (_event: unknown, name: string) => headers[name])
  vi.stubGlobal('appBaseUrl', () => 'https://app.reqcore.com')
  vi.stubGlobal('getClientIp', () => '203.0.113.7')
}

const access = await import('../../server/utils/founder-access')
const { requireFounder } = await import('../../server/utils/founder')
const plan = await import('../../server/utils/billing/plan')

function founderSession(overrides: { email?: string, emailVerified?: boolean, createdAt?: Date } = {}) {
  return {
    user: {
      id: 'user_founder',
      email: overrides.email ?? 'founder@reqcore.com',
      emailVerified: overrides.emailVerified ?? true,
    },
    session: { createdAt: overrides.createdAt ?? new Date() },
  }
}

const event = {} as any

async function statusOf(promise: Promise<unknown>): Promise<number | 'ok'> {
  try {
    await promise
    return 'ok'
  }
  catch (error) {
    return (error as { statusCode: number }).statusCode
  }
}

beforeEach(() => {
  envState.FOUNDER_EMAILS = 'founder@reqcore.com, Second@Reqcore.com'
  session = null
  headers = {}
  limiterCalls.length = 0
})

describe('founder allowlist', () => {
  it('normalizes case and whitespace and drops junk entries', () => {
    expect([...access.parseFounderEmails(' A@x.com ,b@Y.com,,nonsense, ')]).toEqual(['a@x.com', 'b@y.com'])
  })

  it('is empty — and so denies everyone — when unset', () => {
    expect(access.parseFounderEmails(undefined).size).toBe(0)
    expect(access.isFounderUser({ email: 'founder@reqcore.com', emailVerified: true }, access.parseFounderEmails(''))).toBe(false)
  })

  it('requires a verified email, matched case-insensitively', () => {
    const allowlist = access.parseFounderEmails('founder@reqcore.com')
    expect(access.isFounderUser({ email: 'FOUNDER@reqcore.com', emailVerified: true }, allowlist)).toBe(true)
    expect(access.isFounderUser({ email: 'founder@reqcore.com', emailVerified: false }, allowlist)).toBe(false)
    expect(access.isFounderUser({ email: 'founder@reqcore.com' }, allowlist)).toBe(false)
    expect(access.isFounderUser({ email: 'founder@reqcore.com.evil.io', emailVerified: true }, allowlist)).toBe(false)
  })
})

describe('session freshness', () => {
  const now = new Date('2026-11-01T12:00:00Z')

  it('accepts a sign-in inside the window and refuses one outside it', () => {
    const inside = new Date(now.getTime() - access.FOUNDER_SESSION_MAX_AGE_MS + 1000)
    const outside = new Date(now.getTime() - access.FOUNDER_SESSION_MAX_AGE_MS - 1000)
    expect(access.isFreshFounderSession(inside, now)).toBe(true)
    expect(access.isFreshFounderSession(outside, now)).toBe(false)
  })

  it('refuses a missing or unparseable timestamp', () => {
    expect(access.isFreshFounderSession(null, now)).toBe(false)
    expect(access.isFreshFounderSession('not a date', now)).toBe(false)
  })
})

describe('same-origin check', () => {
  const allowed = ['https://app.reqcore.com']

  it('accepts only an exact origin match', () => {
    expect(access.isSameOriginRequest('https://app.reqcore.com', allowed)).toBe(true)
    expect(access.isSameOriginRequest('https://evil.example', allowed)).toBe(false)
    expect(access.isSameOriginRequest('https://app.reqcore.com.evil.example', allowed)).toBe(false)
    expect(access.isSameOriginRequest('http://app.reqcore.com', allowed)).toBe(false)
  })

  it('refuses a missing or malformed Origin', () => {
    expect(access.isSameOriginRequest(undefined, allowed)).toBe(false)
    expect(access.isSameOriginRequest('null', allowed)).toBe(false)
  })
})

describe('requireFounder', () => {
  it('answers 404 to a signed-out caller', async () => {
    expect(await statusOf(requireFounder(event))).toBe(404)
  })

  it('answers 404 — not 403 — to a signed-in user who is not a founder', async () => {
    session = founderSession({ email: 'customer@company.com' })
    expect(await statusOf(requireFounder(event))).toBe(404)
  })

  it('answers 404 to an allowlisted address that is not verified', async () => {
    session = founderSession({ emailVerified: false })
    expect(await statusOf(requireFounder(event))).toBe(404)
  })

  it('answers 404 to everyone when FOUNDER_EMAILS is unset', async () => {
    envState.FOUNDER_EMAILS = undefined
    session = founderSession()
    expect(await statusOf(requireFounder(event))).toBe(404)
  })

  it('lets a verified founder read', async () => {
    session = founderSession({ email: 'second@reqcore.com' })
    expect(await statusOf(requireFounder(event))).toBe('ok')
  })

  it('refuses a mutation without an Origin header', async () => {
    session = founderSession()
    expect(await statusOf(requireFounder(event, { mutation: true }))).toBe(403)
  })

  it('refuses a cross-origin mutation', async () => {
    session = founderSession()
    headers = { origin: 'https://evil.example' }
    expect(await statusOf(requireFounder(event, { mutation: true }))).toBe(403)
  })

  it('asks for a fresh sign-in when the session is old', async () => {
    session = founderSession({ createdAt: new Date(Date.now() - access.FOUNDER_SESSION_MAX_AGE_MS - 60_000) })
    headers = { origin: 'https://app.reqcore.com' }
    try {
      await requireFounder(event, { mutation: true })
      expect.unreachable()
    }
    catch (error) {
      expect((error as { statusCode: number }).statusCode).toBe(401)
      expect((error as { data: { code: string } }).data.code).toBe(access.FOUNDER_REAUTH_CODE)
    }
  })

  it('lets a fresh same-origin mutation through the rate limiter', async () => {
    session = founderSession()
    headers = { origin: 'https://app.reqcore.com' }
    expect(await statusOf(requireFounder(event, { mutation: true }))).toBe('ok')
    expect(limiterCalls).toHaveLength(1)
  })
})

describe('pilot expiry', () => {
  const past = new Date(Date.now() - 60_000)
  const future = new Date(Date.now() + 24 * 60 * 60 * 1000)

  it('grants the pilot tier until trialEnd', () => {
    expect(plan.tierFromSubscriptionRows([
      { plan: 'solo', status: 'trialing', stripeSubscriptionId: null, trialEnd: future },
    ])).toBe('solo')
  })

  it('falls back to free once trialEnd has passed', () => {
    expect(plan.tierFromSubscriptionRows([
      { plan: 'solo', status: 'trialing', stripeSubscriptionId: null, trialEnd: past },
    ])).toBe('free')
  })

  it('falls back to what else the org holds, not straight to free', () => {
    expect(plan.tierFromSubscriptionRows([
      { plan: 'team', status: 'trialing', stripeSubscriptionId: null, trialEnd: past },
      { plan: 'grandfathered', status: 'active', stripeSubscriptionId: null },
    ])).toBe('grandfathered')
  })

  it('never expires a Stripe-managed trial — Stripe owns that lifecycle', () => {
    expect(plan.tierFromSubscriptionRows([
      { plan: 'solo', status: 'trialing', stripeSubscriptionId: 'sub_123', trialEnd: past },
    ])).toBe('solo')
  })

  it('leaves open-ended manual rows alone', () => {
    expect(plan.tierFromSubscriptionRows([
      { plan: 'agency', status: 'active', stripeSubscriptionId: null, trialEnd: past },
    ])).toBe('agency')
  })

  it('drops role packs along with an expired pilot', () => {
    expect(plan.entitlementFromSubscriptionRows([
      { plan: 'solo', status: 'trialing', stripeSubscriptionId: null, trialEnd: past, extraRoleSlots: 3 },
    ])).toEqual({ tier: 'free', extraRoleSlots: 0 })
  })
})

// ── Workspace operations ──────────────────────────────────────────────

/**
 * A db stub for the workspace service: each `select` chain resolves to the
 * next queued result; writes are recorded.
 */
const selectQueue: unknown[][] = []
const writes: { op: string, values?: unknown }[] = []

function chain(result: unknown[]) {
  const node: any = {}
  for (const method of ['from', 'where', 'innerJoin', 'orderBy', 'groupBy']) node[method] = () => node
  node.limit = () => Promise.resolve(result)
  node.then = (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) => Promise.resolve(result).then(resolve, reject)
  return node
}

const tx = {
  delete: () => ({ where: () => { writes.push({ op: 'delete' }); return Promise.resolve() } }),
  insert: () => ({ values: (values: unknown) => { writes.push({ op: 'insert', values }); return Promise.resolve() } }),
  update: () => ({ set: (values: unknown) => ({ where: () => { writes.push({ op: 'update', values }); return Promise.resolve() } }) }),
}

const service = await import('../../server/utils/founder-workspaces')

describe('setFounderWorkspacePlan', () => {
  beforeEach(() => {
    selectQueue.length = 0
    writes.length = 0
    vi.stubGlobal('db', {
      select: () => chain(selectQueue.shift() ?? []),
      transaction: async (fn: (t: typeof tx) => Promise<void>) => fn(tx),
    })
  })

  it('writes a trialing row that ends after the pilot', async () => {
    selectQueue.push([]) // no Stripe rows
    const now = new Date('2026-11-01T12:00:00Z')
    const result = await service.setFounderWorkspacePlan('org_1', 'solo', 30, now)
    expect(result.pilotEndsAt?.toISOString()).toBe('2026-12-01T12:00:00.000Z')
    const insert = writes.find(w => w.op === 'insert')?.values as Record<string, unknown>
    expect(insert).toMatchObject({
      id: 'founder_org_1',
      plan: 'solo',
      referenceId: 'org_1',
      status: 'trialing',
      trialEnd: result.pilotEndsAt,
    })
  })

  it('writes an open-ended active row when no pilot length is given', async () => {
    selectQueue.push([])
    await service.setFounderWorkspacePlan('org_1', 'team', null)
    const insert = writes.find(w => w.op === 'insert')?.values as Record<string, unknown>
    expect(insert).toMatchObject({ plan: 'team', status: 'active', trialEnd: null })
  })

  it('writes no row for free', async () => {
    selectQueue.push([])
    await service.setFounderWorkspacePlan('org_1', 'free', null)
    expect(writes.map(w => w.op)).toEqual(['delete'])
  })

  it('refuses a workspace Stripe is billing', async () => {
    selectQueue.push([{ status: 'active' }])
    await expect(service.setFounderWorkspacePlan('org_1', 'solo', 30)).rejects.toMatchObject({ statusCode: 409 })
    expect(writes).toHaveLength(0)
  })

  it('refuses out-of-range pilots and a pilot on free', async () => {
    await expect(service.setFounderWorkspacePlan('org_1', 'solo', 0)).rejects.toThrow(/between 1 and/)
    await expect(service.setFounderWorkspacePlan('org_1', 'solo', service.MAX_PILOT_DAYS + 1)).rejects.toThrow(/between 1 and/)
    await expect(service.setFounderWorkspacePlan('org_1', 'free', 14)).rejects.toThrow(/Free has no pilot/)
  })
})

describe('handoverWorkspace', () => {
  beforeEach(() => {
    selectQueue.length = 0
    writes.length = 0
    vi.stubGlobal('db', {
      select: () => chain(selectQueue.shift() ?? []),
      transaction: async (fn: (t: typeof tx) => Promise<void>) => fn(tx),
    })
  })

  it('refuses an address that has not joined the workspace', async () => {
    selectQueue.push([])
    await expect(service.handoverWorkspace('org_1', 'prospect@company.com', 'user_founder'))
      .rejects.toThrow(/accept the invitation first/)
    expect(writes).toHaveLength(0)
  })

  it('refuses a member whose email is unverified', async () => {
    selectQueue.push([{ memberId: 'm_p', userId: 'user_p', role: 'admin', emailVerified: false }])
    await expect(service.handoverWorkspace('org_1', 'prospect@company.com', 'user_founder'))
      .rejects.toThrow(/not verified/)
  })

  it('makes the prospect owner and steps the founder down to admin', async () => {
    selectQueue.push([{ memberId: 'm_p', userId: 'user_p', role: 'admin', emailVerified: true }])
    selectQueue.push([{ memberId: 'm_f', role: 'owner' }])
    const result = await service.handoverWorkspace('org_1', 'Prospect@Company.com', 'user_founder')
    expect(result).toEqual({ newOwnerUserId: 'user_p', founderStepsDownTo: 'admin' })
    expect(writes).toEqual([
      { op: 'update', values: { role: 'owner' } },
      { op: 'update', values: { role: 'admin' } },
    ])
  })
})
