import { eq, sql } from 'drizzle-orm'
import { organization } from '../../database/schema'
import { orgSearchSchema } from '../../utils/schemas/joinRequest'

/**
 * GET /api/org-search?q=slug
 * Look up an organization by its exact slug, for the "request to join" flow.
 * Requires authentication but NOT an active org (user may not have one).
 *
 * Exact slug only, deliberately. This used to also do a case-insensitive
 * partial match on `organization.name`, capped at 5 rows "to prevent
 * enumeration abuse" — but a cap is not a mitigation when the attacker
 * controls the query: any authenticated free signup could sweep two-character
 * prefixes and reconstruct the entire customer list. The join flow never
 * needed more than the exact slug, which someone joining a workspace has been
 * told; an exact lookup reveals nothing they did not already know.
 */
export default defineEventHandler(async (event) => {
  // ── Authenticate (no org required) ──
  const session = await auth.api.getSession({ headers: event.headers })

  if (!session) {
    throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })
  }

  if (isDemoAccountEmail(session.user.email)) {
    return []
  }

  const query = await getValidatedQuery(event, orgSearchSchema.parse)
  const searchTerm = query.q.trim().toLowerCase()

  if (!searchTerm) {
    return []
  }

  // Slugs are stored lower-case (see shared slugify), but match case-insensitively
  // so a pasted slug with stray capitals still resolves.
  return await db
    .select({
      id: organization.id,
      name: organization.name,
      slug: organization.slug,
    })
    .from(organization)
    .where(eq(sql`lower(${organization.slug})`, searchTerm))
    .limit(1)
})
