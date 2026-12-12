import { eq } from 'drizzle-orm'
import { careerPage } from '../../database/schema'

/**
 * DELETE /api/career-page/draft
 * Discard unpublished builder changes. The published page is untouched.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { organization: ['update'] })
  const orgId = session.session.activeOrganizationId

  await assertPlanFeature(orgId, 'careerPage')

  await db
    .update(careerPage)
    .set({ draft: null })
    .where(eq(careerPage.organizationId, orgId))

  logApiRequest(event, session, 'career_page.draft_discarded')
  return { hasDraft: false }
})
