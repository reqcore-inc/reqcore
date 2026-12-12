import { and, eq } from 'drizzle-orm'
import { careerPageAsset } from '../../../database/schema'
import { careerAssetIdSchema, careerAssetUpdateSchema } from '../../../utils/schemas/careerPage'
import { resolveAssetAlt } from '../../../utils/careerPage'

/**
 * PATCH /api/career-page/assets/:id
 *
 * Set the alt text on a media-library image. Stored on the asset rather than on
 * each section that uses it, so the same photo carries the same description
 * everywhere and only has to be written once.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { organization: ['update'] })
  const orgId = session.session.activeOrganizationId

  await assertPlanFeature(orgId, 'careerPage')

  const { id } = await getValidatedRouterParams(event, careerAssetIdSchema.parse)
  const { alt } = await readValidatedBody(event, careerAssetUpdateSchema.parse)

  const [updated] = await db
    .update(careerPageAsset)
    .set({ alt })
    .where(and(eq(careerPageAsset.id, id), eq(careerPageAsset.organizationId, orgId)))
    .returning({ id: careerPageAsset.id, fileName: careerPageAsset.fileName, alt: careerPageAsset.alt })

  if (!updated) {
    throw createError({ statusCode: 404, statusMessage: 'Image not found' })
  }

  logApiRequest(event, session, 'career_page.library_asset_alt_updated')

  return {
    id: updated.id,
    alt: resolveAssetAlt(updated.alt, updated.fileName),
    altText: updated.alt,
  }
})
