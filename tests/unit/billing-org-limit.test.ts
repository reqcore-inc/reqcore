import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { member, subscription } from '../../server/database/schema'
import { getOrganizationLimitStatus } from '../../server/utils/billing/organization-limit'
import { ORGANIZATION_LIMIT_WITHOUT_MULTI_ORG } from '../../shared/billing'
import { OUTBOUND_LIMITS } from '../../shared/abuse-limits'

/**
 * Every tier below Enterprise includes one workspace. Its role cap is worth
 * nothing if a second workspace is a click away, so these tests pin the two
 * things that make the org cap hold *and* the three carve-outs that keep it from
 * hitting people it was never aimed at:
 *
 *  - orgs you were invited into never consume your allowance (the regression
 *    Better Auth's native membership count would have introduced);
 *  - owning an Enterprise org lifts the cap — several workspaces on one login is
 *    what that tier sells;
 *  - a self-hosted instance with no Stripe config is not capped at all.
 *
 * DB is stubbed the same way billing-plan-resolution.test.ts does it: a
 * `db.select(...).from(table).where(...)` chain resolving per table.
 */

interface MemberRow { organizationId: string, role: string }
interface SubRow { referenceId: string, plan: string, status: string }

/** Rows the stub returns for `member`, before the owner-role filter. */
let memberRows: MemberRow[] = []
let subRows: SubRow[] = []

/**
 * The production query filters on `role = 'owner'` in SQL. The stub cannot
 * execute a drizzle predicate, so it applies the same filter itself — which
 * means a test that removes the filter from the query would still pass here.
 * `asserts the filter is present` below covers that gap directly.
 */
const whereArgs: unknown[][] = []

/**
 * Search a drizzle predicate for a bound parameter value. The SQL objects are
 * self-referential (a column points back at its table), so JSON.stringify is
 * not an option — walk it with a seen-set instead.
 */
function bindsValue(node: unknown, value: string, seen = new WeakSet<object>()): boolean {
  if (node === value) return true
  if (typeof node !== 'object' || node === null || seen.has(node)) return false
  seen.add(node)
  return Object.values(node).some(child => bindsValue(child, value, seen))
}

function stubDb() {
  whereArgs.length = 0
  vi.stubGlobal('db', {
    select() {
      return {
        from(table: unknown) {
          return {
            where(...args: unknown[]) {
              whereArgs.push(args)
              if (table === member) return Promise.resolve(memberRows.filter(r => r.role === 'owner'))
              if (table === subscription) return Promise.resolve(subRows)
              return Promise.resolve([])
            },
          }
        },
      }
    },
  })
}

/** Stripe fully configured — the hosted mode where plan limits apply. */
function enableBilling() {
  process.env.STRIPE_SECRET_KEY = 'sk_test_x'
  process.env.STRIPE_WEBHOOK_SECRET = 'whsec_x'
}

function disableBilling() {
  for (const key of Object.keys(process.env)) {
    if (key.startsWith('STRIPE_')) delete process.env[key]
  }
}

const originalEnv = { ...process.env }

beforeEach(() => {
  memberRows = []
  subRows = []
  stubDb()
  enableBilling()
})

afterEach(() => {
  vi.unstubAllGlobals()
  process.env = { ...originalEnv }
})

describe('single-workspace plan cap', () => {
  it('lets a user with no organizations create one', async () => {
    const status = await getOrganizationLimitStatus('u1')
    expect(status.canCreate).toBe(true)
    expect(status.reason).toBeNull()
    expect(status.owned).toBe(0)
  })

  it('refuses a second organization once the allowance is used', async () => {
    memberRows = [{ organizationId: 'org1', role: 'owner' }]

    const status = await getOrganizationLimitStatus('u1')
    expect(status.ownedCapped).toBe(ORGANIZATION_LIMIT_WITHOUT_MULTI_ORG)
    expect(status.canCreate).toBe(false)
    expect(status.reason).toBe('plan-limit')
  })

  it('counts an org with no subscription row at all', async () => {
    memberRows = [{ organizationId: 'org1', role: 'owner' }]
    subRows = []

    expect((await getOrganizationLimitStatus('u1')).reason).toBe('plan-limit')
  })

  it('counts an org whose subscription is canceled', async () => {
    memberRows = [{ organizationId: 'org1', role: 'owner' }]
    subRows = [{ referenceId: 'org1', plan: 'team', status: 'canceled' }]

    expect((await getOrganizationLimitStatus('u1')).reason).toBe('plan-limit')
  })

  it('counts a paid workspace below Enterprise — one is what those tiers include', async () => {
    memberRows = [{ organizationId: 'org1', role: 'owner' }]
    subRows = [{ referenceId: 'org1', plan: 'team', status: 'active' }]

    const status = await getOrganizationLimitStatus('u1')
    expect(status.ownedCapped).toBe(1)
    expect(status.canCreate).toBe(false)
    expect(status.reason).toBe('plan-limit')
  })
})

describe('carve-outs', () => {
  it('does not count organizations the user was merely invited into', async () => {
    // The exact regression Better Auth's numeric organizationLimit would cause:
    // accepting a colleague's invitation must not cost you your own workspace.
    memberRows = [
      { organizationId: 'org1', role: 'member' },
      { organizationId: 'org2', role: 'admin' },
    ]

    const status = await getOrganizationLimitStatus('u1')
    expect(status.owned).toBe(0)
    expect(status.canCreate).toBe(true)
  })

  it('asserts the owner-role filter is actually part of the member query', async () => {
    memberRows = [{ organizationId: 'org1', role: 'owner' }]
    await getOrganizationLimitStatus('u1')

    // The stub filters by role itself, so without this the query could drop its
    // own predicate and every membership would silently count again.
    expect(bindsValue(whereArgs[0], 'owner')).toBe(true)
  })

  it('lifts the cap for a user who owns an Enterprise workspace', async () => {
    // Several workspaces on one login — one per client or subsidiary — is the
    // Enterprise case, so an org on that tier consumes nothing.
    memberRows = [{ organizationId: 'org1', role: 'owner' }]
    subRows = [{ referenceId: 'org1', plan: 'agency', status: 'active' }]

    const status = await getOrganizationLimitStatus('u1')
    expect(status.owned).toBe(1)
    expect(status.ownedCapped).toBe(0)
    expect(status.canCreate).toBe(true)
  })

  it('treats a grandfathered org as exempt, like the lifetime role cap does', async () => {
    memberRows = [{ organizationId: 'org1', role: 'owner' }]
    subRows = [{ referenceId: 'org1', plan: 'grandfathered', status: 'active' }]

    expect((await getOrganizationLimitStatus('u1')).canCreate).toBe(true)
  })

  it('blocks the third org when one is on a capped paid tier and one is free', async () => {
    memberRows = [
      { organizationId: 'org1', role: 'owner' },
      { organizationId: 'org2', role: 'owner' },
    ]
    subRows = [{ referenceId: 'org1', plan: 'scale', status: 'active' }]

    const status = await getOrganizationLimitStatus('u1')
    expect(status.ownedCapped).toBe(2)
    expect(status.reason).toBe('plan-limit')
  })

  it('does not cap a licensed Enterprise self-host with no Stripe configuration', async () => {
    disableBilling()
    vi.stubEnv('REQCORE_EDITION', 'ee')
    try {
      memberRows = [{ organizationId: 'org1', role: 'owner' }]
      const status = await getOrganizationLimitStatus('u1')
      expect(status.canCreate).toBe(true)
      expect(status.planLimit).toBeNull()
    }
    finally {
      vi.unstubAllEnvs()
    }
  })

  it('keeps one owned workspace per user on a Community Edition self-host', async () => {
    disableBilling()
    vi.stubEnv('REQCORE_EDITION', 'ce')
    try {
      memberRows = [{ organizationId: 'org1', role: 'owner' }]
      const status = await getOrganizationLimitStatus('u1')
      expect(status.canCreate).toBe(false)
      expect(status.reason).toBe('plan-limit')

      memberRows = []
      expect((await getOrganizationLimitStatus('u1')).canCreate).toBe(true)
    }
    finally {
      vi.unstubAllEnvs()
    }
  })
})

describe('abuse ceiling', () => {
  it('refuses beyond the all-tier ceiling even when every org is paid', async () => {
    memberRows = Array.from({ length: OUTBOUND_LIMITS.maxOrganizationsPerUser }, (_, i) => ({
      organizationId: `org${i}`,
      role: 'owner',
    }))
    subRows = memberRows.map(r => ({ referenceId: r.organizationId, plan: 'scale', status: 'active' }))

    const status = await getOrganizationLimitStatus('u1')
    expect(status.canCreate).toBe(false)
    // Not 'plan-limit': no demo lifts this one, so the UI must not sell it as one.
    expect(status.reason).toBe('abuse-ceiling')
  })

  it('applies the ceiling on a self-hosted instance too', async () => {
    disableBilling()
    memberRows = Array.from({ length: OUTBOUND_LIMITS.maxOrganizationsPerUser }, (_, i) => ({
      organizationId: `org${i}`,
      role: 'owner',
    }))

    expect((await getOrganizationLimitStatus('u1')).reason).toBe('abuse-ceiling')
  })
})
