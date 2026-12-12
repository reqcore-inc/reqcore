import { and, eq, isNull } from 'drizzle-orm'
import { interview, interviewScorecard } from '../../../../database/schema'
import { interviewIdParamSchema } from '../../../../utils/schemas/interview'
import { loadInterviewScorecards } from '../../../../utils/scorecards'

/**
 * POST /api/interviews/:id/scorecards/reveal
 *
 * Lift the blind before every panellist has submitted.
 *
 * The escape hatch the blind needs to be safe to ship: someone is on holiday,
 * has left, or simply will not write theirs, and the remaining panel still has
 * to decide. Without this, one silent panellist could hold a hiring decision
 * hostage indefinitely — and teams would stop attaching scorecards at all.
 *
 * Restricted to admins and owners, and recorded in the audit log, because it is
 * a decision to proceed on an incomplete panel and the record should say who
 * made it. Unsubmitted drafts stay private even after the reveal.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { interview: ['delete'] })
  const orgId = session.session.activeOrganizationId
  const { id } = await getValidatedRouterParams(event, interviewIdParamSchema.parse)

  const iv = await db.query.interview.findFirst({
    where: and(eq(interview.id, id), eq(interview.organizationId, orgId)),
    columns: { id: true, applicationId: true, scorecardCriteria: true, scorecardsRevealedAt: true },
  })
  if (!iv) throw createError({ statusCode: 404, statusMessage: 'Interview not found' })
  await requireApplicationAccess(event, session, iv.applicationId, 'decide')
  if (!iv.scorecardCriteria) {
    throw createError({ statusCode: 409, statusMessage: 'This interview has no scorecard attached' })
  }

  if (!iv.scorecardsRevealedAt) {
    const pending = await db
      .select({ id: interviewScorecard.id })
      .from(interviewScorecard)
      .where(and(
        eq(interviewScorecard.interviewId, id),
        eq(interviewScorecard.organizationId, orgId),
        eq(interviewScorecard.status, 'pending'),
      ))

    await db.update(interview)
      .set({ scorecardsRevealedAt: new Date(), updatedAt: new Date() })
      .where(and(
        eq(interview.id, id),
        eq(interview.organizationId, orgId),
        isNull(interview.scorecardsRevealedAt),
      ))

    recordActivity({
      organizationId: orgId,
      actorId: session.user.id,
      action: 'updated',
      resourceType: 'interviewScorecard',
      resourceId: id,
      metadata: {
        applicationId: iv.applicationId,
        revealedEarly: true,
        outstandingScorecards: pending.length,
      },
    })

    logApiRequest(event, session, 'scorecard.revealed', {
      interview_id: id,
      outstanding: pending.length,
    })
  }

  const payload = await loadInterviewScorecards({
    organizationId: orgId,
    interviewId: id,
    viewerId: session.user.id,
  })

  return { scorecard: payload }
})
