import { and, eq } from 'drizzle-orm'
import { GetObjectCommand } from '@aws-sdk/client-s3'
import { careerPageAsset } from '../../../../../database/schema'
import { resolveCareerPageBySlug } from '../../../../../utils/careerPage'
import { publicJobSlugSchema } from '../../../../../utils/schemas/publicApplication'
import { careerAssetIdSchema, CAREER_ASSET_MIME_TYPES } from '../../../../../utils/schemas/careerPage'

/**
 * GET /api/public/career-page/:slug/assets/:id
 *
 * Public, no auth. Streams a media-library image through our origin. The
 * asset must belong to the org the slug resolves to, so ids can't be used to
 * read another org's images.
 *
 * Library ids are unique per upload (a replaced image gets a new id), so the
 * response is cacheable for a long time without a version query.
 */
export default defineEventHandler(async (event) => {
  const { slug, id } = await getValidatedRouterParams(event, (p) => ({
    ...publicJobSlugSchema.parse(p),
    ...careerAssetIdSchema.parse(p),
  }))

  const resolved = await resolveCareerPageBySlug(slug)
  if (!resolved) {
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  }

  const asset = await db.query.careerPageAsset.findFirst({
    where: and(eq(careerPageAsset.id, id), eq(careerPageAsset.organizationId, resolved.org.id)),
    columns: { storageKey: true, mimeType: true, sizeBytes: true },
  })
  if (!asset) {
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  }

  const s3Response = await getS3Client().send(
    new GetObjectCommand({ Bucket: env.S3_BUCKET, Key: asset.storageKey }),
  )
  if (!s3Response.Body) {
    throw createError({ statusCode: 500, statusMessage: 'Failed to retrieve image' })
  }

  // Force a safe image content type — never echo an untrusted stored value.
  const contentType = (CAREER_ASSET_MIME_TYPES as readonly string[]).includes(asset.mimeType)
    ? asset.mimeType
    : 'image/webp'

  const headers: Record<string, string> = {
    'Content-Type': contentType,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'public, max-age=604800, immutable',
  }
  if (s3Response.ContentLength) {
    headers['Content-Length'] = String(s3Response.ContentLength)
  }
  setResponseHeaders(event, headers)

  return s3Response.Body.transformToWebStream()
})
