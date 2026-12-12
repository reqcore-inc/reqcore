import { and, eq } from 'drizzle-orm'
import { applicationReview, applicationReviewPanel } from '../../../../database/schema'
import { applicationIdParamSchema } from '../../../../utils/schemas/application'
import { findReviewPanel } from '../../../../utils/application-reviews'

/** DELETE /api/applications/:id/reviews — take the application off review, while nobody has submitted. */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { interview: ['update'], application: ['update'] })
  const orgId = session.session.activeOrganizationId
  const { id } = await getValidatedRouterParams(event, applicationIdParamSchema.parse)
  await requireApplicationAccess(event, session, id, 'decide')
  const panel = await findReviewPanel(orgId, id)
  if (!panel) return { review: null }
  const submitted = await db.query.applicationReview.findFirst({
    where: and(eq(applicationReview.panelId, panel.id), eq(applicationReview.status, 'submitted')),
    columns: { id: true },
  })
  if (submitted) throw createError({ statusCode: 409, statusMessage: 'Reviews have already been submitted. Submitted reviews stay on the record.' })
  await db.delete(applicationReviewPanel).where(and(eq(applicationReviewPanel.id, panel.id), eq(applicationReviewPanel.organizationId, orgId)))
  recordActivity({
    organizationId: orgId,
    actorId: session.user.id,
    action: 'deleted',
    resourceType: 'applicationReview',
    resourceId: panel.id,
    metadata: { applicationId: id },
  })
  return { review: null }
})
