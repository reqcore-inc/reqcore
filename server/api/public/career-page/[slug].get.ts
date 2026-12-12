import { eq, and, desc } from 'drizzle-orm'
import { job } from '../../../database/schema'
import { openJobCondition } from '../../../utils/jobAvailability'
import { resolveCareerPageBySlug, resolveCareerSectionAssets, resolvePublicCareerIdentity } from '../../../utils/careerPage'
import { listVisibleTeam } from '../../../utils/memberProfile'
import { publicJobSlugSchema } from '../../../utils/schemas/publicApplication'
import { resolvePublishedContent, deriveLegacyFields } from '../../../../shared/career-site'
import { showsPoweredByBadge } from '../../../../shared/billing'
import { resolveOrgPlanId } from '../../../utils/billing/plan'

/**
 * GET /api/public/career-page/:slug
 * Public, no auth. Returns the org's branded career-page payload: identity
 * (name, logo), the published theme + sections with their images resolved to
 * public URLs, the open jobs, and the colleagues with a visible profile.
 *
 * The `:slug` may be a custom career-page slug or the org slug (custom wins).
 * `canonicalSlug` lets the page emit a canonical URL when both resolve.
 *
 * - Org not found → 404.
 * - Org found but page disabled → 200 with `{ offline: true }` so the
 *   page can render an "unavailable" state rather than a hard 404.
 */
export default defineEventHandler(async (event) => {
  const { slug } = await getValidatedRouterParams(event, publicJobSlugSchema.parse)

  const resolved = await resolveCareerPageBySlug(slug)
  if (!resolved) {
    throw createError({ statusCode: 404, statusMessage: 'Career page not found' })
  }
  const { org, config, canonicalSlug } = resolved

  // Logo, banner, lockup settings and content language — shared with the
  // member profile pages so every page under /career/:slug shows one brand.
  const identity = resolvePublicCareerIdentity(resolved)
  const { enabled, ...brand } = identity

  if (!enabled) {
    return {
      offline: true,
      canonicalSlug,
      ...brand,
      accentColor: null,
      headline: null,
      description: null,
      theme: null,
      sections: [],
      assets: {},
      jobs: [],
      openApplication: null,
      team: [],
      // A switched-off page renders an "unavailable" notice, not the site, so
      // this is only here to keep the payload one shape.
      poweredBy: true,
    }
  }

  // The org's open application, for the open-application block's button.
  // Only when it is actually taking applications: a paused one leaves the
  // block unrendered rather than linking to a closed form. Resolved before the
  // content because the legacy-derived page needs to know whether to carry
  // the block at all.
  //
  // The team is resolved up front for the same reason: the derived page
  // carries the team block only when somebody has a visible profile.
  const [openApplication, team, tier] = await Promise.all([
    db.query.job.findFirst({
      where: and(
        eq(job.organizationId, org.id),
        eq(job.kind, 'open_application'),
        openJobCondition(),
      ),
      columns: { slug: true, title: true },
    }),
    listVisibleTeam(org.id, canonicalSlug),
    // Decides the "Powered by Reqcore" badge below — see `poweredBy`.
    resolveOrgPlanId(org.id),
  ])

  const content = resolvePublishedContent(
    { theme: config?.theme ?? null, sections: config?.sections ?? null },
    {
      headline: config?.headline ?? null,
      description: config?.description ?? null,
      accentColor: config?.accentColor ?? null,
      orgName: org.name,
      hasOpenApplication: !!openApplication,
      hasTeam: team.length > 0,
    },
  )
  // Hidden sections never leave the server.
  const sections = content.sections.filter((s) => s.visible)
  const legacy = deriveLegacyFields(content)

  const [jobs, assets] = await Promise.all([
    db.query.job.findMany({
      // A test role stays out of the org's branded careers page too — that page
      // is shown to real candidates.
      // The open application has its own block on this page (the
      // `open_application` section) and must not also appear among the roles.
      where: and(
        eq(job.organizationId, org.id),
        openJobCondition(),
        eq(job.isTest, false),
        eq(job.visibility, 'public'),
        eq(job.kind, 'role'),
      ),
      orderBy: [desc(job.createdAt)],
      columns: {
        id: true,
        title: true,
        slug: true,
        location: true,
        type: true,
        experienceLevel: true,
        remoteStatus: true,
        salaryMin: true,
        salaryMax: true,
        salaryCurrency: true,
        salaryUnit: true,
        salaryNegotiable: true,
        createdAt: true,
        departmentId: true,
        // Only as the fallback below — see the flattening note.
        department: true,
      },
      // The department name is read from the department row, not from the
      // mirrored `job.department` text: renaming a department in Settings does
      // not rewrite the roles that carry its old name, so the text column can
      // be stale, and a career page grouped by a name nobody uses any more is
      // worse than no grouping. The text is the fallback for roles that were
      // given a department before the org tree existed.
      with: { departmentRef: { columns: { name: true } } },
    }),
    resolveCareerSectionAssets(org.id, canonicalSlug, sections),
  ])

  return {
    offline: false,
    canonicalSlug,
    ...brand,
    accentColor: legacy.accentColor,
    headline: legacy.headline,
    description: legacy.description,
    theme: content.theme,
    sections,
    assets,
    jobs: jobs.map(({ departmentRef, department, ...j }) => ({
      ...j,
      department: departmentRef?.name ?? department,
    })),
    /** Slug of the org's open application, or null. The renderer turns it
     *  into the apply link on the open-application block. */
    openApplication: openApplication ? { slug: openApplication.slug, title: openApplication.title } : null,
    /** Colleagues with a visible profile, for the team block. Each links to
     *  /career/:slug/team/:handle. */
    team,
    /**
     * Whether the footer carries the "Powered by Reqcore" badge. Free and Start
     * career pages do — that badge is the acquisition surface the free tier is
     * paid for with. Removing it is the `whiteLabel` entitlement, at the same
     * tier as the custom domain this page may already be served from.
     */
    poweredBy: showsPoweredByBadge(tier),
  }
})
