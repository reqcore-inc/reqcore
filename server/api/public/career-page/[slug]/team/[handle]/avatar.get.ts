import { GetObjectCommand } from '@aws-sdk/client-s3'
import { resolveCareerPageBySlug } from '../../../../../../utils/careerPage'
import { findVisibleTeamProfile } from '../../../../../../utils/memberProfile'
import { publicJobSlugSchema } from '../../../../../../utils/schemas/publicApplication'
import { memberProfileHandleParamSchema } from '../../../../../../utils/schemas/memberProfile'

/**
 * GET /api/public/career-page/:slug/team/:handle/avatar
 *
 * Public, no auth. Streams a colleague's portrait through our origin. Only a
 * visible profile of a current member resolves — a person who switched their
 * profile off, or left the org, takes their picture with them.
 *
 * Callers cache-bust with ?v=<updatedAt>, so a long cache is safe.
 */
export default defineEventHandler(async (event) => {
  const { slug, handle } = await getValidatedRouterParams(event, (p) => ({
    ...publicJobSlugSchema.parse(p),
    ...memberProfileHandleParamSchema.parse(p),
  }))

  const resolved = await resolveCareerPageBySlug(slug)
  if (!resolved || !resolved.config?.enabled) {
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  }

  const profile = await findVisibleTeamProfile(resolved.org.id, resolved.canonicalSlug, handle)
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
    'Cache-Control': 'public, max-age=86400',
  }
  if (s3Response.ContentLength) headers['Content-Length'] = String(s3Response.ContentLength)
  setResponseHeaders(event, headers)

  return s3Response.Body.transformToWebStream()
})
