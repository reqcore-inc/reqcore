import { eq } from 'drizzle-orm'
import { careerPage, organization } from '../../database/schema'
import { listVisibleTeam } from '../../utils/memberProfile'

/**
 * GET /api/member-profile/team
 *
 * The colleagues the career page's team block will show — the same list the
 * public payload carries, for the builder's live preview. Read by any member
 * (`organization: ['read']`): the data is public by definition.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { organization: ['read'] })
  const orgId = session.session.activeOrganizationId

  const [org, config] = await Promise.all([
    db.query.organization.findFirst({ where: eq(organization.id, orgId), columns: { slug: true } }),
    db.query.careerPage.findFirst({ where: eq(careerPage.organizationId, orgId), columns: { slug: true } }),
  ])
  const canonicalSlug = config?.slug ?? org?.slug ?? orgId

  return {
    canonicalSlug,
    members: await listVisibleTeam(orgId, canonicalSlug),
  }
})
