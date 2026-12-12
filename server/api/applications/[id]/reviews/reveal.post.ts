import { and, eq, isNull } from 'drizzle-orm'
import { applicationReviewPanel } from '../../../../database/schema'
import { applicationIdParamSchema } from '../../../../utils/schemas/application'
import { findReviewPanel, loadApplicationReviews } from '../../../../utils/application-reviews'

/**
 * POST /api/applications/:id/reviews/reveal
 *
 * Show every submitted review to the whole panel before the last one is in —
 * for a panel meeting, or when a reviewer is not going to submit. Admins only.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { interview: ['delete'] })
  const orgId = session.session.activeOrganizationId
  const { id } = await getValidatedRouterParams(event, applicationIdParamSchema.parse)
  await requireApplicationAccess(event, session, id, 'decide')
  const panel = await findReviewPanel(orgId, id)
  if (!panel) throw createError({ statusCode: 404, statusMessage: 'This application is not out for review' })
  await db.update(applicationReviewPanel).set({ revealedAt: new Date(), updatedAt: new Date() })
    .where(and(eq(applicationReviewPanel.id, panel.id), isNull(applicationReviewPanel.revealedAt)))
  recordActivity({
    organizationId: orgId,
    actorId: session.user.id,
    action: 'updated',
    resourceType: 'applicationReview',
    resourceId: panel.id,
    metadata: { applicationId: id, revealedEarly: true },
  })
  return { review: await loadApplicationReviews({ organizationId: orgId, applicationId: id, viewerId: session.user.id }) }
})
