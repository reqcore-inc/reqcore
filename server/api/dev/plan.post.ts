/**
 * Move the active org onto another billing tier — development and Railway
 * preview environments only (see server/utils/billing/plan-switcher.ts).
 *
 * In production this route does not exist: it 404s before touching the session,
 * so the switcher is not even a permission check away from being reachable.
 */
import { z } from 'zod'
import {
  SWITCHABLE_TIERS,
  isPlanSwitcherEnabled,
  isSwitchableTier,
  setOrgDevPlan,
  hasStripeManagedSubscription,
} from '../../utils/billing/plan-switcher'

const bodySchema = z.object({
  tier: z.string().refine(isSwitchableTier, {
    message: `tier must be one of: ${SWITCHABLE_TIERS.join(', ')}`,
  }),
})

export default defineEventHandler(async (event) => {
  if (!isPlanSwitcherEnabled()) {
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  }

  // Same bar as managing the real subscription: owners and admins.
  const session = await requirePermission(event, { organization: ['update'] })
  const orgId = session.session.activeOrganizationId

  const parsed = bodySchema.safeParse(await readBody(event))
  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      statusMessage: parsed.error.issues[0]?.message ?? 'Invalid tier',
    })
  }

  const tier = await setOrgDevPlan(orgId, parsed.data.tier)

  logInfo('billing.dev_plan_switched', {
    organization_id: orgId,
    user_id: session.user.id,
    requested_tier: parsed.data.tier,
    resolved_tier: tier,
  })

  return { tier, stripeManaged: await hasStripeManagedSubscription(orgId) }
})
