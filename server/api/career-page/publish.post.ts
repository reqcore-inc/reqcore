import { sql } from 'drizzle-orm'
import { careerPage } from '../../database/schema'
import { careerSiteContentSchema } from '../../utils/schemas/careerPage'
import { deriveLegacyFields } from '../../../shared/career-site'
import type { CareerSiteContent } from '../../../shared/career-site'

/**
 * POST /api/career-page/publish
 *
 * Make the submitted builder content the live page. The body is the editor's
 * current state rather than "whatever draft is stored" so a publish can't race
 * an in-flight autosave. The flat headline/description/accent columns are
 * re-derived from the content so the job page header, SEO meta and feeds keep
 * reading the same values the page shows.
 *
 * Publishing is also what puts the page online: a career page is off until its
 * first publish (see `careerPage.enabled`), so this sets `enabled` on the way
 * in. Only on the *first* publish, though — an org that deliberately took its
 * page down with the live switch keeps it down while it edits and republishes.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { organization: ['update'] })
  const orgId = session.session.activeOrganizationId

  await assertPlanFeature(orgId, 'careerPage')

  const content = await readValidatedBody(event, careerSiteContentSchema.parse) as CareerSiteContent
  const legacy = deriveLegacyFields(content)
  const now = new Date()

  const [result] = await db
    .insert(careerPage)
    .values({
      organizationId: orgId,
      enabled: true,
      theme: content.theme,
      sections: content.sections,
      draft: null,
      publishedAt: now,
      ...legacy,
    })
    .onConflictDoUpdate({
      target: careerPage.organizationId,
      set: {
        // First publish takes the page live; later ones leave the switch alone.
        // Bare column references here read the existing row.
        enabled: sql`case when ${careerPage.publishedAt} is null then true else ${careerPage.enabled} end`,
        theme: content.theme,
        sections: content.sections,
        draft: null,
        publishedAt: now,
        ...legacy,
        updatedAt: now,
      },
    })
    .returning({ enabled: careerPage.enabled, publishedAt: careerPage.publishedAt, updatedAt: careerPage.updatedAt })

  if (!result) {
    throw createError({ statusCode: 500, statusMessage: 'Failed to publish career page' })
  }

  logApiRequest(event, session, 'career_page.published', {
    sections: content.sections.length,
    preset: content.theme.preset,
    enabled: result.enabled,
  })
  await recordActivity({
    organizationId: orgId,
    actorId: session.user.id,
    action: 'updated',
    resourceType: 'organization',
    resourceId: orgId,
    metadata: { settingsArea: 'career_page', published: true, sections: content.sections.length },
  })

  return { enabled: result.enabled, publishedAt: result.publishedAt, updatedAt: result.updatedAt }
})
