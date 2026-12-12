import { eq, count } from 'drizzle-orm'
import { fileTypeFromBuffer } from 'file-type'
import { careerPageAsset, organization } from '../../../database/schema'
import { optimizeCareerImage } from '../../../utils/careerAssetImage'
import { careerLibraryAssetUrl, resolveAssetAlt } from '../../../utils/careerPage'
import { CAREER_ASSET_MIME_TYPES, CAREER_LIBRARY_UPLOAD_MAX_BYTES, type CareerAssetMime } from '../../../utils/schemas/careerPage'
import { CAREER_LIMITS } from '../../../../shared/career-site'
import { sanitizeFilename } from '../../../utils/schemas/document'

/**
 * POST /api/career-page/assets
 *
 * Add an image to the org's career-page media library. Multipart form with a
 * single `file` part (PNG / JPEG / WebP, ≤ 15 MB). The image is normalized to
 * WebP, stored under a server-generated key and returned with its public URL
 * so the builder can reference it from a section immediately.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { organization: ['update'] })
  const orgId = session.session.activeOrganizationId

  await assertPlanFeature(orgId, 'careerPage')

  const [{ total } = { total: 0 }] = await db
    .select({ total: count() })
    .from(careerPageAsset)
    .where(eq(careerPageAsset.organizationId, orgId))
  if (total >= CAREER_LIMITS.maxAssets) {
    throw createError({
      statusCode: 409,
      statusMessage: `Media library is full (${CAREER_LIMITS.maxAssets} images). Remove images you no longer use.`,
    })
  }

  const formData = await readMultipartFormData(event)
  const filePart = formData?.find((p) => p.name === 'file')
  if (!filePart?.data || !filePart.filename) {
    throw createError({ statusCode: 400, statusMessage: 'No file provided' })
  }

  if (filePart.data.length > CAREER_LIBRARY_UPLOAD_MAX_BYTES) {
    throw createError({
      statusCode: 413,
      statusMessage: `Image too large. Maximum size is ${CAREER_LIBRARY_UPLOAD_MAX_BYTES / 1024 / 1024} MB.`,
    })
  }

  // MIME from magic bytes — never trust the Content-Type header.
  const detected = await fileTypeFromBuffer(filePart.data)
  if (!detected || !CAREER_ASSET_MIME_TYPES.includes(detected.mime as CareerAssetMime)) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid image type. Allowed: PNG, JPEG, WebP.' })
  }

  let optimized: Awaited<ReturnType<typeof optimizeCareerImage>>
  try {
    optimized = await optimizeCareerImage(filePart.data)
  } catch {
    throw createError({
      statusCode: 400,
      statusMessage: 'The image could not be processed. Try a different PNG, JPEG, or WebP image.',
    })
  }

  const id = crypto.randomUUID()
  const storageKey = `career-page/${orgId}/library/${id}.webp`
  const fileName = sanitizeFilename(filePart.filename).slice(0, 120) || 'image.webp'

  await uploadToS3(storageKey, optimized.buffer, 'image/webp')

  try {
    await db.insert(careerPageAsset).values({
      id,
      organizationId: orgId,
      storageKey,
      mimeType: 'image/webp',
      width: optimized.width,
      height: optimized.height,
      sizeBytes: optimized.buffer.length,
      fileName,
    })
  } catch (dbError) {
    try {
      await deleteFromS3(storageKey)
    } catch (cleanupError) {
      logWarn('career_page.library_s3_orphan_cleanup_failed', {
        storage_key: storageKey,
        error_message: cleanupError instanceof Error ? cleanupError.message : String(cleanupError),
      })
    }
    throw dbError
  }

  const org = await db.query.organization.findFirst({
    where: eq(organization.id, orgId),
    columns: { slug: true },
  })

  logApiRequest(event, session, 'career_page.library_asset_uploaded', { size_bytes: optimized.buffer.length })

  return {
    id,
    url: careerLibraryAssetUrl(org?.slug ?? orgId, id),
    width: optimized.width,
    height: optimized.height,
    sizeBytes: optimized.buffer.length,
    fileName,
    // A fresh upload has no author-supplied alt yet — the library prompts for
    // one. Until then the filename fallback stands in.
    alt: resolveAssetAlt(null, fileName),
    altText: null,
    createdAt: new Date().toISOString(),
  }
})
