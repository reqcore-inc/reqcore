import { and, eq, gte, or, sql } from 'drizzle-orm'
import { invitation } from '../database/schema'
import {
  ORG_INVITATION_EXPIRES_IN_SECONDS,
  OUTBOUND_LIMITS,
  OUTBOUND_LIMIT_WINDOW_MS,
} from '~~/shared/abuse-limits'

/**
 * Count invitation *emails* this organization has sent in the trailing window.
 *
 * Counting `invitation` rows created in the window is not the same thing.
 * Better Auth's `/organization/invite-member` has two branches: a new
 * invitation inserts a row, while `resend: true` on an existing pending
 * invitation only bumps `expiresAt` and re-sends the email — no new row, and
 * (crucially) it returns before `invitationLimit` is ever consulted. An org
 * sitting on 25 invitations created yesterday could therefore press "Resend"
 * without limit and relay unbounded mail while a createdAt-based count stayed
 * at zero, which is exactly the spam-relay pattern shared/abuse-limits.ts
 * exists to stop.
 *
 * Both branches set `expiresAt = <send time> + ORG_INVITATION_EXPIRES_IN_SECONDS`,
 * so the send time is recoverable from it. The `createdAt` clause is a fallback:
 * if the expiry setting is ever changed, rows written under the old value stop
 * satisfying the derived bound, and new invitations must still be counted.
 *
 * Canceled and accepted invitations count too — the email went out either way.
 */
export async function countRecentInvitationSends(organizationId: string): Promise<number> {
  const now = Date.now()
  const windowStart = new Date(now - OUTBOUND_LIMIT_WINDOW_MS)
  const expiresAfter = new Date(
    now - OUTBOUND_LIMIT_WINDOW_MS + ORG_INVITATION_EXPIRES_IN_SECONDS * 1000,
  )

  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(invitation)
    .where(and(
      eq(invitation.organizationId, organizationId),
      or(
        gte(invitation.expiresAt, expiresAfter),
        gte(invitation.createdAt, windowStart),
      ),
    ))

  return row?.count ?? 0
}

/**
 * Refuse the request when the organization has already sent its hourly
 * allowance of invitation emails.
 *
 * Enforced at the HTTP boundary (server/api/auth/[...all].ts) because that is
 * the only place both the create and the resend branch pass through. The
 * `invitationLimit` hook in server/utils/auth.ts covers the same cap for
 * server-side `auth.api.createInvitation()` calls, which never touch this
 * route.
 */
export async function assertInvitationSendLimit(organizationId: string): Promise<void> {
  if (await countRecentInvitationSends(organizationId) >= OUTBOUND_LIMITS.orgInvitesPerHour) {
    throw createError({
      statusCode: 429,
      statusMessage: 'This organization has sent too many invitations in the past hour. Please try again later.',
    })
  }
}
