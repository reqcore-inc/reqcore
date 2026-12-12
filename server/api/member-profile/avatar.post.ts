import { and, eq } from 'drizzle-orm'
import { fileTypeFromBuffer } from 'file-type'
import { memberProfile } from '../../database/schema'
import { optimizeMemberAvatar } from '../../utils/careerAssetImage'
import { ensureOwnProfile } from '../../utils/memberProfile'
import { CAREER_ASSET_MIME_TYPES, type CareerAssetMime } from '../../utils/schemas/careerPage'
import { MEMBER_PROFILE_LIMITS } from '../../../shared/member-profile'

/**
 * POST /api/member-profile/avatar
 *
 * Upload the signed-in user's portrait for the active org. Multipart form with
 * a single `file` part (PNG / JPEG / WebP, ≤ 8 MB). Normalised to a square
 * WebP, stored under a server-generated key and pointed at from the profile
 * row — which is created on the spot if the person has not saved one yet.
 *
 * Same ordering as the career-page brand slots: object first, row second
 * (rolling the object back if that fails), previous object last.
 */
export default defineEventHandler(async (event) => {
  const session = await requireAuth(event)
  const orgId = session.session.activeOrganizationId
  const userId = session.user.id

  const formData = await readMultipartFormData(event)
  const filePart = formData?.find((p) => p.name === 'file')
  if (!filePart?.data || !filePart.filename) {
    throw createError({ statusCode: 400, statusMessage: 'No file provided' })
  }
  if (filePart.data.length > MEMBER_PROFILE_LIMITS.avatarUploadMaxBytes) {
    throw createError({
      statusCode: 413,
      statusMessage: `Image too large. Maximum size is ${MEMBER_PROFILE_LIMITS.avatarUploadMaxBytes / 1024 / 1024} MB.`,
    })
  }

  // MIME from magic bytes — never trust the Content-Type header.
  const detected = await fileTypeFromBuffer(filePart.data)
  if (!detected || !CAREER_ASSET_MIME_TYPES.includes(detected.mime as CareerAssetMime)) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid image type. Allowed: PNG, JPEG, WebP.' })
  }

  let optimized: Buffer
  try {
    optimized = await optimizeMemberAvatar(filePart.data)
  } catch {
    throw createError({
      statusCode: 400,
      statusMessage: 'The image could not be processed. Try a different PNG, JPEG, or WebP image.',
    })
  }

  const profile = await ensureOwnProfile(orgId, userId, session.user.name)
  const previousKey = profile.avatarStorageKey
  const storageKey = `member-profile/${orgId}/${userId}/${crypto.randomUUID()}.webp`
  const updatedAt = new Date()

  await uploadToS3(storageKey, optimized, 'image/webp')

  try {
    await db
      .update(memberProfile)
      .set({ avatarStorageKey: storageKey, updatedAt })
      .where(and(eq(memberProfile.organizationId, orgId), eq(memberProfile.userId, userId)))
  } catch (dbError) {
    try {
      await deleteFromS3(storageKey)
    } catch (cleanupError) {
      logWarn('member_profile.avatar_s3_orphan_cleanup_failed', {
        storage_key: storageKey,
        error_message: cleanupError instanceof Error ? cleanupError.message : String(cleanupError),
      })
    }
    throw dbError
  }

  if (previousKey && previousKey !== storageKey) {
    try {
      await deleteFromS3(previousKey)
    } catch (cleanupError) {
      logWarn('member_profile.avatar_previous_cleanup_failed', {
        storage_key: previousKey,
        error_message: cleanupError instanceof Error ? cleanupError.message : String(cleanupError),
      })
    }
  }

  logApiRequest(event, session, 'member_profile.avatar_uploaded', { size_bytes: optimized.length })

  return {
    hasAvatar: true,
    avatarUrl: `/api/member-profile/avatar?v=${updatedAt.getTime()}`,
    updatedAt,
  }
})
