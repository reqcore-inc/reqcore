import { and, eq } from 'drizzle-orm'
import { memberProfile } from '../../database/schema'
import { fallbackAccountImage } from '../../../shared/member-profile'

/**
 * GET /api/member-profile/portrait
 *
 * The one avatar URL the dashboard chrome needs: the portrait uploaded for the
 * active org's team page, else the account image from the auth provider, else
 * null — the caller draws initials.
 *
 * Deliberately narrower than GET /api/member-profile, which also resolves the
 * career page and the org's plan: this one is read on every dashboard page for
 * the top bar, so it stays a single indexed lookup.
 */
export default defineEventHandler(async (event) => {
  const session = await requireAuth(event)

  const profile = await db.query.memberProfile.findFirst({
    where: and(
      eq(memberProfile.organizationId, session.session.activeOrganizationId),
      eq(memberProfile.userId, session.user.id),
    ),
    columns: { avatarStorageKey: true, updatedAt: true },
  })

  return {
    avatarUrl: profile?.avatarStorageKey
      // Cache-busted so a replaced portrait is not served from the private cache.
      ? `/api/member-profile/avatar?v=${profile.updatedAt.getTime()}`
      : fallbackAccountImage(session.user.image),
  }
})
