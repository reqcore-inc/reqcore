import { and, eq } from 'drizzle-orm'
import { interview } from '../../../../database/schema'
import { interviewIdParamSchema } from '../../../../utils/schemas/interview'
import { loadInterviewScorecards, resolvePanelUserIds } from '../../../../utils/scorecards'

/**
 * GET /api/interviews/:id/scorecards
 *
 * The panel as this viewer is allowed to see it. While the viewer still owes a
 * scorecard, everyone else's answers — and every aggregate computed from them —
 * are withheld here, on the server, before serialization.
 *
 * Returns `{ scorecard: null }` when no rubric is attached, along with the
 * panel that *would* be created, so the UI can offer to attach one without a
 * second round trip.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { interview: ['read'] })
  const orgId = session.session.activeOrganizationId
  const { id } = await getValidatedRouterParams(event, interviewIdParamSchema.parse)

  const iv = await db.query.interview.findFirst({
    where: and(eq(interview.id, id), eq(interview.organizationId, orgId)),
    columns: { id: true, applicationId: true, interviewers: true, createdById: true },
  })
  if (!iv) throw createError({ statusCode: 404, statusMessage: 'Interview not found' })
  await requireApplicationAccess(event, session, iv.applicationId, 'view')

  const payload = await loadInterviewScorecards({
    organizationId: orgId,
    interviewId: id,
    viewerId: session.user.id,
  })

  if (payload) return { scorecard: payload }

  const derived = await resolvePanelUserIds({
    organizationId: orgId,
    interviewerEmails: iv.interviewers,
    createdById: iv.createdById,
  })

  return {
    scorecard: null,
    suggestedPanel: derived.userIds,
    unresolvedInterviewerEmails: derived.unresolvedEmails,
  }
})
