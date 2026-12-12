import type { H3Event } from 'h3'
import type { statements } from '~~/shared/permissions'

/**
 * Permission descriptor — maps a resource to the actions being requested.
 *
 * Example: `{ job: ['create'] }` or `{ candidate: ['read', 'update'] }`
 *
 * The type is derived from the shared `statements` constant so that
 * every resource and action is validated at compile time.
 */
type PermissionRequest = {
  [K in keyof typeof statements]?: ReadonlyArray<(typeof statements)[K][number]>
}

type AuthSession = NonNullable<Awaited<ReturnType<typeof auth.api.getSession>>>
type AuthSessionWithActiveOrg = Omit<AuthSession, 'session'> & {
  session: AuthSession['session'] & {
    activeOrganizationId: string
  }
}

/**
 * ─────────────────────────────────────────────────────────────────────
 * requirePermission — the ONLY way to gate an API route.
 * ─────────────────────────────────────────────────────────────────────
 *
 * 1. Authenticates the user (401 if no session).
 * 2. Verifies an active organization is selected (403 if not).
 * 3. Checks the requested permission(s) against Better Auth's AC system (403 if denied).
 *
 * Returns the full session object so callers can extract `activeOrganizationId`
 * and `user` without additional lookups.
 *
 * **Deny-by-default**: if a permission isn't explicitly granted to the user's
 * role in `shared/permissions.ts`, this function throws 403.
 *
 * Usage:
 * ```ts
 * const session = await requirePermission(event, { job: ['create'] })
 * const orgId = session.session.activeOrganizationId
 * ```
 */
export async function requirePermission(
  event: H3Event,
  permissions: PermissionRequest,
): Promise<AuthSessionWithActiveOrg> {
  // ── Step 1: Authenticate ──
  // A route that also calls requireJobAccess() resolves the session twice;
  // the second time comes from the event instead of another round trip.
  const session = await getCachedSession(event)

  if (!session) {
    throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })
  }

  await requireCurrentLegalAcceptance(session.user.id, session.user.email)

  // ── Step 2: Active organization ──
  const activeOrganizationId = (session.session as { activeOrganizationId?: string }).activeOrganizationId

  if (!activeOrganizationId) {
    throw createError({ statusCode: 403, statusMessage: 'No active organization' })
  }

  await assertDemoAccountCanUseOrg(session.user.email, activeOrganizationId)

  // ── Step 3: Permission check (Better Auth AC) ──
  if (!(await holdsPermission(event, permissions))) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Forbidden: insufficient permissions',
    })
  }

  return {
    ...session,
    session: {
      ...session.session,
      activeOrganizationId,
    },
  } as AuthSessionWithActiveOrg
}

/**
 * Better Auth's getSession() is one DB round trip per call. Routes gate twice
 * (org role, then job reach), so the first result is kept on the event.
 */
export async function getCachedSession(event: H3Event): Promise<AuthSession | null> {
  const cached = (event.context as { authSession?: AuthSession | null }).authSession
  if (cached !== undefined) return cached
  const session = await auth.api.getSession({ headers: event.headers })
  ;(event.context as { authSession?: AuthSession | null }).authSession = session
  return session
}

/**
 * Whether the current session holds a permission — the same check
 * `requirePermission` makes, without the throw.
 *
 * For the optional half of a request that is already gated on something else:
 * the FINN job import is a `job: ['create']` route that also fills an empty
 * career-page logo if it can, and a recruiter who may open roles but not edit
 * the org's branding should get the job without the logo rather than a 403 in
 * place of their import.
 *
 * Not a substitute for `requirePermission` — this returns a boolean, so
 * forgetting to act on it fails open. Gate routes with `requirePermission`.
 */
export async function sessionHasPermission(
  event: H3Event,
  permissions: PermissionRequest,
): Promise<boolean> {
  return holdsPermission(event, permissions)
}

/**
 * The one call into Better Auth's access controller.
 *
 * Better Auth answers `{ error: null, success: false }` when the role lacks
 * the permission — `error` is only set for malformed requests — so the
 * decision is `success`, never the absence of `error`. It throws (no active
 * organization, not a member) rather than returning; that is a denial too.
 * Type assertion because the organization plugin extends auth.api at runtime.
 */
async function holdsPermission(event: H3Event, permissions: PermissionRequest): Promise<boolean> {
  try {
    const result = await (auth.api as any).hasPermission({
      headers: event.headers,
      body: {
        permissions: permissions as Record<string, string[]>,
      },
    }) as { error?: unknown, success?: unknown } | null | undefined

    return !result?.error && result?.success === true
  } catch {
    return false
  }
}
