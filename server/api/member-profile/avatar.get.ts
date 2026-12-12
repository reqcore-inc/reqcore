import { GetObjectCommand } from '@aws-sdk/client-s3'
import { findOwnProfile } from '../../utils/memberProfile'

/**
 * GET /api/member-profile/avatar
 *
 * Streams the signed-in user's own portrait for the settings page. Separate
 * from the public route because a hidden profile has no public URL, and the
 * person editing it still needs to see what they uploaded.
 */
export default defineEventHandler(async (event) => {
  const session = await requireAuth(event)
  const profile = await findOwnProfile(session.session.activeOrganizationId, session.user.id)
  if (!profile?.avatarStorageKey) {
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  }

  const s3Response = await getS3Client().send(
    new GetObjectCommand({ Bucket: env.S3_BUCKET, Key: profile.avatarStorageKey }),
  )
  if (!s3Response.Body) {
    throw createError({ statusCode: 500, statusMessage: 'Failed to retrieve image' })
  }

  const headers: Record<string, string> = {
    'Content-Type': 'image/webp',
    'X-Content-Type-Options': 'nosniff',
    // Own image only; cache-busted with ?v=<updatedAt> by the caller.
    'Cache-Control': 'private, max-age=3600',
  }
  if (s3Response.ContentLength) headers['Content-Length'] = String(s3Response.ContentLength)
  setResponseHeaders(event, headers)

  return s3Response.Body.transformToWebStream()
})
