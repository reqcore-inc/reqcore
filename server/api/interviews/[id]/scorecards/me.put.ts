import { and, eq } from 'drizzle-orm'
import { interview, interviewScorecard, scorecardRating } from '../../../../database/schema'
import { saveScorecardSchema } from '../../../../utils/schemas/scorecard'
import { interviewIdParamSchema } from '../../../../utils/schemas/interview'
import { loadInterviewScorecards, revealIfPanelComplete } from '../../../../utils/scorecards'
import { SCORECARD_DEFAULT_SCALE_MAX } from '../../../../../shared/scorecards'

/**
 * PUT /api/interviews/:id/scorecards/me
 *
 * Save or submit the caller's own scorecard. Deliberately has no route for
 * anyone else's: nobody edits another person's evaluation, not even an owner.
 *
 * Saving keeps a private draft. Submitting is a one-way door — it locks the
 * answers and lifts the blind on the rest of the panel for this caller. That
 * asymmetry is the feature: the cost of committing is what makes the
 * independent opinion worth having.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { interview: ['update'] })
  assertEmailVerified(session.user)
  const orgId = session.session.activeOrganizationId
  const { id } = await getValidatedRouterParams(event, interviewIdParamSchema.parse)
  const body = await readValidatedBody(event, saveScorecardSchema.parse)

  const iv = await db.query.interview.findFirst({
    where: and(eq(interview.id, id), eq(interview.organizationId, orgId)),
    columns: {
      id: true,
      applicationId: true,
      scorecardCriteria: true,
      scorecardScaleMax: true,
    },
  })
  if (!iv) throw createError({ statusCode: 404, statusMessage: 'Interview not found' })
  await requireApplicationAccess(event, session, iv.applicationId, 'evaluate')
  if (!iv.scorecardCriteria) {
    throw createError({ statusCode: 409, statusMessage: 'This interview has no scorecard attached' })
  }

  const own = await db.query.interviewScorecard.findFirst({
    where: and(
      eq(interviewScorecard.interviewId, id),
      eq(interviewScorecard.organizationId, orgId),
      eq(interviewScorecard.userId, session.user.id),
    ),
  })
  if (!own) {
    throw createError({ statusCode: 403, statusMessage: 'You are not on the panel for this interview' })
  }
  if (own.status === 'submitted') {
    throw createError({
      statusCode: 409,
      statusMessage: 'Your scorecard has already been submitted and can no longer be changed.',
    })
  }

  // Ratings are keyed against the interview's frozen criteria. A key that is not
  // in the snapshot means a stale form — accepting it would store an answer to a
  // question this panel was never asked.
  const validKeys = new Set(iv.scorecardCriteria.map(c => c.key))
  const scaleMax = iv.scorecardScaleMax ?? SCORECARD_DEFAULT_SCALE_MAX
  for (const rating of body.ratings) {
    if (!validKeys.has(rating.criterionKey)) {
      throw createError({
        statusCode: 422,
        statusMessage: `"${rating.criterionKey}" is not one of this interview's criteria`,
      })
    }
    if (typeof rating.score === 'number' && rating.score > scaleMax) {
      throw createError({
        statusCode: 422,
        statusMessage: `Scores on this scorecard run from 1 to ${scaleMax}`,
      })
    }
  }

  // Submitting means committing to a conclusion, so the conclusion has to exist.
  // A draft may be as empty as the author likes.
  if (body.submit && !body.recommendation) {
    throw createError({
      statusCode: 422,
      statusMessage: 'Choose a hire recommendation before submitting your scorecard',
    })
  }

  const submittedAt = body.submit ? new Date() : null

  await db.transaction(async (tx) => {
    const [claimed] = await tx.update(interviewScorecard)
      .set({
        recommendation: body.recommendation ?? null,
        summary: body.summary ?? null,
        status: body.submit ? 'submitted' : 'pending',
        submittedAt,
        updatedAt: new Date(),
      })
      .where(and(
        eq(interviewScorecard.id, own.id),
        eq(interviewScorecard.organizationId, orgId),
        // Re-check the status inside the transaction: two tabs submitting at
        // once must not both pass the read above.
        eq(interviewScorecard.status, 'pending'),
      ))
      .returning({ id: interviewScorecard.id })

    // The write is claimed by the update, never by the read before it. Without
    // this, a second request arriving after the first submitted would match no
    // row here and then go on to rewrite the ratings of a scorecard that is
    // supposed to be locked.
    if (!claimed) {
      throw createError({
        statusCode: 409,
        statusMessage: 'Your scorecard has already been submitted and can no longer be changed.',
      })
    }

    await tx.delete(scorecardRating)
      .where(and(
        eq(scorecardRating.scorecardId, own.id),
        eq(scorecardRating.organizationId, orgId),
      ))

    const rows = body.ratings.filter(r => typeof r.score === 'number' || r.comment)
    if (rows.length) {
      await tx.insert(scorecardRating).values(
        rows.map(r => ({
          organizationId: orgId,
          scorecardId: own.id,
          criterionKey: r.criterionKey,
          score: r.score ?? null,
          comment: r.comment ?? null,
        })),
      )
    }
  })

  let revealed = false
  if (body.submit) {
    revealed = await revealIfPanelComplete({ organizationId: orgId, interviewId: id })

    recordActivity({
      organizationId: orgId,
      actorId: session.user.id,
      action: 'scored',
      resourceType: 'interviewScorecard',
      resourceId: own.id,
      metadata: {
        interviewId: id,
        applicationId: iv.applicationId,
        recommendation: body.recommendation ?? null,
        panelComplete: revealed,
      },
    })

    trackEvent(event, session, 'scorecard submitted', {
      interview_id: id,
      application_id: iv.applicationId,
      recommendation: body.recommendation ?? null,
      rated_criteria: body.ratings.filter(r => typeof r.score === 'number').length,
      panel_complete: revealed,
    })

    logApiRequest(event, session, 'scorecard.submitted', {
      interview_id: id,
      scorecard_id: own.id,
      panel_complete: revealed,
    })
  }

  const payload = await loadInterviewScorecards({
    organizationId: orgId,
    interviewId: id,
    viewerId: session.user.id,
  })

  return { scorecard: payload, submitted: body.submit, panelComplete: revealed }
})
