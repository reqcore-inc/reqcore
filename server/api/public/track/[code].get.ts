import { eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import { trackingLink } from '../../../database/schema'
import { isJobPubliclyReachable } from '../../../../shared/job-types'

/** Tracking codes are 8-char base64url strings */
const TRACKING_CODE_RE = /^[A-Za-z0-9_-]{1,100}$/

/**
 * GET /api/public/track/:code
 * Public endpoint — no auth required.
 * Increments the click counter on a tracking link and redirects
 * to the appropriate job page (or careers page).
 * Used when sharing direct tracking URLs.
 */
export default defineEventHandler(async (event) => {
  const { code } = await getValidatedRouterParams(
    event,
    z.object({ code: z.string().regex(TRACKING_CODE_RE, 'Invalid tracking code') }).parse,
  )

  const link = await db.query.trackingLink.findFirst({
    where: eq(trackingLink.code, code),
    columns: { id: true, jobId: true, isActive: true },
    with: {
      job: { columns: { slug: true, visibility: true } },
    },
  })

  if (!link) {
    throw createError({ statusCode: 404, statusMessage: 'Link not found' })
  }

  // Increment click counter (fire-and-forget, non-blocking)
  if (link.isActive) {
    db.update(trackingLink)
      .set({ clickCount: sql`${trackingLink.clickCount} + 1` })
      .where(eq(trackingLink.id, link.id))
      .then(() => {})
      .catch((err) => {
        logWarn('tracking_link.click_increment_failed', {
          tracking_link_id: link.id,
          error_message: err instanceof Error ? err.message : String(err),
        })
      })
  }

  // Redirect relative to whatever host the click came in on.
  //
  // This used to build an absolute URL from BETTER_AUTH_URL, which broke the
  // moment the deployment serving the click wasn't the deployment that variable
  // names. A Railway PR environment inherits the base environment's variables,
  // so a tracking link copied from a PR deployment (the dashboard builds it from
  // `location.origin`) counted its click in the PR database and then handed the
  // candidate to production — where the code doesn't exist, so `?ref=` resolved
  // to nothing and the application was never attributed. The two halves of one
  // click landed in two databases.
  //
  // The target is always served by this same deployment, so a relative Location
  // needs no notion of our own public URL: it stays on the host the candidate
  // already trusts, and works unchanged in production, PR environments, and
  // self-hosted installs behind an unknown domain.
  //
  // A link minted while a role was public keeps resolving after the role is
  // made internal, but there is no page to send anyone to — fall back to the
  // board rather than a 404 that looks like a broken link.
  const targetPath = link.job?.slug && isJobPubliclyReachable(link.job)
    ? `/jobs/${link.job.slug}/apply?ref=${encodeURIComponent(code)}`
    : `/jobs?ref=${encodeURIComponent(code)}`

  return sendRedirect(event, targetPath, 302)
})
