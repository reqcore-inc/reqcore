import { z } from 'zod'
import { eq } from 'drizzle-orm'
import { GetObjectCommand } from '@aws-sdk/client-s3'
import { organization } from '../../../../database/schema'

/**
 * GET /api/public/organizations/:id/logo
 *
 * Public, no auth. Streams an organization's profile picture from S3 through
 * our origin so the career pages can render it without exposing the bucket —
 * and so the dashboard, which shows the same picture, has one URL to point at.
 *
 * Keyed by id rather than slug because the URL is stored in `organization.logo`
 * and has to survive a rename (shared/organization-logo.ts). Nothing here is
 * secret: the picture is on every public job ad the org runs.
 */
const paramsSchema = z.object({ id: z.string().min(1).max(64) })

export default defineEventHandler(async (event) => {
  const { id } = await getValidatedRouterParams(event, paramsSchema.parse)

  const org = await db.query.organization.findFirst({
    where: eq(organization.id, id),
    columns: { logoStorageKey: true },
  })
  if (!org?.logoStorageKey) {
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  }

  const s3Response = await getS3Client().send(
    new GetObjectCommand({ Bucket: env.S3_BUCKET, Key: org.logoStorageKey }),
  )
  if (!s3Response.Body) {
    throw createError({ statusCode: 500, statusMessage: 'Failed to retrieve image' })
  }

  const headers: Record<string, string> = {
    // Always WebP — storeOrganizationLogo is the only writer of this key.
    'Content-Type': 'image/webp',
    'X-Content-Type-Options': 'nosniff',
    // Callers cache-bust with ?v=<upload time>, so a long cache is safe.
    'Cache-Control': 'public, max-age=86400',
  }
  if (s3Response.ContentLength) {
    headers['Content-Length'] = String(s3Response.ContentLength)
  }
  setResponseHeaders(event, headers)

  return s3Response.Body.transformToWebStream()
})
