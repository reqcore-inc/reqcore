import { and, count, eq } from 'drizzle-orm'
import { job } from '../../../../../database/schema'
import { openJobCondition } from '../../../../../utils/jobAvailability'
import { resolveCareerPageBySlug, resolvePublicCareerIdentity } from '../../../../../utils/careerPage'
import { findVisibleTeamProfile, listVisibleTeam } from '../../../../../utils/memberProfile'
import { publicJobSlugSchema } from '../../../../../utils/schemas/publicApplication'
import { memberProfileHandleParamSchema } from '../../../../../utils/schemas/memberProfile'
import { resolvePublishedContent } from '../../../../../../shared/career-site'
import { showsPoweredByBadge } from '../../../../../../shared/billing'
import { resolveOrgPlanId } from '../../../../../utils/billing/plan'

/**
 * GET /api/public/career-page/:slug/team/:handle
 *
 * Public, no auth. One colleague's profile page under the org's career site:
 * the org identity and theme (so the page is drawn like the rest of the
 * site), the person, the rest of the visible team for "also at …", and how
 * many roles are open for the closing prompt.
 *
 * - Org not found, or no visible profile with that handle → 404.
 * - Page disabled → 200 with `{ offline: true }`, mirroring the career page.
 */
export default defineEventHandler(async (event) => {
  const { slug, handle } = await getValidatedRouterParams(event, (p) => ({
    ...publicJobSlugSchema.parse(p),
    ...memberProfileHandleParamSchema.parse(p),
  }))

  const resolved = await resolveCareerPageBySlug(slug)
  if (!resolved) {
    throw createError({ statusCode: 404, statusMessage: 'Career page not found' })
  }
  const { org, config, canonicalSlug } = resolved
  const identity = resolvePublicCareerIdentity(resolved)

  if (!identity.enabled) {
    return {
      offline: true,
      canonicalSlug,
      ...identity,
      theme: null,
      profile: null,
      colleagues: [],
      openRoles: 0,
      // Only here to keep the payload one shape — an offline page renders the
      // "unavailable" notice rather than the site footer.
      poweredBy: true,
    }
  }

  const profile = await findVisibleTeamProfile(org.id, canonicalSlug, handle)
  if (!profile) {
    throw createError({ statusCode: 404, statusMessage: 'Profile not found' })
  }
  const { avatarStorageKey: _key, ...publicProfile } = profile

  const [team, [{ openRoles } = { openRoles: 0 }], tier] = await Promise.all([
    listVisibleTeam(org.id, canonicalSlug),
    db.select({ openRoles: count() })
      .from(job)
      .where(and(
        eq(job.organizationId, org.id),
        openJobCondition(),
        eq(job.isTest, false),
        eq(job.visibility, 'public'),
        eq(job.kind, 'role'),
      )),
    // Decides the footer badge, exactly as on the career page this profile
    // belongs to — see `poweredBy` there.
    resolveOrgPlanId(org.id),
  ])

  const content = resolvePublishedContent(
    { theme: config?.theme ?? null, sections: config?.sections ?? null },
    {
      headline: config?.headline ?? null,
      description: config?.description ?? null,
      accentColor: config?.accentColor ?? null,
      orgName: org.name,
    },
  )

  return {
    offline: false,
    canonicalSlug,
    ...identity,
    theme: content.theme,
    profile: publicProfile,
    colleagues: team.filter((m) => m.handle !== profile.handle),
    openRoles: Number(openRoles),
    /** Whether the footer carries the "Powered by Reqcore" badge. */
    poweredBy: showsPoweredByBadge(tier),
  }
})
