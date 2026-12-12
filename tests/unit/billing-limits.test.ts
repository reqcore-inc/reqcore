import { describe, it, expect } from 'vitest'
import {
  ACTIVE_ROLE_LIMITS,
  activeRoleLimitForTier,
  BILLING_PLAN_IDS,
  getBillingPlan,
  MAX_ROLE_PACKS,
  maxExtraRoleSlots,
  ROLE_PACK_SIZE,
  SELLABLE_BILLING_PLANS,
  showsPoweredByBadge,
  FREE_PLAN_ANALYSIS_LIMIT,
  FREE_PLAN_CANDIDATE_CONVERSATION_LIMIT,
  tierHasFeature,
} from '../../shared/billing'

/**
 * Pure-layer coverage for the limit rules on the 2026-09 price list:
 *  - active-role caps per tier (server/utils/billing/plan.ts reads these)
 *  - role packs on top of those caps (same file)
 *  - the free-plan AI run allowance (server/utils/ai/budget.ts reads this)
 */

describe('active-role limits', () => {
  it('matches the 2026-09 caps for every tier', () => {
    expect(ACTIVE_ROLE_LIMITS.free).toBe(1)
    // Legacy tier: a number of its own, deliberately not moved with `team`.
    expect(ACTIVE_ROLE_LIMITS.grandfathered).toBe(8)
    expect(ACTIVE_ROLE_LIMITS.solo).toBe(3)
    expect(ACTIVE_ROLE_LIMITS.team).toBe(12)
    // Retired from sales; existing subscribers keep the cap they pay for.
    expect(ACTIVE_ROLE_LIMITS.scale).toBe(24)
    expect(ACTIVE_ROLE_LIMITS.agency).toBe(Number.POSITIVE_INFINITY)
  })

  it('keeps each paid plan card in sync with the limit table', () => {
    for (const id of ['solo', 'team', 'scale'] as const) {
      expect(getBillingPlan(id)!.activeRoleLimit).toBe(ACTIVE_ROLE_LIMITS[id])
    }
  })

  it('sells Start and Team, and keeps retired Scale resolvable', () => {
    expect(SELLABLE_BILLING_PLANS.map(p => p.id)).toEqual(['solo', 'team'])
    expect(getBillingPlan('scale')?.retired).toBe(true)
    // The id has to stay resolvable or existing Scale subscriptions lose their
    // entitlements the moment the plan stops being quoted.
    expect(BILLING_PLAN_IDS).toContain('scale')
  })

  it('falls back to the free cap for unknown tiers', () => {
    expect(activeRoleLimitForTier('mystery')).toBe(ACTIVE_ROLE_LIMITS.free)
    expect(activeRoleLimitForTier('grandfathered')).toBe(8)
    expect(activeRoleLimitForTier('scale')).toBe(24)
    expect(activeRoleLimitForTier('agency')).toBe(Number.POSITIVE_INFINITY)
  })

  it('agency is unlimited (non-finite) so the gate short-circuits', () => {
    expect(Number.isFinite(activeRoleLimitForTier('agency'))).toBe(false)
    expect(Number.isFinite(activeRoleLimitForTier('scale'))).toBe(true)
  })
})

describe('role packs', () => {
  it('adds bought slots to the tier cap', () => {
    expect(activeRoleLimitForTier('solo', 3)).toBe(6)
    expect(activeRoleLimitForTier('team', 6)).toBe(18)
  })

  it('clamps to the tier ceiling, so a stale column cannot outlive its plan', () => {
    // Two packs is the most either tier sells (MAX_ROLE_PACKS).
    expect(activeRoleLimitForTier('solo', 6)).toBe(9)
    expect(activeRoleLimitForTier('solo', 99)).toBe(9)
    expect(activeRoleLimitForTier('team', 12)).toBe(24)
    // A Team org with two +6 packs that moves down to Start gets Start's
    // ceiling, not twelve bonus roles.
    expect(activeRoleLimitForTier('solo', 12)).toBe(9)
  })

  it('ignores packs on tiers that do not sell them', () => {
    expect(activeRoleLimitForTier('free', 3)).toBe(1)
    expect(activeRoleLimitForTier('agency', 6)).toBe(Number.POSITIVE_INFINITY)
  })

  it('treats junk slot values as none', () => {
    expect(activeRoleLimitForTier('solo', -5)).toBe(3)
    expect(activeRoleLimitForTier('solo', Number.NaN)).toBe(3)
    expect(activeRoleLimitForTier('solo', 2.7)).toBe(5)
  })

  it('exposes the sellable pack ceiling per tier', () => {
    expect(maxExtraRoleSlots('solo')).toBe(ROLE_PACK_SIZE.solo! * MAX_ROLE_PACKS)
    expect(maxExtraRoleSlots('team')).toBe(ROLE_PACK_SIZE.team! * MAX_ROLE_PACKS)
    expect(maxExtraRoleSlots('free')).toBe(0)
    expect(maxExtraRoleSlots('agency')).toBe(0)
  })
})

describe('plan-gated features on the 2026-09 ladder', () => {
  it('puts the five Team features at Team, and nothing below it', () => {
    for (const feature of ['customDomain', 'calendar', 'departments', 'activityTimeline',
      'aiAnalytics', 'anonymousScreening', 'assistantModelChoice', 'whiteLabel'] as const) {
      expect(tierHasFeature('free', feature)).toBe(false)
      expect(tierHasFeature('solo', feature)).toBe(false)
      expect(tierHasFeature('team', feature)).toBe(true)
      expect(tierHasFeature('agency', feature)).toBe(true)
    }
  })

  it('keeps a second workspace an Enterprise-only capability', () => {
    expect(tierHasFeature('free', 'multiOrg')).toBe(false)
    expect(tierHasFeature('solo', 'multiOrg')).toBe(false)
    expect(tierHasFeature('team', 'multiOrg')).toBe(false)
    expect(tierHasFeature('agency', 'multiOrg')).toBe(true)
  })

  it('leaves retired Scale subscribers their SSO and audit log', () => {
    expect(tierHasFeature('scale', 'sso')).toBe(true)
    expect(tierHasFeature('scale', 'auditLog')).toBe(true)
    // …while no tier still being sold below Enterprise reaches them.
    expect(tierHasFeature('team', 'sso')).toBe(false)
    expect(tierHasFeature('agency', 'auditLog')).toBe(true)
  })

  it('keeps the grandfathered bargain: its own key and its own model', () => {
    expect(tierHasFeature('grandfathered', 'byok')).toBe(true)
    expect(tierHasFeature('grandfathered', 'assistantModelChoice')).toBe(true)
  })
})

describe('"Powered by Reqcore" badge', () => {
  it('rides on every Free and Start public page', () => {
    expect(showsPoweredByBadge('free')).toBe(true)
    expect(showsPoweredByBadge('solo')).toBe(true)
  })

  it('comes off at Team, with the custom domain', () => {
    expect(showsPoweredByBadge('team')).toBe(false)
    expect(showsPoweredByBadge('agency')).toBe(false)
  })
})

describe('candidate messaging entitlement', () => {
  it('keeps inbox access available on every tier', () => {
    expect(tierHasFeature('free', 'candidateMessaging')).toBe(true)
    expect(tierHasFeature('solo', 'candidateMessaging')).toBe(true)
    expect(tierHasFeature('team', 'candidateMessaging')).toBe(true)
    expect(tierHasFeature('scale', 'candidateMessaging')).toBe(true)
  })

  it('exposes a five-conversation Free allowance', () => {
    expect(FREE_PLAN_CANDIDATE_CONVERSATION_LIMIT).toBe(5)
  })
})

describe('free-plan AI allowance', () => {
  it('exposes a positive, finite run limit', () => {
    expect(FREE_PLAN_ANALYSIS_LIMIT).toBeGreaterThan(0)
    expect(Number.isFinite(FREE_PLAN_ANALYSIS_LIMIT)).toBe(true)
  })

  it('gates only at/over the limit', () => {
    const atLimit = (runs: number) => runs >= FREE_PLAN_ANALYSIS_LIMIT
    expect(atLimit(FREE_PLAN_ANALYSIS_LIMIT - 1)).toBe(false)
    expect(atLimit(FREE_PLAN_ANALYSIS_LIMIT)).toBe(true)
    expect(atLimit(FREE_PLAN_ANALYSIS_LIMIT + 1)).toBe(true)
  })
})
