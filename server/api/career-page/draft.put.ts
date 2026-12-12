import { eq } from 'drizzle-orm'
import { careerPage } from '../../database/schema'
import { careerSiteContentSchema } from '../../utils/schemas/careerPage'
import { careerContentSignature, normalizeSections } from '../../../shared/career-site'
import type { CareerSiteContent } from '../../../shared/career-site'

/**
 * PUT /api/career-page/draft
 *
 * Autosave the builder's working copy. The draft never affects the public
 * page; `POST /api/career-page/publish` promotes it. Saving a draft identical
 * to what is already published clears the draft instead, so "unpublished
 * changes" only shows when there are some.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { organization: ['update'] })
  const orgId = session.session.activeOrganizationId

  await assertPlanFeature(orgId, 'careerPage')

  const content = await readValidatedBody(event, careerSiteContentSchema.parse) as CareerSiteContent

  const existing = await db.query.careerPage.findFirst({
    where: eq(careerPage.organizationId, orgId),
    columns: { theme: true, sections: true },
  })

  // Key-order-independent, and normalized the same way the builder normalizes
  // what it sends: the stored copy comes out of jsonb with its keys re-ordered.
  const matchesPublished = !!existing?.sections?.length
    && careerContentSignature({
      theme: existing.theme as CareerSiteContent['theme'],
      sections: normalizeSections(structuredClone(existing.sections) as CareerSiteContent['sections']),
    }) === careerContentSignature(content)

  const savedAt = new Date().toISOString()
  const draft = matchesPublished ? null : { ...content, savedAt }

  await db
    .insert(careerPage)
    .values({ organizationId: orgId, draft })
    .onConflictDoUpdate({
      target: careerPage.organizationId,
      // Deliberately not touching updatedAt: it cache-busts public asset URLs.
      set: { draft },
    })

  return { hasDraft: !!draft, savedAt }
})
