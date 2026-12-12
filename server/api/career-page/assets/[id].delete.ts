import { and, eq } from 'drizzle-orm'
import { careerPageAsset } from '../../../database/schema'
import { careerAssetIdSchema } from '../../../utils/schemas/careerPage'

/**
 * DELETE /api/career-page/assets/:id
 *
 * Remove an image from the media library. Sections that still reference the
 * id render without it; the builder drops the reference on its side.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { organization: ['update'] })
  const orgId = session.session.activeOrganizationId

  await assertPlanFeature(orgId, 'careerPage')

  const { id } = await getValidatedRouterParams(event, careerAssetIdSchema.parse)

  const [removed] = await db
    .delete(careerPageAsset)
    .where(and(eq(careerPageAsset.id, id), eq(careerPageAsset.organizationId, orgId)))
    .returning({ storageKey: careerPageAsset.storageKey })

  if (!removed) {
    throw createError({ statusCode: 404, statusMessage: 'Image not found' })
  }

  try {
    await deleteFromS3(removed.storageKey)
  } catch (cleanupError) {
    logWarn('career_page.library_asset_delete_s3_failed', {
      storage_key: removed.storageKey,
      error_message: cleanupError instanceof Error ? cleanupError.message : String(cleanupError),
    })
  }

  logApiRequest(event, session, 'career_page.library_asset_deleted')
  return { id }
})
