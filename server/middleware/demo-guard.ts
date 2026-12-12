import { eq } from 'drizzle-orm'
import * as schema from '../database/schema'
import { createPreviewReadOnlyError } from '../utils/previewReadOnly'
import { isReadOnlyDemoAccountEmail } from '../../shared/demo-accounts'
import { getDemoOrgIds, getWriteGuardedDemoSlugs } from '../utils/demoOrg'

/**
 * Demo guard middleware — blocks write operations (POST, PATCH, PUT, DELETE)
 * for the demo organization and for the handed-out demo logins.
 *
 * Two independent checks, because they protect different things:
 *  - the configured demo *org* (DEMO_ORG_SLUG, or the preview default) is
 *    read-only for anyone whose active workspace it is, everywhere except a
 *    Railway PR environment, where it is editable for testing
 *    (see getWriteGuardedDemoSlugs);
 *  - the Norwegian demo *account* (`demokonto@` and its display members) is
 *    read-only wherever it is signed in, without a slug having to be
 *    configured. Its password is handed out in sales conversations, so nobody
 *    holding it may change anything — while a real admin signed in as
 *    themselves can still maintain the demo data.
 *
 * Read operations (GET, HEAD, OPTIONS) pass through unaffected.
 * Auth routes (/api/auth/**) are handled in `server/api/auth/[...all].ts`,
 * which allows sign-in/out but blocks demo-account mutations.
 */

const PUBLIC_APPLY_PATH_REGEX = /^\/api\/public\/jobs\/([^/]+)\/apply\/?$/

function throwDemoReadOnlyError(): never {
  throw createPreviewReadOnlyError()
}

const WRITE_METHODS = new Set(['POST', 'PATCH', 'PUT', 'DELETE'])

export default defineEventHandler(async (event) => {
  const path = getRequestURL(event).pathname

  // Only guard API routes
  if (!path.startsWith('/api/')) return

  // Always allow auth routes (sign-in, sign-out, session, org switch)
  if (path.startsWith('/api/auth/')) return

  // Only guard write operations
  if (!WRITE_METHODS.has(event.method)) return

  const { slugs: demoSlugs, isExplicitlyConfigured } = getWriteGuardedDemoSlugs()
  const guardedOrgIds = demoSlugs.length > 0 ? await getDemoOrgIds(demoSlugs) : new Set<string>()

  if (demoSlugs.length > 0 && guardedOrgIds.size === 0 && isExplicitlyConfigured) {
    // None of the configured demo slugs could be resolved to an org in the DB.
    // This can happen when the demo org hasn't been seeded yet, the slug was
    // misconfigured, or a new deployment hasn't had its demo data created.
    // Pass through — there is no demo org to protect, so blocking all writes
    // would break the entire application for every user. The account check
    // below still applies.
    logWarn('demo_guard.slug_unresolved', {
      demo_slugs: demoSlugs.join(', '),
    })
  }

  // Public apply route has no session context, so resolve org by job slug.
  const publicApplyMatch = path.match(PUBLIC_APPLY_PATH_REGEX)
  if (publicApplyMatch) {
    if (guardedOrgIds.size === 0) return

    const slug = decodeURIComponent(publicApplyMatch[1] ?? '')
    if (!slug) return

    const [targetJob] = await db
      .select({ organizationId: schema.job.organizationId })
      .from(schema.job)
      .where(eq(schema.job.slug, slug))
      .limit(1)

    if (targetJob?.organizationId && guardedOrgIds.has(targetJob.organizationId)) {
      throwDemoReadOnlyError()
    }
    return
  }

  // One session lookup on write requests only; reads never reach this point.
  const session = await auth.api.getSession({ headers: event.headers })
  if (!session) return

  // A handed-out demo login is read-only everywhere, whatever it has open.
  if (isReadOnlyDemoAccountEmail(session.user.email)) {
    throwDemoReadOnlyError()
  }

  const activeOrganizationId = (session.session as { activeOrganizationId?: string }).activeOrganizationId
  if (!activeOrganizationId) return

  if (guardedOrgIds.has(activeOrganizationId)) {
    throwDemoReadOnlyError()
  }
})
