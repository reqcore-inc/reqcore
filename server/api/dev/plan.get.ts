/**
 * Current tier + whether this environment allows switching it.
 *
 * Always answers (never 404s) so the dev-only UI can decide to render nothing
 * without treating a normal production response as a failed request.
 */
import { SWITCHABLE_TIERS, isPlanSwitcherEnabled, hasStripeManagedSubscription } from '../../utils/billing/plan-switcher'
import { resolveOrgPlanId } from '../../utils/billing/plan'

export default defineEventHandler(async (event) => {
  if (!isPlanSwitcherEnabled()) {
    return { enabled: false, tier: null, tiers: [], stripeManaged: false }
  }

  const session = await requirePermission(event, { organization: ['read'] })
  const orgId = session.session.activeOrganizationId

  return {
    enabled: true,
    tier: await resolveOrgPlanId(orgId),
    tiers: SWITCHABLE_TIERS,
    stripeManaged: await hasStripeManagedSubscription(orgId),
  }
})
