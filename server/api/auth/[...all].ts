import { and, eq, inArray } from 'drizzle-orm'
import * as schema from '../../database/schema'
import { isReadOnlyDemoAccountEmail } from '../../../shared/demo-accounts'
import { assertDemoAccountCanUseOrg, getDemoAccountOrgIds, isDemoAccountEmail } from '../../utils/demoOrg'
import { createPreviewReadOnlyError } from '../../utils/previewReadOnly'
import { assertEmailVerified, isOrganizationInvitationSend } from '../../utils/email-verification'
import { assertInvitationSendLimit } from '../../utils/invitation-limits'
import { setBetterAuthClientIpHeader } from '../../utils/rateLimit'

type AuthSession = NonNullable<Awaited<ReturnType<typeof auth.api.getSession>>>

const AUTH_PATH_PREFIX = '/api/auth'

function getAuthPath(pathname: string): string {
  return pathname.startsWith(AUTH_PATH_PREFIX)
    ? pathname.slice(AUTH_PATH_PREFIX.length) || '/'
    : pathname
}

function isDemoOrganizationMutation(authPath: string, method: string): boolean {
  if (!isMutation(method)) return false
  if (!authPath.startsWith('/organization/')) return false
  return authPath !== '/organization/set-active'
}

function isMutation(method: string): boolean {
  return method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS'
}

/**
 * The only Better Auth mutations a handed-out demo login may perform.
 *
 * Everything else — changing the password or email, editing the profile,
 * deleting the account — would let anyone holding the demo credentials lock
 * the rest of the world out of the demo, so it is refused rather than merely
 * discouraged. Sign-in, sign-out and switching to the demo workspace stay
 * open, otherwise the demo is unusable.
 */
const DEMO_ALLOWED_AUTH_MUTATIONS = new Set([
  '/sign-in/email',
  '/sign-in/social',
  '/sign-in/username',
  '/sign-out',
  '/organization/set-active',
])

async function findDemoMembershipOrgId(session: AuthSession): Promise<string | null> {
  const demoOrgIds = await getDemoAccountOrgIds(session.user.email)
  if (demoOrgIds.size === 0) return null

  const [demoMembership] = await db
    .select({ organizationId: schema.member.organizationId })
    .from(schema.member)
    .where(and(
      eq(schema.member.userId, session.user.id),
      inArray(schema.member.organizationId, [...demoOrgIds]),
    ))
    .limit(1)

  return demoMembership?.organizationId ?? null
}

async function normalizeDemoActiveOrganization(session: AuthSession): Promise<AuthSession> {
  if (!isDemoAccountEmail(session.user.email)) return session

  const activeOrganizationId = (session.session as { activeOrganizationId?: string }).activeOrganizationId
  const demoOrgIds = await getDemoAccountOrgIds(session.user.email)
  if (activeOrganizationId && demoOrgIds.has(activeOrganizationId)) return session

  const demoOrgId = await findDemoMembershipOrgId(session)
  if (!demoOrgId) return session

  await db
    .update(schema.session)
    .set({
      activeOrganizationId: demoOrgId,
      updatedAt: new Date(),
    })
    .where(eq(schema.session.id, session.session.id))

  return {
    ...session,
    session: {
      ...session.session,
      activeOrganizationId: demoOrgId,
    },
  } as AuthSession
}

async function resolveRequestedOrganizationId(body: unknown): Promise<string | null> {
  if (!body || typeof body !== 'object') return null

  const input = body as { organizationId?: unknown; organizationSlug?: unknown }
  if (typeof input.organizationId === 'string' && input.organizationId) {
    return input.organizationId
  }

  if (typeof input.organizationSlug === 'string' && input.organizationSlug) {
    const [org] = await db
      .select({ id: schema.organization.id })
      .from(schema.organization)
      .where(eq(schema.organization.slug, input.organizationSlug))
      .limit(1)
    return org?.id ?? null
  }

  return null
}

async function enforceDemoAccountAuthRequest(
  event: Parameters<typeof getRequestURL>[0],
  authPath: string,
  session: AuthSession | null,
): Promise<void> {
  if (!session || !isDemoAccountEmail(session.user.email)) return

  if (isDemoOrganizationMutation(authPath, event.method)) {
    throw createError({
      statusCode: 403,
      statusMessage: 'The demo account cannot modify organization memberships or settings.',
    })
  }

  if (
    isReadOnlyDemoAccountEmail(session.user.email)
    && isMutation(event.method)
    && !DEMO_ALLOWED_AUTH_MUTATIONS.has(authPath)
  ) {
    throw createPreviewReadOnlyError()
  }

  if (authPath !== '/organization/set-active' || event.method !== 'POST') return

  const body = await readBody(event).catch(() => null)
  const targetOrgId = await resolveRequestedOrganizationId(body)
  await assertDemoAccountCanUseOrg(session.user.email, targetOrgId)
}

/**
 * Which organization an `/organization/invite-member` call is inviting into.
 * Mirrors Better Auth's own resolution: explicit `organizationId` in the body,
 * otherwise the session's active organization.
 */
async function resolveInvitationOrganizationId(
  event: Parameters<typeof getRequestURL>[0],
  session: AuthSession,
): Promise<string | null> {
  const body = await readBody(event).catch(() => null)
  const explicit = (body as { organizationId?: unknown } | null)?.organizationId
  if (typeof explicit === 'string' && explicit) return explicit
  return (session.session as { activeOrganizationId?: string }).activeOrganizationId ?? null
}

/**
 * Clear the department and hiring-team grants of someone who left on their own.
 *
 * `/organization/leave` deletes the member row directly and fires no hook —
 * only `/organization/remove-member` runs `afterRemoveMember` (server/utils/
 * auth.ts), where the same cleanup lives. Without this, walking out of a
 * workspace would leave the row-level grants behind, and they would come back
 * with the person if they ever rejoined.
 *
 * Runs off the response so a failed leave revokes nothing, and never throws —
 * the membership is already gone by the time we get here.
 */
async function revokeGrantsAfterLeave(
  response: Response,
  authPath: string,
  method: string,
  session: AuthSession | null,
): Promise<void> {
  if (!session || method !== 'POST' || authPath !== '/organization/leave' || !response.ok) return

  const body = await response.clone().json().catch(() => null)
  const left = body as { organizationId?: unknown; userId?: unknown } | null
  const organizationId = typeof left?.organizationId === 'string' ? left.organizationId : null
  if (!organizationId || left?.userId !== session.user.id) return

  try {
    await revokeOrganizationGrants({
      organizationId,
      userId: session.user.id,
      email: session.user.email,
    })
  } catch (error) {
    logError('grants.revoke_on_leave_failed', {
      organization_id: organizationId,
      user_id: session.user.id,
      error_message: error instanceof Error ? error.message : 'Unknown error',
    })
  }
}

async function filterDemoOrganizationResponse(
  response: Response,
  authPath: string,
  session: AuthSession | null,
): Promise<Response> {
  if (!session || !isDemoAccountEmail(session.user.email)) return response
  if (authPath !== '/organization/list' || !response.ok) return response

  const body = await response.clone().json().catch(() => null)
  if (!Array.isArray(body)) return response

  const demoOrgIds = await getDemoAccountOrgIds(session.user.email)
  const filtered = body.filter((org: unknown) => {
    return Boolean(
      org
      && typeof org === 'object'
      && demoOrgIds.has((org as { id?: string }).id ?? ''),
    )
  })

  const headers = new Headers(response.headers)
  headers.delete('content-length')
  headers.set('content-type', 'application/json')

  return new Response(JSON.stringify(filtered), {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}

export default defineEventHandler(async (event) => {
  const requestUrl = getRequestURL(event)
  const authPath = getAuthPath(requestUrl.pathname)
  setBetterAuthClientIpHeader(event)

  try {
    const rawSession = await auth.api.getSession({ headers: event.headers })
    const session = rawSession ? await normalizeDemoActiveOrganization(rawSession) : null

    if (session && isOrganizationInvitationSend(authPath, event.method)) {
      assertEmailVerified(session.user)
      // Both the create and the resend branch of invite-member land here, but
      // only the create branch reaches Better Auth's `invitationLimit` hook —
      // the resend branch returns before it. Enforcing the hourly cap at the
      // route covers both. See server/utils/invitation-limits.ts.
      const invitedOrgId = await resolveInvitationOrganizationId(event, session)
      if (invitedOrgId) await assertInvitationSendLimit(invitedOrgId)
    }

    if (session && isLegalAcceptanceProtectedAuthMutation(authPath, event.method)) {
      await requireCurrentLegalAcceptance(session.user.id, session.user.email)
    }

    await enforceDemoAccountAuthRequest(event, authPath, session)

    const response = await auth.handler(toWebRequest(event))
    await revokeGrantsAfterLeave(response, authPath, event.method, session)
    return await filterDemoOrganizationResponse(response, authPath, session)
  } catch (error) {
    if (error && typeof error === 'object' && 'statusCode' in error) {
      throw error
    }

    logError('auth.handler_error', {
      http_method: event.method,
      http_path: redactRequestPath(requestUrl.pathname),
      error_message: error instanceof Error ? error.message : 'Unknown error',
    })

    // Detect BETTER_AUTH_URL mismatch — the #1 self-hosting setup issue
    const requestOrigin = requestUrl.origin
    // Read raw values here: the original failure may be environment validation,
    // so touching the validated env proxy again would replace the useful error.
    const configuredUrl = process.env.BETTER_AUTH_URL?.trim()
      || process.env.RAILWAY_PUBLIC_DOMAIN?.trim()
    const configuredOrigin = configuredUrl
      ? (() => { try { return new URL(configuredUrl.startsWith('http') ? configuredUrl : `https://${configuredUrl}`).origin } catch { return configuredUrl } })()
      : undefined
    const isUrlMismatch = configuredOrigin && requestOrigin !== configuredOrigin

    if (isUrlMismatch) {
      logError('auth.url_mismatch', {
        configured_origin: configuredOrigin,
        request_origin: requestOrigin,
      })
      setResponseStatus(event, 500, 'Auth configuration error')
      return {
        error: true,
        code: 'AUTH_URL_MISMATCH',
        message: `BETTER_AUTH_URL is set to "${configuredOrigin}" but this request came from "${requestOrigin}". `
          + 'Update the BETTER_AUTH_URL environment variable to match your deployment domain, then redeploy.',
      }
    }

    const exposeDetails = isRailwayPreviewEnvironment(process.env.RAILWAY_ENVIRONMENT_NAME) || import.meta.dev
    const details = error instanceof Error ? error.message : 'Unknown error'

    setResponseStatus(event, 500, 'Server Error')
    return {
      error: true,
      code: 'AUTH_HANDLER_ERROR',
      message: exposeDetails
        ? details
        : 'Authentication failed. If you are self-hosting, verify that the BETTER_AUTH_URL environment variable matches your deployment domain (e.g. "https://your-app.up.railway.app") and redeploy.',
    }
  }
})
