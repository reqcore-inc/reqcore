import { and, eq } from 'drizzle-orm'
import { applicationReview, applicationReviewRating } from '../../../../database/schema'
import { applicationIdParamSchema } from '../../../../utils/schemas/application'
import { saveReviewSchema } from '../../../../utils/schemas/applicationReview'
import { findReviewPanel, loadApplicationReviews, revealIfReviewsComplete } from '../../../../utils/application-reviews'

/**
 * PUT /api/applications/:id/reviews/me  { ratings, summary, submit }
 *
 * Save or submit the caller's own review. Saving keeps a private draft;
 * submitting locks it and lets the caller see the rest of the panel. Nobody
 * can write anyone else's review.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { interview: ['update'] })
  assertEmailVerified(session.user)
  const orgId = session.session.activeOrganizationId
  const { id } = await getValidatedRouterParams(event, applicationIdParamSchema.parse)
  const body = await readValidatedBody(event, saveReviewSchema.parse)
  await requireApplicationAccess(event, session, id, 'evaluate')

  const panel = await findReviewPanel(orgId, id)
  if (!panel) throw createError({ statusCode: 409, statusMessage: 'This application is not out for review' })

  const own = await db.query.applicationReview.findFirst({
    where: and(eq(applicationReview.panelId, panel.id), eq(applicationReview.userId, session.user.id)),
  })
  if (!own) throw createError({ statusCode: 403, statusMessage: 'You are not on the review panel for this application' })
  if (own.status === 'submitted') {
    throw createError({ statusCode: 409, statusMessage: 'Your review has already been submitted and can no longer be changed.' })
  }

  const keys = new Set(panel.criteria.map(c => c.key))
  for (const r of body.ratings) {
    if (!keys.has(r.criterionKey)) throw createError({ statusCode: 422, statusMessage: `"${r.criterionKey}" is not on this rubric` })
    if (typeof r.score === 'number' && r.score > panel.scaleMax) {
      throw createError({ statusCode: 422, statusMessage: `Scores on this rubric run from 1 to ${panel.scaleMax}` })
    }
  }
  // A submitted review scores every criterion: the panel compares like with like.
  if (body.submit) {
    const scored = new Set(body.ratings.filter(r => typeof r.score === 'number').map(r => r.criterionKey))
    const missing = panel.criteria.filter(c => !scored.has(c.key))
    if (missing.length) {
      throw createError({
        statusCode: 422,
        statusMessage: `Score every criterion before submitting: ${missing.map(c => c.title).join(', ')}`,
        data: { code: 'criteria_unscored', criteria: missing.map(c => c.key) },
      })
    }
  }

  await db.transaction(async (tx) => {
    const [claimed] = await tx.update(applicationReview).set({
      summary: body.summary ?? null,
      status: body.submit ? 'submitted' : 'pending',
      submittedAt: body.submit ? new Date() : null,
      updatedAt: new Date(),
    }).where(and(eq(applicationReview.id, own.id), eq(applicationReview.status, 'pending')))
      .returning({ id: applicationReview.id })
    if (!claimed) throw createError({ statusCode: 409, statusMessage: 'Your review has already been submitted and can no longer be changed.' })

    await tx.delete(applicationReviewRating).where(eq(applicationReviewRating.reviewId, own.id))
    const rows = body.ratings.filter(r => typeof r.score === 'number' || r.comment)
    if (rows.length) {
      await tx.insert(applicationReviewRating).values(rows.map(r => ({
        organizationId: orgId,
        reviewId: own.id,
        criterionKey: r.criterionKey,
        score: r.score ?? null,
        comment: r.comment ?? null,
      })))
    }
  })

  let panelComplete = false
  if (body.submit) {
    panelComplete = await revealIfReviewsComplete(orgId, panel.id)
    recordActivity({
      organizationId: orgId,
      actorId: session.user.id,
      action: 'scored',
      resourceType: 'applicationReview',
      resourceId: own.id,
      metadata: { applicationId: id, panelComplete },
    })
  }

  return {
    review: await loadApplicationReviews({ organizationId: orgId, applicationId: id, viewerId: session.user.id }),
    submitted: body.submit,
    panelComplete,
  }
})
