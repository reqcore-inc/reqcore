import { and, eq } from 'drizzle-orm'
import { interview, interviewScorecard } from '../../../database/schema'
import { interviewIdParamSchema } from '../../../utils/schemas/interview'

/**
 * DELETE /api/interviews/:id/scorecard
 *
 * Detach the rubric and discard the panel's scorecards. Refused once anyone has
 * submitted: a submitted evaluation is a record of what someone concluded about
 * a named person, and deleting it on the way to a hiring decision is exactly
 * what an audit trail exists to prevent. Use the reveal endpoint instead if the
 * panel is stuck waiting on someone.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { interview: ['update'] })
  const orgId = session.session.activeOrganizationId
  const { id } = await getValidatedRouterParams(event, interviewIdParamSchema.parse)

  const iv = await db.query.interview.findFirst({
    where: and(eq(interview.id, id), eq(interview.organizationId, orgId)),
    columns: { id: true, applicationId: true },
  })
  if (!iv) throw createError({ statusCode: 404, statusMessage: 'Interview not found' })
  await requireApplicationAccess(event, session, iv.applicationId, 'schedule')

  const submitted = await db.query.interviewScorecard.findFirst({
    where: and(
      eq(interviewScorecard.interviewId, id),
      eq(interviewScorecard.organizationId, orgId),
      eq(interviewScorecard.status, 'submitted'),
    ),
    columns: { id: true },
  })
  if (submitted) {
    throw createError({
      statusCode: 409,
      statusMessage: 'Scorecards have already been submitted for this interview and cannot be removed.',
    })
  }

  await db.transaction(async (tx) => {
    await tx.delete(interviewScorecard)
      .where(and(
        eq(interviewScorecard.interviewId, id),
        eq(interviewScorecard.organizationId, orgId),
      ))

    await tx.update(interview)
      .set({
        scorecardTemplateId: null,
        scorecardCriteria: null,
        scorecardScaleMax: null,
        scorecardScaleLabels: null,
        scorecardsRevealedAt: null,
        updatedAt: new Date(),
      })
      .where(and(eq(interview.id, id), eq(interview.organizationId, orgId)))
  })

  recordActivity({
    organizationId: orgId,
    actorId: session.user.id,
    action: 'deleted',
    resourceType: 'interviewScorecard',
    resourceId: id,
    metadata: { applicationId: iv.applicationId },
  })

  logApiRequest(event, session, 'scorecard.detached', { interview_id: id })

  return { id, detached: true }
})
