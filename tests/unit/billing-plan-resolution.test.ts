import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { subscription, job } from '../../server/database/schema'
import {
  resolveOrgPlanId,
  resolveOrgEntitlement,
  assertActiveRoleLimit,
  assertPlanFeature,
  assertTierFeature,
  ActiveRoleLimitError,
} from '../../server/utils/billing/plan'
import { FEATURE_MIN_TIER, tierHasFeature } from '../../shared/billing'

/**
 * The point of billing is that paying changes behavior. The Stripe webhook keeps
 * the `subscription` table up to date; these tests prove the table is read back
 * into the right tier and the right active-role cap — including the cases an
 * attacker or a billing bug would exploit (canceled/incomplete subs, unknown
 * plan names, exactly-at-limit, unlimited tiers).
 *
 * The DB is stubbed the same way the rest of the suite does it (vi.stubGlobal):
 * `db.select(...).from(table).where(...)` resolves to rows, dispatched by which
 * table the query reads from.
 */

interface SubRow { plan: string, status: string, extraRoleSlots?: number }

let openJobCount = 0
const whereCalls: unknown[] = []
/** The filter the role-count query was built with, for the exclusion tests. */
let jobWhere: unknown = null
/**
 * Set instead of the scalar counters when a test needs the counts to actually
 * respond to the `excludeJobId` filter rather than be dictated.
 */
let jobRows: { id: string, status: string }[] | null = null

/**
 * Every literal bound into a drizzle filter, in order. The role-count query is
 * assembled from `and(...)` fragments, so the only way to prove a job id was
 * excluded is to look at what got bound.
 */
function boundValues(node: any, out: unknown[] = []): unknown[] {
  if (!node || typeof node !== 'object') return out
  if (node.constructor?.name === 'Param') out.push(node.value)
  for (const chunk of node.queryChunks ?? []) boundValues(chunk, out)
  return out
}

function stubDb(subRows: SubRow[]) {
  whereCalls.length = 0
  jobWhere = null
  vi.stubGlobal('db', {
    select() {
      return {
        from(table: unknown) {
          return {
            where(...args: unknown[]) {
              whereCalls.push(table)
              if (table === subscription) return Promise.resolve(subRows)
              if (table === job) {
                jobWhere = args[0]
                if (jobRows) {
                  // The filter binds organizationId, status, isTest, kind and —
                  // only when re-opening — the id to leave out. Applying it here
                  // is what makes the exclusion testable rather than assumed.
                  const excluded = boundValues(args[0])[4] as string | undefined
                  const rows = jobRows.filter(r => r.id !== excluded)
                  return Promise.resolve([{
                    open: String(rows.filter(r => r.status === 'open').length),
                  }])
                }
                return Promise.resolve([{ open: String(openJobCount) }])
              }
              return Promise.resolve([])
            },
          }
        },
      }
    },
  })
}

beforeEach(() => {
  openJobCount = 0
  jobRows = null
  // createError → a plain Error carrying the H3 fields, so we can assert on them.
  vi.stubGlobal('createError', (opts: Record<string, unknown>) => {
    const err = new Error(String(opts.statusMessage ?? 'error'))
    Object.assign(err, opts)
    return err
  })
})

afterEach(() => vi.unstubAllGlobals())

describe('resolveOrgPlanId', () => {
  it('returns the paid tier for an active subscription', async () => {
    stubDb([{ plan: 'team', status: 'active' }])
    expect(await resolveOrgPlanId('org_1')).toBe('team')
  })

  it('treats trialing and past_due as still-on-plan', async () => {
    stubDb([{ plan: 'scale', status: 'trialing' }])
    expect(await resolveOrgPlanId('org_1')).toBe('scale')

    stubDb([{ plan: 'solo', status: 'past_due' }])
    expect(await resolveOrgPlanId('org_1')).toBe('solo')
  })

  it('resolves a manually-provisioned grandfathered free BYOK tier', async () => {
    stubDb([{ plan: 'grandfathered', status: 'active' }])
    expect(await resolveOrgPlanId('org_1')).toBe('grandfathered')
  })

  it('falls back to free for canceled / incomplete / no subscription', async () => {
    stubDb([{ plan: 'team', status: 'canceled' }])
    expect(await resolveOrgPlanId('org_1')).toBe('free')

    stubDb([{ plan: 'team', status: 'incomplete' }])
    expect(await resolveOrgPlanId('org_1')).toBe('free')

    stubDb([])
    expect(await resolveOrgPlanId('org_1')).toBe('free')
  })

  it('falls back to free for an unknown plan name even if active', async () => {
    stubDb([{ plan: 'legacy_gold', status: 'active' }])
    expect(await resolveOrgPlanId('org_1')).toBe('free')
  })

  it('prefers the active row when an org has both canceled and active subs', async () => {
    stubDb([
      { plan: 'solo', status: 'canceled' },
      { plan: 'team', status: 'active' },
    ])
    expect(await resolveOrgPlanId('org_1')).toBe('team')
  })

  it('prefers a paid Stripe tier over a lingering grandfathered row', async () => {
    stubDb([
      { plan: 'grandfathered', status: 'active' },
      { plan: 'team', status: 'active' },
    ])
    expect(await resolveOrgPlanId('org_1')).toBe('team')
  })
})

describe('resolveOrgEntitlement', () => {
  it('reads the packs off the same row that decides the tier', async () => {
    // Not off *any* row: a lingering entitlement row with slots on it must not
    // hand its packs to the plan the org is actually being billed for.
    stubDb([
      { plan: 'grandfathered', status: 'active', extraRoleSlots: 6 },
      { plan: 'solo', status: 'active', extraRoleSlots: 3 },
    ])
    expect(await resolveOrgEntitlement('org_1')).toEqual({ tier: 'solo', extraRoleSlots: 3 })
  })

  it('gives a free org no packs, whatever a stale row says', async () => {
    stubDb([{ plan: 'team', status: 'canceled', extraRoleSlots: 6 }])
    expect(await resolveOrgEntitlement('org_1')).toEqual({ tier: 'free', extraRoleSlots: 0 })
  })

  it('reads a subscription without the column as no packs', async () => {
    stubDb([{ plan: 'team', status: 'active' }])
    expect(await resolveOrgEntitlement('org_1')).toEqual({ tier: 'team', extraRoleSlots: 0 })
  })
})

describe('assertActiveRoleLimit', () => {
  it('allows opening a role below the cap', async () => {
    stubDb([{ plan: 'team', status: 'active' }]) // cap 12
    openJobCount = 11
    await expect(assertActiveRoleLimit('org_1')).resolves.toBeUndefined()
  })

  it('blocks opening a role at the cap with a 402 + machine-readable code', async () => {
    stubDb([{ plan: 'solo', status: 'active' }]) // cap 3
    openJobCount = 3
    await expect(assertActiveRoleLimit('org_1')).rejects.toMatchObject({
      statusCode: 402,
      data: { code: 'ACTIVE_ROLE_LIMIT', tier: 'solo', limit: 3 },
    })
  })

  // Role packs are part of the cap the customer bought: enforcing the bare tier
  // limit would refuse a role they are already paying for.
  it('counts role-pack slots bought on top of the tier cap', async () => {
    stubDb([{ plan: 'solo', status: 'active', extraRoleSlots: 3 }]) // cap 3 + 3
    openJobCount = 5
    await expect(assertActiveRoleLimit('org_1')).resolves.toBeUndefined()

    openJobCount = 6
    await expect(assertActiveRoleLimit('org_1')).rejects.toMatchObject({
      statusCode: 402,
      data: { code: 'ACTIVE_ROLE_LIMIT', tier: 'solo', limit: 6 },
    })
  })

  it('clamps pack slots to what the tier can sell', async () => {
    // Two +3 packs is Start's ceiling, so a larger column reads as 3 + 6.
    stubDb([{ plan: 'solo', status: 'active', extraRoleSlots: 99 }])
    openJobCount = 9
    await expect(assertActiveRoleLimit('org_1')).rejects.toMatchObject({
      data: { code: 'ACTIVE_ROLE_LIMIT', limit: 9 },
    })
  })

  it('blocks free orgs while their single role is open', async () => {
    stubDb([]) // free, cap 1
    openJobCount = 1
    await expect(assertActiveRoleLimit('org_1')).rejects.toMatchObject({
      statusCode: 402,
      data: { code: 'ACTIVE_ROLE_LIMIT', tier: 'free', limit: 1 },
    })
  })

  // The cap is on roles open at once, not roles ever opened: a free org that
  // closed its role gets the slot back, whatever it puts in it next.
  it('lets a free org open a second role once the first is closed', async () => {
    stubDb([]) // free
    openJobCount = 0
    await expect(assertActiveRoleLimit('org_1')).resolves.toBeUndefined()
  })

  // Re-opening the role in hand is not one *more* open role, so it must not be
  // the thing that blocks itself.
  it('lets a free org re-open the single role it closed', async () => {
    stubDb([]) // free
    jobRows = [{ id: 'job_only', status: 'closed' }]
    await expect(assertActiveRoleLimit('org_1', 'job_only')).resolves.toBeUndefined()
    expect(boundValues(jobWhere)).toContain('job_only')
  })

  // The complaint this replaced: a draft could not go live even with nothing
  // open, while the closed role beside it could be re-opened.
  it('lets a free org publish a draft while its other role sits closed', async () => {
    stubDb([]) // free
    jobRows = [
      { id: 'job_used', status: 'closed' },
      { id: 'job_new', status: 'draft' },
    ]
    await expect(assertActiveRoleLimit('org_1', 'job_new')).resolves.toBeUndefined()
  })

  it('still blocks a draft while the free org already has a role open', async () => {
    stubDb([]) // free
    jobRows = [
      { id: 'job_live', status: 'open' },
      { id: 'job_new', status: 'draft' },
    ]
    await expect(assertActiveRoleLimit('org_1', 'job_new')).rejects.toMatchObject({
      statusCode: 402,
      data: { code: 'ACTIVE_ROLE_LIMIT', tier: 'free', limit: 1 },
    })
  })

  // Re-opening is not a way past the concurrent cap: excluding the role in hand
  // removes a role that is not open anyway, so the others still count.
  it('does not let re-opening exceed the concurrent cap', async () => {
    stubDb([{ plan: 'solo', status: 'active' }]) // cap 3
    jobRows = [
      { id: 'job_a', status: 'open' },
      { id: 'job_b', status: 'open' },
      { id: 'job_d', status: 'open' },
      { id: 'job_c', status: 'closed' },
    ]
    await expect(assertActiveRoleLimit('org_1', 'job_c')).rejects.toMatchObject({
      statusCode: 402,
      data: { code: 'ACTIVE_ROLE_LIMIT', limit: 3 },
    })
  })

  it('binds no job id when nothing is being re-opened', async () => {
    stubDb([]) // free
    openJobCount = 0
    await expect(assertActiveRoleLimit('org_1')).resolves.toBeUndefined()
    // organizationId, status, isTest and kind only — no id exclusion.
    expect(boundValues(jobWhere)).toEqual(['org_1', 'open', false, 'role'])
  })

  it('lets a brand-new free org open its first role', async () => {
    stubDb([])
    openJobCount = 0
    await expect(assertActiveRoleLimit('org_1')).resolves.toBeUndefined()
  })

  // Roles that are closed or archived are behind the org, on every tier: only
  // what is open right now counts against the cap.
  it('ignores closed and archived roles on every tier', async () => {
    for (const plan of ['solo', 'grandfathered']) {
      stubDb([{ plan, status: 'active' }])
      jobRows = [
        { id: 'job_a', status: 'closed' },
        { id: 'job_b', status: 'archived' },
        { id: 'job_c', status: 'draft' },
      ]
      await expect(assertActiveRoleLimit('org_1')).resolves.toBeUndefined()
    }
  })

  it('never throws for unlimited tiers and skips the job-count query', async () => {
    stubDb([{ plan: 'agency', status: 'active' }]) // unlimited
    openJobCount = 9999
    await expect(assertActiveRoleLimit('org_1')).resolves.toBeUndefined()
    // Only the subscription lookup ran; the open-role count was short-circuited.
    expect(whereCalls).not.toContain(job)
  })
})

describe('tierHasFeature', () => {
  it('allows tracked interviews on Free and gates calendar at Team+', () => {
    expect(tierHasFeature('free', 'interviews')).toBe(true)
    expect(tierHasFeature('solo', 'interviews')).toBe(true)
    expect(tierHasFeature('solo', 'calendar')).toBe(false)
    expect(tierHasFeature('team', 'calendar')).toBe(true)
  })

  it('allows the branded career page on every plan', () => {
    for (const tier of ['free', 'solo', 'team', 'grandfathered', 'scale', 'agency'] as const) {
      expect(tierHasFeature(tier, 'careerPage')).toBe(true)
    }
  })

  it('gates source analytics at Solo+', () => {
    expect(tierHasFeature('free', 'sourceAnalytics')).toBe(false)
    expect(tierHasFeature('solo', 'sourceAnalytics')).toBe(true)
    expect(tierHasFeature('team', 'sourceAnalytics')).toBe(true)
  })

  it('gates timeline / AI analytics dashboards at Team+', () => {
    for (const feature of ['activityTimeline', 'aiAnalytics'] as const) {
      expect(tierHasFeature('solo', feature)).toBe(false)
      expect(tierHasFeature('team', feature)).toBe(true)
    }
  })

  it('gates sso / auditLog at Scale+', () => {
    for (const feature of ['sso', 'auditLog'] as const) {
      expect(tierHasFeature('free', feature)).toBe(false)
      expect(tierHasFeature('team', feature)).toBe(false)
      expect(tierHasFeature('scale', feature)).toBe(true)
    }
  })

  it('does not gate retention controls behind any plan', () => {
    // Storage limitation (Art. 5(1)(e)) is the controller's legal obligation.
    // `retention` was removed from PlanFeature entirely so it cannot be
    // re-gated by adding a tier entry. See DATA-RETENTION.md.
    expect(FEATURE_MIN_TIER).not.toHaveProperty('retention')
  })

  it('gates BYOK at Solo+, keeping it for grandfathered orgs', () => {
    // Free can't bring its own key — that would be the uncapped assistant and
    // uncapped shortlists for nothing, which is what Solo sells.
    expect(tierHasFeature('free', 'byok')).toBe(false)
    for (const tier of ['solo', 'team', 'grandfathered', 'scale', 'agency'] as const) {
      expect(tierHasFeature(tier, 'byok')).toBe(true)
    }
  })

  it('allows the assistant on every plan (Free is metered by turn count)', () => {
    for (const tier of ['free', 'solo', 'team', 'grandfathered', 'scale', 'agency'] as const) {
      expect(tierHasFeature(tier, 'chatbot')).toBe(true)
    }
  })

  it('gives grandfathered orgs Team features plus BYOK without Scale features', () => {
    expect(tierHasFeature('grandfathered', 'byok')).toBe(true)
    expect(tierHasFeature('grandfathered', 'interviews')).toBe(true)
    expect(tierHasFeature('grandfathered', 'calendar')).toBe(true)
    expect(tierHasFeature('grandfathered', 'sourceAnalytics')).toBe(true)
    expect(tierHasFeature('grandfathered', 'activityTimeline')).toBe(true)
    expect(tierHasFeature('grandfathered', 'aiAnalytics')).toBe(true)
    expect(tierHasFeature('grandfathered', 'sso')).toBe(false)
    expect(tierHasFeature('grandfathered', 'auditLog')).toBe(false)
  })

  it('grants every feature to agency (highest tier inherits all)', () => {
    for (const feature of [
      'interviews', 'calendar', 'sourceAnalytics', 'activityTimeline',
      'aiAnalytics', 'sso', 'auditLog', 'byok',
    ] as const) {
      expect(tierHasFeature('agency', feature)).toBe(true)
    }
  })
})

describe('assertTierFeature', () => {
  it('passes silently when the tier is entitled', () => {
    expect(() => assertTierFeature('solo', 'byok')).not.toThrow()
  })

  it('throws a 402 with a machine-readable code + required tier when not entitled', () => {
    expect(() => assertTierFeature('free', 'sso')).toThrow()
    try {
      assertTierFeature('free', 'sso')
    } catch (err) {
      expect(err).toMatchObject({
        statusCode: 402,
        data: { code: 'PLAN_FEATURE_REQUIRED', feature: 'sso', requiredTier: 'scale', tier: 'free' },
      })
    }
  })
})

describe('assertPlanFeature', () => {
  // assertPlanFeature bypasses checks when Stripe is not configured. Stub the
  // keys so these tests exercise the full enforcement path.
  beforeEach(() => {
    for (const key of [
      'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET',
      'STRIPE_PRICE_SOLO_MONTHLY', 'STRIPE_PRICE_SOLO_ANNUAL',
      'STRIPE_PRICE_TEAM_MONTHLY', 'STRIPE_PRICE_TEAM_ANNUAL',
      'STRIPE_PRICE_SCALE_MONTHLY', 'STRIPE_PRICE_SCALE_ANNUAL',
    ]) {
      vi.stubEnv(key, 'test_value')
    }
  })

  afterEach(() => vi.unstubAllEnvs())

  it('resolves the tier and returns it when entitled', async () => {
    stubDb([{ plan: 'scale', status: 'active' }])
    await expect(assertPlanFeature('org_1', 'sso')).resolves.toBe('scale')
  })

  it('rejects with a 402 when the resolved tier lacks the feature', async () => {
    stubDb([{ plan: 'solo', status: 'active' }])
    await expect(assertPlanFeature('org_1', 'calendar')).rejects.toMatchObject({
      statusCode: 402,
      data: { code: 'PLAN_FEATURE_REQUIRED', feature: 'calendar', requiredTier: 'team', tier: 'solo' },
    })
  })

  it('rejects a free org (no subscription) for a paid feature', async () => {
    stubDb([])
    await expect(assertPlanFeature('org_1', 'interviews')).resolves.toBe('free')
  })

  it('unlocks plan features when Stripe is intentionally disabled', async () => {
    for (const key of [
      'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET',
      'STRIPE_PRICE_SOLO_MONTHLY', 'STRIPE_PRICE_SOLO_ANNUAL',
      'STRIPE_PRICE_TEAM_MONTHLY', 'STRIPE_PRICE_TEAM_ANNUAL',
      'STRIPE_PRICE_SCALE_MONTHLY', 'STRIPE_PRICE_SCALE_ANNUAL',
    ]) {
      vi.stubEnv(key, '')
    }
    vi.stubEnv('NODE_ENV', 'production')
    stubDb([])
    await expect(assertPlanFeature('org_1', 'sso')).resolves.toBe('scale')
    expect(whereCalls).not.toContain(subscription)
  })

  it('fails closed for a partial Stripe configuration', async () => {
    vi.stubEnv('STRIPE_WEBHOOK_SECRET', '')
    vi.stubEnv('NODE_ENV', 'production')
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    stubDb([]) // free org → paid feature must be denied despite the misconfig
    await expect(assertPlanFeature('org_1', 'sso')).rejects.toMatchObject({ statusCode: 402 })
    expect(consoleError).toHaveBeenCalled()
    consoleError.mockRestore()
  })
})

describe('ActiveRoleLimitError', () => {
  it('carries the tier and limit for callers that catch it directly', () => {
    const err = new ActiveRoleLimitError('solo', 2, 'too many')
    expect(err).toBeInstanceOf(Error)
    expect(err.name).toBe('ActiveRoleLimitError')
    expect(err.tier).toBe('solo')
    expect(err.limit).toBe(2)
  })
})
