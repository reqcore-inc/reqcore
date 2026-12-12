import { founderHandoverSchema } from '../../../../utils/schemas/founder'
import { getWorkspaceOrThrow, handoverWorkspace, toFounderHttpError } from '../../../../utils/founder-workspaces'

/**
 * POST /api/founder/workspaces/:id/handover
 * Make a member (who has accepted their invitation) the owner, and step the
 * founder down to admin.
 */
export default defineEventHandler(async (event) => {
  const session = await requireFounder(event, { mutation: true })
  const orgId = getRouterParam(event, 'id')!
  const body = await readValidatedBody(event, founderHandoverSchema.parse)

  try {
    const org = await getWorkspaceOrThrow(orgId)
    const result = await handoverWorkspace(org.id, body.email, session.user.id)
    await recordFounderAction(event, session, {
      action: 'ownership.handed_over',
      organizationId: org.id,
      organizationName: org.name,
      targetEmail: body.email,
      metadata: { founderStepsDownTo: result.founderStepsDownTo },
    })
    return { owner: body.email, founderRole: result.founderStepsDownTo ?? 'unchanged' }
  }
  catch (error) {
    throw toFounderHttpError(error)
  }
})
