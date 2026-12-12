import { founderPlanSchema } from '../../../../utils/schemas/founder'
import { getWorkspaceOrThrow, setFounderWorkspacePlan, toFounderHttpError } from '../../../../utils/founder-workspaces'

/**
 * POST /api/founder/workspaces/:id/plan
 * Put a workspace on a tier — open-ended, or as a pilot that ends by itself.
 */
export default defineEventHandler(async (event) => {
  const session = await requireFounder(event, { mutation: true })
  const orgId = getRouterParam(event, 'id')!
  const body = await readValidatedBody(event, founderPlanSchema.parse)

  try {
    const org = await getWorkspaceOrThrow(orgId)
    const result = await setFounderWorkspacePlan(org.id, body.tier, body.pilotDays)
    await recordFounderAction(event, session, {
      action: body.pilotDays ? 'pilot.started' : 'plan.set',
      organizationId: org.id,
      organizationName: org.name,
      metadata: { tier: body.tier, pilotDays: body.pilotDays, pilotEndsAt: result.pilotEndsAt?.toISOString() ?? null },
    })
    return { tier: result.tier, pilotEndsAt: result.pilotEndsAt?.toISOString() ?? null }
  }
  catch (error) {
    throw toFounderHttpError(error)
  }
})
