import { GetObjectCommand } from '@aws-sdk/client-s3'
import { findMemberPortrait } from '../../../utils/memberProfile'
import { memberUserIdParamSchema } from '../../../utils/schemas/memberProfile'

/**
 * GET /api/members/:userId/avatar
 *
 * Streams a colleague's portrait to anyone in the same workspace, so the
 * member lists and the org chart can show faces instead of initials.
 *
 * Gated by `organization: ['read']` — the same gate as the member list this
 * picture belongs to — and scoped to the caller's active organization, so a
 * user id from another workspace resolves to nothing. `visible` is not
 * consulted: it governs the public career page, not what colleagues see.
 *
 * Callers cache-bust with ?v=<updatedAt>; the cache stays private because the
 * picture is only for members.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { organization: ['read'] })
  const { userId } = await getValidatedRouterParams(event, memberUserIdParamSchema.parse)

  const profile = await findMemberPortrait(session.session.activeOrganizationId, userId)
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
    // Portraits are always re-encoded to WebP on upload.
    'Content-Type': 'image/webp',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'private, max-age=3600',
  }
  if (s3Response.ContentLength) headers['Content-Length'] = String(s3Response.ContentLength)
  setResponseHeaders(event, headers)

  return s3Response.Body.transformToWebStream()
})
