import { and, eq, notInArray } from 'drizzle-orm'
import { interview, interviewScorecard } from '../../../../database/schema'
import { updatePanelSchema } from '../../../../utils/schemas/scorecard'
import { interviewIdParamSchema } from '../../../../utils/schemas/interview'
import { filterOrgMemberIds, loadInterviewScorecards } from '../../../../utils/scorecards'

/**
 * PUT /api/interviews/:id/scorecards/panel
 *
 * Change who is expected to score this interview — someone was added to the
 * loop late, or a panellist dropped out.
 *
 * Additive changes are free. Removing someone is refused if they have already
 * submitted: dropping a submitted evaluation would delete a recorded opinion
 * about a named candidate, and would also make it possible to reshape a panel
 * until it agrees with you.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { interview: ['update'] })
  assertEmailVerified(session.user)
  const orgId = session.session.activeOrganizationId
  const { id } = await getValidatedRouterParams(event, interviewIdParamSchema.parse)
  const body = await readValidatedBody(event, updatePanelSchema.parse)

  const iv = await db.query.interview.findFirst({
    where: and(eq(interview.id, id), eq(interview.organizationId, orgId)),
    columns: { id: true, applicationId: true, scorecardCriteria: true },
  })
  if (!iv) throw createError({ statusCode: 404, statusMessage: 'Interview not found' })
  await requireApplicationAccess(event, session, iv.applicationId, 'decide')
  if (!iv.scorecardCriteria) {
    throw createError({ statusCode: 409, statusMessage: 'This interview has no scorecard attached' })
  }

  const wanted = await filterOrgMemberIds(orgId, [...new Set(body.userIds)])
  if (!wanted.length) {
    throw createError({ statusCode: 422, statusMessage: 'A panel needs at least one workspace member' })
  }

  const existing = await db
    .select({ userId: interviewScorecard.userId, status: interviewScorecard.status })
    .from(interviewScorecard)
    .where(and(
      eq(interviewScorecard.interviewId, id),
      eq(interviewScorecard.organizationId, orgId),
    ))

  const removedWithOpinion = existing.filter(e => e.status === 'submitted' && !wanted.includes(e.userId))
  if (removedWithOpinion.length) {
    throw createError({
      statusCode: 409,
      statusMessage: 'Someone you removed has already submitted a scorecard. Submitted evaluations stay on the record.',
    })
  }

  const current = new Set(existing.map(e => e.userId))
  const added = wanted.filter(u => !current.has(u))

  await db.transaction(async (tx) => {
    await tx.delete(interviewScorecard)
      .where(and(
        eq(interviewScorecard.interviewId, id),
        eq(interviewScorecard.organizationId, orgId),
        notInArray(interviewScorecard.userId, wanted),
      ))

    if (added.length) {
      await tx.insert(interviewScorecard).values(
        added.map(userId => ({
          organizationId: orgId,
          interviewId: id,
          applicationId: iv.applicationId,
          userId,
        })),
      )
      // A new panellist owes an opinion, so the panel is no longer complete and
      // the blind goes back up for anyone who has not submitted.
      await tx.update(interview)
        .set({ scorecardsRevealedAt: null, updatedAt: new Date() })
        .where(and(eq(interview.id, id), eq(interview.organizationId, orgId)))
    }
  })

  recordActivity({
    organizationId: orgId,
    actorId: session.user.id,
    action: 'updated',
    resourceType: 'interviewScorecard',
    resourceId: id,
    metadata: { applicationId: iv.applicationId, panelSize: wanted.length, added: added.length },
  })

  logApiRequest(event, session, 'scorecard.panel_updated', {
    interview_id: id,
    panel_size: wanted.length,
  })

  const payload = await loadInterviewScorecards({
    organizationId: orgId,
    interviewId: id,
    viewerId: session.user.id,
  })

  return { scorecard: payload }
})
