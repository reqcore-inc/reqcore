/**
 * Dev/preview plan switcher — put an org on any billing tier without Stripe.
 *
 * Entitlements are read from the `subscription` table (see plan.ts), which in
 * production is written only by Stripe webhooks. That makes testing a paid tier
 * locally or in a Railway PR environment awkward: you would have to run a real
 * checkout, or hand-write SQL, for every tier you want to look at.
 *
 * This module writes the same rows the webhook would, behind a gate that can
 * never open in production:
 *
 *  - On Railway, only in a preview (PR) environment — the production
 *    environment is named `production`, which isRailwayPreviewEnvironment
 *    explicitly refuses.
 *  - Anywhere else (localhost, self-hosted), only when NODE_ENV isn't
 *    'production'.
 *
 * The gate is derived from the environment rather than an opt-in variable on
 * purpose: Railway PR environments clone their variables from production, so a
 * `PLAN_SWITCHER_ENABLED` flag set for previews would have to be set on
 * production first — exactly the thing we don't want to be one typo away from.
 *
 * Rows written here carry no `stripeSubscriptionId`, so the billing status
 * endpoint never tries to reconcile them against the real Stripe account.
 */
import { and, eq, isNotNull, isNull } from 'drizzle-orm'
import { subscription } from '../../database/schema'
import { resolveOrgPlanId, PAID_ENTITLEMENT_STATUSES } from './plan'
import { ACTIVE_ROLE_LIMITS, type BillingTier } from '../../../shared/billing'
import { isRailwayPreviewEnvironment } from '../../../shared/board-syndication'

/** Every tier the switcher can set, including 'free' (which removes the row). */
export const SWITCHABLE_TIERS = Object.keys(ACTIVE_ROLE_LIMITS) as BillingTier[]

export function isSwitchableTier(value: unknown): value is BillingTier {
  return typeof value === 'string' && (SWITCHABLE_TIERS as string[]).includes(value)
}

/**
 * Whether plan switching is available in this environment. Fails closed: an
 * unrecognised Railway environment name is treated as not-a-preview.
 */
export function isPlanSwitcherEnabled(): boolean {
  const railwayEnvironment = process.env.RAILWAY_ENVIRONMENT_NAME?.trim()
  // On Railway the environment name is authoritative — a preview deploy runs a
  // production build with NODE_ENV=production, so NODE_ENV can't decide this.
  if (railwayEnvironment) return isRailwayPreviewEnvironment(railwayEnvironment)
  return process.env.NODE_ENV !== 'production'
}

/** Deterministic id for the row this module owns, so switching never piles up rows. */
export function devSubscriptionId(orgId: string): string {
  return `devplan_${orgId}`
}

/**
 * Whether the org has a real Stripe-managed subscription. Such a row is left
 * alone by the switcher (it belongs to Stripe, not us) but it can also win the
 * tier resolution, so the UI warns instead of silently doing nothing.
 */
export async function hasStripeManagedSubscription(orgId: string): Promise<boolean> {
  const rows = await db
    .select({ status: subscription.status })
    .from(subscription)
    .where(and(
      eq(subscription.referenceId, orgId),
      isNotNull(subscription.stripeSubscriptionId),
    ))
  return rows.some(row => PAID_ENTITLEMENT_STATUSES.includes(row.status))
}

/**
 * Put `orgId` on `tier` and return the tier the entitlement code now resolves,
 * so the caller reports what actually happened rather than what was asked for.
 *
 * Every non-Stripe row for the org is replaced: those are entitlement rows
 * (a previous switch, a grandfathered backfill) and leaving one behind would
 * make the resolved tier depend on which row the resolver happened to find
 * first. Stripe-managed rows are never touched.
 */
export async function setOrgDevPlan(orgId: string, tier: BillingTier): Promise<BillingTier> {
  await db
    .delete(subscription)
    .where(and(
      eq(subscription.referenceId, orgId),
      isNull(subscription.stripeSubscriptionId),
    ))

  // 'free' is the absence of an entitlement row, so the delete above is all of it.
  if (tier !== 'free') {
    const now = new Date()
    await db.insert(subscription).values({
      id: devSubscriptionId(orgId),
      plan: tier,
      referenceId: orgId,
      status: 'active',
      periodStart: now,
      periodEnd: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000),
      cancelAtPeriodEnd: false,
      billingInterval: 'month',
    })
  }

  return resolveOrgPlanId(orgId)
}
