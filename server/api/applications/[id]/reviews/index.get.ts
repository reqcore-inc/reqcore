import { applicationIdParamSchema } from '../../../../utils/schemas/application'
import { loadApplicationReviews } from '../../../../utils/application-reviews'

/**
 * GET /api/applications/:id/reviews
 *
 * The application's review panel as the caller may see it. A reviewer who has
 * not submitted gets their own draft and nothing about anyone else.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { interview: ['read'] })
  const orgId = session.session.activeOrganizationId
  const { id } = await getValidatedRouterParams(event, applicationIdParamSchema.parse)
  await requireApplicationAccess(event, session, id, 'evaluate')
  const review = await loadApplicationReviews({ organizationId: orgId, applicationId: id, viewerId: session.user.id })
  return { review }
})
