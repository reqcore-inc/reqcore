import { and, eq } from 'drizzle-orm'
import { memberProfile } from '../../database/schema'
import { findOwnProfile } from '../../utils/memberProfile'

/**
 * DELETE /api/member-profile/avatar
 *
 * Remove the signed-in user's portrait in the active org. The card and the
 * profile page fall back to the account image, then to initials.
 */
export default defineEventHandler(async (event) => {
  const session = await requireAuth(event)
  const orgId = session.session.activeOrganizationId
  const userId = session.user.id

  const profile = await findOwnProfile(orgId, userId)
  const updatedAt = new Date()

  if (profile?.avatarStorageKey) {
    await db
      .update(memberProfile)
      .set({ avatarStorageKey: null, updatedAt })
      .where(and(eq(memberProfile.organizationId, orgId), eq(memberProfile.userId, userId)))

    try {
      await deleteFromS3(profile.avatarStorageKey)
    } catch (cleanupError) {
      logWarn('member_profile.avatar_delete_s3_failed', {
        storage_key: profile.avatarStorageKey,
        error_message: cleanupError instanceof Error ? cleanupError.message : String(cleanupError),
      })
    }
    logApiRequest(event, session, 'member_profile.avatar_removed')
  }

  return { hasAvatar: false, avatarUrl: null, updatedAt }
})
