import type { H3Event } from 'h3'
import { founderAuditLog } from '../database/schema'
import {
  founderAllowlist,
  isFounderUser,
  isFreshFounderSession,
  isSameOriginRequest,
  FOUNDER_REAUTH_CODE,
} from './founder-access'

/**
 * ─────────────────────────────────────────────────────────────────────
 * Founder console access — the instance operator's cross-org tools.
 * ─────────────────────────────────────────────────────────────────────
 *
 * Everything under /api/founder acts across organizations (create a demo
 * workspace, put any org on any plan, hand a workspace to a prospect), so the
 * gate here is deliberately stricter than anything org-scoped:
 *
 *  1. **Allowlist, fail-closed.** Only addresses in FOUNDER_EMAILS get in. Unset
 *     or empty means nobody does.
 *  2. **Verified email only.** An allowlisted address on an unverified account
 *     is someone who typed the founder's address into the sign-up form.
 *  3. **Invisible to everyone else.** Every refusal before the identity is
 *     established is a 404, never 401/403, so the console's existence is not
 *     confirmed to probing users.
 *  4. **Mutations need more.** A same-origin request (CSRF backstop on top of
 *     the SameSite cookie) and a recent sign-in (an old stolen session cookie
 *     cannot provision workspaces), plus a per-IP rate limit.
 *  5. **Everything is written down.** recordFounderAction() appends to
 *     founder_audit_log, which no route updates or deletes.
 */

const founderMutationLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  maxRequests: 60,
  message: 'Too many founder console actions. Wait a few minutes and try again.',
})

function notFound(): never {
  throw createError({ statusCode: 404, statusMessage: 'Not Found' })
}

type AuthSession = NonNullable<Awaited<ReturnType<typeof auth.api.getSession>>>

/**
 * Gate a founder route. Returns the session for the caller's own use.
 *
 * `mutation: true` adds the same-origin, fresh-sign-in and rate-limit checks;
 * every route that writes anything must pass it.
 */
export async function requireFounder(
  event: H3Event,
  options: { mutation?: boolean } = {},
): Promise<AuthSession> {
  const session = await getCachedSession(event)
  if (!session) notFound()

  if (!isFounderUser(session.user, founderAllowlist())) {
    logWarn('founder.access_denied', {
      user_id: session.user.id,
      path: getRequestURL(event).pathname,
    })
    notFound()
  }

  if (options.mutation) {
    const allowedOrigins = [appBaseUrl(), getRequestURL(event).origin]
    if (!isSameOriginRequest(getHeader(event, 'origin'), allowedOrigins)) {
      throw createError({ statusCode: 403, statusMessage: 'Cross-origin request refused' })
    }

    if (!isFreshFounderSession(session.session.createdAt)) {
      throw createError({
        statusCode: 401,
        statusMessage: 'Sign in again to use the founder console',
        data: { code: FOUNDER_REAUTH_CODE },
      })
    }

    await founderMutationLimiter(event)
  }

  return session
}

export interface FounderActionRecord {
  action: string
  organizationId?: string | null
  organizationName?: string | null
  targetEmail?: string | null
  metadata?: Record<string, unknown>
}

/**
 * Append one entry to the founder audit trail.
 *
 * Awaited, not fire-and-forget: an action that cannot be recorded should be
 * reported as failed rather than leave no trace, so callers record *before*
 * returning success.
 */
export async function recordFounderAction(
  event: H3Event,
  session: AuthSession,
  record: FounderActionRecord,
): Promise<void> {
  await db.insert(founderAuditLog).values({
    actorUserId: session.user.id,
    actorEmail: session.user.email,
    action: record.action,
    organizationId: record.organizationId ?? null,
    organizationName: record.organizationName ?? null,
    targetEmail: record.targetEmail ?? null,
    metadata: record.metadata ?? null,
    ipAddress: getClientIp(event),
    userAgent: getHeader(event, 'user-agent')?.slice(0, 500) ?? null,
  })
  logInfo('founder.action', {
    action: record.action,
    actor_user_id: session.user.id,
    organization_id: record.organizationId ?? undefined,
  })
}
