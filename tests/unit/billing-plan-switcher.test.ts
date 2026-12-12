import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { subscription } from '../../server/database/schema'
import {
  SWITCHABLE_TIERS,
  isPlanSwitcherEnabled,
  isSwitchableTier,
  setOrgDevPlan,
} from '../../server/utils/billing/plan-switcher'

/**
 * The plan switcher hands out paid entitlements for free, so the only thing that
 * keeps it safe is the environment gate. These tests pin that gate — especially
 * the Railway case, where a preview deploy runs a production build and so
 * NODE_ENV cannot be the thing that decides.
 *
 * The write path is covered too, since "free" is expressed as the *absence* of a
 * row: an insert there would silently leave the org on its old tier.
 */

const ORIGINAL_ENV = { ...process.env }

afterEach(() => {
  process.env = { ...ORIGINAL_ENV }
  vi.unstubAllGlobals()
})

describe('isPlanSwitcherEnabled', () => {
  it('is on in local development', () => {
    delete process.env.RAILWAY_ENVIRONMENT_NAME
    process.env.NODE_ENV = 'development'
    expect(isPlanSwitcherEnabled()).toBe(true)
  })

  it('is off for a self-hosted production build', () => {
    delete process.env.RAILWAY_ENVIRONMENT_NAME
    process.env.NODE_ENV = 'production'
    expect(isPlanSwitcherEnabled()).toBe(false)
  })

  it('is on in a Railway PR environment despite NODE_ENV=production', () => {
    process.env.NODE_ENV = 'production'
    for (const name of ['pr-42', 'PR-42', 'preview-feature-x']) {
      process.env.RAILWAY_ENVIRONMENT_NAME = name
      expect(isPlanSwitcherEnabled()).toBe(true)
    }
  })

  it('is off on Railway production', () => {
    process.env.NODE_ENV = 'production'
    for (const name of ['production', 'Production', 'prod']) {
      process.env.RAILWAY_ENVIRONMENT_NAME = name
      expect(isPlanSwitcherEnabled()).toBe(false)
    }
  })

  it('is off on a named Railway environment that is not a preview, even with NODE_ENV unset', () => {
    delete process.env.NODE_ENV
    process.env.RAILWAY_ENVIRONMENT_NAME = 'staging'
    expect(isPlanSwitcherEnabled()).toBe(false)
  })
})

describe('isSwitchableTier', () => {
  it('accepts every tier with a role limit and nothing else', () => {
    for (const tier of SWITCHABLE_TIERS) expect(isSwitchableTier(tier)).toBe(true)
    for (const bogus of ['enterprise', '', 'FREE', null, 7]) {
      expect(isSwitchableTier(bogus)).toBe(false)
    }
  })
})

describe('setOrgDevPlan', () => {
  let deletes: number
  let inserted: Record<string, unknown>[]

  beforeEach(() => {
    deletes = 0
    inserted = []

    vi.stubGlobal('db', {
      delete: () => ({ where: async () => { deletes++ } }),
      insert: (table: unknown) => ({
        values: async (values: Record<string, unknown>) => {
          expect(table).toBe(subscription)
          inserted.push(values)
        },
      }),
      // resolveOrgPlanId reads the rows back; report whatever was inserted.
      select: () => ({
        from: () => ({
          where: async () => inserted.map(row => ({ plan: row.plan, status: row.status })),
        }),
      }),
    })
  })

  it('writes an active row for a paid tier and resolves to it', async () => {
    const tier = await setOrgDevPlan('org_1', 'team')

    expect(tier).toBe('team')
    expect(deletes).toBe(1)
    expect(inserted).toHaveLength(1)
    expect(inserted[0]).toMatchObject({
      id: 'devplan_org_1',
      plan: 'team',
      referenceId: 'org_1',
      status: 'active',
    })
    // A Stripe id would make the billing endpoint reconcile this fake row
    // against the real Stripe account.
    expect(inserted[0]).not.toHaveProperty('stripeSubscriptionId')
  })

  it('expresses free as no row at all', async () => {
    const tier = await setOrgDevPlan('org_1', 'free')

    expect(tier).toBe('free')
    expect(deletes).toBe(1)
    expect(inserted).toHaveLength(0)
  })
})
