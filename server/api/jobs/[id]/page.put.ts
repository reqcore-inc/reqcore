import { eq, and, inArray } from 'drizzle-orm'
import { job, careerPageAsset } from '../../../database/schema'
import { idParamSchema } from '../../../utils/schemas/job'
import { updateJobPageSchema } from '../../../utils/schemas/careerPage'
import { collectAssetIds } from '../../../../shared/career-site'
import { normalizeJobPageSections } from '../../../../shared/job-page-content'
import type { CareerSection } from '../../../../shared/career-site'

/**
 * PUT /api/jobs/:id/page
 *
 * Save the premium page's section list (see shared/job-page-content.ts).
 * Unlike the career page there is no draft/publish pair: a job page is already
 * gated by the role's own status, so what the builder saves is what an open
 * role shows — the same contract as editing its description.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { job: ['update'] })
  const orgId = session.session.activeOrganizationId

  const { id } = await getValidatedRouterParams(event, idParamSchema.parse)
  const body = await readValidatedBody(event, updateJobPageSchema.parse)
  await requireJobAccess(event, session, id, 'manage')

  // The section images come from the org's own media library. Without this
  // check a guessed asset id would put another organization's photo on a
  // public page — the same guard the premium hero photo gets on PATCH.
  const sections = normalizeJobPageSections(body.sections as CareerSection[])
  const assetIds = collectAssetIds(sections)
  if (assetIds.length) {
    const owned = await db.query.careerPageAsset.findMany({
      where: and(eq(careerPageAsset.organizationId, orgId), inArray(careerPageAsset.id, assetIds)),
      columns: { id: true },
    })
    if (owned.length !== assetIds.length) {
      throw createError({
        statusCode: 422,
        statusMessage: 'An image on this page is not in your media library',
        data: { field: 'sections' },
      })
    }
  }

  await db.update(job)
    .set({
      pageSections: sections,
      ...(body.heroTitleWidth !== undefined ? { heroTitleWidth: body.heroTitleWidth } : {}),
      updatedAt: new Date(),
    })
    .where(and(eq(job.id, id), eq(job.organizationId, orgId)))

  await recordActivity({
    organizationId: orgId,
    actorId: session.user.id,
    action: 'updated',
    resourceType: 'job',
    resourceId: id,
    metadata: { pageSections: sections.length },
  })

  return { sections, heroTitleWidth: body.heroTitleWidth }
})
