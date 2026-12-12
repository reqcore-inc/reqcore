/**
 * How many organizations one user may create — the plan-aware half of the cap.
 *
 * Two separate limits meet here:
 *
 *  1. `ORGANIZATION_LIMIT_WITHOUT_MULTI_ORG` — a *business* limit. One workspace
 *     is what every tier below Enterprise includes; a second one is a booked
 *     demo. Without it, a tier's open-role allowance doubles for the price of a
 *     new org, and the separation Enterprise sells (a workspace per client or
 *     subsidiary) is free for everyone.
 *  2. `OUTBOUND_LIMITS.maxOrganizationsPerUser` — an *abuse* ceiling that applies
 *     to every tier, including paying customers, and predates the plan cap.
 *
 * Both count organizations the user OWNS. That is a deliberate change from the
 * membership count Better Auth's numeric `organizationLimit` does natively: with
 * a free allowance of one, counting memberships would mean that accepting an
 * invitation into a colleague's workspace permanently costs you the ability to
 * create your own — a support ticket for every invited user, in exchange for no
 * extra protection, since neither limit is about how many workspaces you were
 * invited to. Joining orgs remains completely unrestricted.
 */
import { and, eq, inArray } from 'drizzle-orm'
import { member, subscription } from '../../database/schema'
import { ORGANIZATION_LIMIT_WITHOUT_MULTI_ORG, tierHasFeature } from '../../../shared/billing'
import { OUTBOUND_LIMITS } from '../../../shared/abuse-limits'
import { isBillingDisabled, tierFromSubscriptionRows, type SubscriptionTierRow } from './plan'
import { isEnterpriseEdition } from '../edition'

/** Better Auth writes the org creator's member row with this role. */
const OWNER_ROLE = 'owner'

/** Why a user may not create another organization, or null if they may. */
export type OrganizationLimitReason = 'plan-limit' | 'abuse-ceiling'

export interface OrganizationLimitStatus {
  /** Organizations the user owns. */
  owned: number
  /** Of those, the ones on a tier without `multiOrg` — what the cap meters. */
  ownedCapped: number
  /** The single-workspace allowance (null when it does not apply to this user). */
  planLimit: number | null
  /** The all-tier abuse ceiling on owned organizations. */
  maxOwned: number
  canCreate: boolean
  reason: OrganizationLimitReason | null
}

/** Ids of the organizations this user owns. */
async function ownedOrganizationIds(userId: string): Promise<string[]> {
  const rows = await db
    .select({ organizationId: member.organizationId })
    .from(member)
    .where(and(eq(member.userId, userId), eq(member.role, OWNER_ROLE)))
  return rows.map(r => r.organizationId)
}

/**
 * Resolve every owned org's tier in one query and count the ones that consume
 * the single-workspace allowance.
 *
 * An org counts unless its tier includes `multiOrg` — so owning an Enterprise
 * workspace lifts the cap entirely, which is what that tier is sold on.
 *
 * `grandfathered` never counts, matching assertActiveRoleLimit: the tier exists
 * to keep legacy accounts whole, so it is exempt from caps introduced after it,
 * and this one arrived with the 2026-09 price list.
 */
async function countCappedOrganizations(orgIds: string[]): Promise<number> {
  if (orgIds.length === 0) return 0

  const rows = await db
    .select({
      referenceId: subscription.referenceId,
      plan: subscription.plan,
      status: subscription.status,
      stripeSubscriptionId: subscription.stripeSubscriptionId,
      trialEnd: subscription.trialEnd,
    })
    .from(subscription)
    .where(inArray(subscription.referenceId, orgIds))

  const byOrg = new Map<string, SubscriptionTierRow[]>()
  for (const row of rows) {
    const existing = byOrg.get(row.referenceId)
    if (existing) existing.push(row)
    else byOrg.set(row.referenceId, [row])
  }

  return orgIds.filter((id) => {
    const tier = tierFromSubscriptionRows(byOrg.get(id) ?? [])
    if (tier === 'grandfathered') return false
    return !tierHasFeature(tier, 'multiOrg')
  }).length
}

/**
 * Whether `userId` may create another organization, and why not if they cannot.
 *
 * A completely absent Stripe configuration is the supported self-hosted mode.
 * With the Enterprise Edition (a licensed self-host) the single-workspace
 * allowance does not apply there; the Community Edition keeps it per user, so
 * the instance stays multi-tenant (every user may own one workspace) while
 * multi-workspace stays an Enterprise feature. The abuse ceiling always
 * applies. This mirrors assertPlanFeature.
 */
export async function getOrganizationLimitStatus(userId: string): Promise<OrganizationLimitStatus> {
  const orgIds = await ownedOrganizationIds(userId)
  const owned = orgIds.length
  const maxOwned = OUTBOUND_LIMITS.maxOrganizationsPerUser

  if (owned >= maxOwned) {
    return { owned, ownedCapped: owned, planLimit: null, maxOwned, canCreate: false, reason: 'abuse-ceiling' }
  }

  if (isBillingDisabled()) {
    // A licensed Enterprise self-host is uncapped. The Community Edition keeps
    // the single-workspace allowance per user: separate workspaces per client
    // or subsidiary is the Enterprise feature (`multiOrg`), and any number of
    // users can still each own one workspace on the same instance.
    if (!isEnterpriseEdition()) {
      const overLimit = owned >= ORGANIZATION_LIMIT_WITHOUT_MULTI_ORG
      return {
        owned,
        ownedCapped: owned,
        planLimit: ORGANIZATION_LIMIT_WITHOUT_MULTI_ORG,
        maxOwned,
        canCreate: !overLimit,
        reason: overLimit ? 'plan-limit' : null,
      }
    }
    return { owned, ownedCapped: 0, planLimit: null, maxOwned, canCreate: true, reason: null }
  }

  const ownedCapped = await countCappedOrganizations(orgIds)
  const overPlanLimit = ownedCapped >= ORGANIZATION_LIMIT_WITHOUT_MULTI_ORG

  return {
    owned,
    ownedCapped,
    planLimit: ORGANIZATION_LIMIT_WITHOUT_MULTI_ORG,
    maxOwned,
    canCreate: !overPlanLimit,
    reason: overPlanLimit ? 'plan-limit' : null,
  }
}
