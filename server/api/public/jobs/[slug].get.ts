import { eq, and } from 'drizzle-orm'
import { isJobPubliclyReachable } from '../../../../shared/job-types'
import { applicationRule, job, organization, orgSettings, careerPage } from '../../../database/schema'
import { openJobCondition } from '../../../utils/jobAvailability'
import { publicJobSlugSchema } from '../../../utils/schemas/publicApplication'
import { OPEN_APPLICATION_DEFAULT_RESPONSE_DAYS } from '../../../../shared/open-application'
import { showsPoweredByBadge, tierHasFeature } from '../../../../shared/billing'
import { effectiveUploadLimitMb } from '../../../../shared/upload-limits'
import { isBillingDisabled, resolveOrgPlanId } from '../../../utils/billing/plan'
import { jobPipelineStagesByKey } from '../../../utils/pipelineStages'
import { careerLibraryAssetUrl, resolveCareerSectionAssets } from '../../../utils/careerPage'
import { contentLanguageTag } from '../../../../shared/content-language'
import {
  resolvePublishedContent,
  DEFAULT_CAREER_LOGO_STYLE, DEFAULT_CAREER_LOGO_SCALE, DEFAULT_CAREER_LOGO_BACKDROP,
  DEFAULT_CAREER_LOGO_BACKDROP_STYLE, normalizeCareerLogoBackdropStyle,
  type CareerSection, type CareerSectionOf, type CareerTheme, type CareerLogoStyle, type CareerLogoBackdropStyle,
} from '../../../../shared/career-site'
import { clampHeroPosition, clampHeroTitleWidth, type JobPageDesign } from '../../../../shared/job-page-design'
import { resolveJobPageSections } from '../../../../shared/job-page-content'
import type { PublicCareerAsset } from '../../../utils/careerPage'

/**
 * GET /api/public/jobs/:slug
 * Returns job details + custom questions for an open job, resolved by slug.
 * Includes organization name for SEO structured data (Google Jobs).
 * No auth required — this is the public-facing endpoint for applicants.
 */
export default defineEventHandler(async (event) => {
  const { slug } = await getValidatedRouterParams(event, publicJobSlugSchema.parse)

  // Open and within its deadline: past "apply by" the page is gone, the same
  // way a closed role is, rather than still taking applications.
  const result = await db.query.job.findFirst({
    where: and(eq(job.slug, slug), openJobCondition()),
    columns: {
      id: true,
      organizationId: true,
      title: true,
      slug: true,
      description: true,
      location: true,
      type: true,
      status: true,
      salaryMin: true,
      salaryMax: true,
      salaryCurrency: true,
      salaryUnit: true,
      salaryNegotiable: true,
      remoteStatus: true,
      experienceLevel: true,
      validThrough: true,
      // Stays reachable by direct link so the creator can walk their own apply
      // flow — the page uses this to mark itself noindex and drop the
      // JobPosting markup, so a practice role never reaches search results.
      isTest: true,
      // An open application is reachable and applicable but is not a vacancy,
      // so the page reads this to drop its JobPosting markup and mark itself
      // noindex — Google rejects the type for anything non-specific, and the
      // penalty for getting that wrong lands on the whole domain.
      kind: true,
      phoneRequirement: true,
      resumeRequirement: true,
      requireCoverLetter: true,
      // Public page layout + premium hero photo — see shared/job-page-design.ts
      pageDesign: true,
      heroAssetId: true,
      heroPosition: true,
      heroTitleWidth: true,
      pageSections: true,
      createdAt: true,
      // Structured location + posting date feed the JobPosting JSON-LD that
      // Google for Jobs reads.
      locationCity: true,
      locationRegion: true,
      locationCountry: true,
      locationPostalCode: true,
      department: true,
      openings: true,
      positionPercentage: true,
      startDate: true,
      // An unlisted role is still served by its link — that is the point of
      // unlisted — but the page reads this to mark itself noindex.
      visibility: true,
      publishedAt: true,
      // Drives the AI-screening notice on the apply form. Art. 13 requires the
      // candidate to be told about automated processing of their data *before*
      // they submit it, so this has to reach the public page.
      autoScoreOnApply: true,
    },
    with: {
      organization: {
        columns: {
          name: true,
          logo: true,
          slug: true,
        },
      },
      questions: {
        orderBy: (q, { asc }) => [asc(q.displayOrder), asc(q.createdAt)],
        columns: {
          id: true,
          type: true,
          label: true,
          description: true,
          required: true,
          options: true,
          displayOrder: true,
          showIf: true,
          fileKinds: true,
        },
      },
    },
  })

  // An internal role has no public page at all — same 404 as a missing job.
  if (!result || !isJobPubliclyReachable(result)) {
    throw createError({ statusCode: 404, statusMessage: 'Job not found' })
  }

  /**
   * Art. 13(2)(f): whether submitting can put this applicant out of the running
   * with no human involved.
   *
   * A knockout rule targeting a stage the organization categorises as a
   * rejection decides the application inline in `apply.post.ts`, before anyone
   * reads it. That is a decision based solely on automated processing, and the
   * applicant is entitled to know it before they submit — separately from the
   * AI scoring notice, which is decision support and does not set a status.
   */
  const enabledRules = await db
    .select({ action: applicationRule.action })
    .from(applicationRule)
    .where(and(
      eq(applicationRule.jobId, result.id),
      eq(applicationRule.organizationId, result.organizationId),
      eq(applicationRule.enabled, true),
    ))

  // Which stage keys count as a rejection is org-specific, so it takes a second
  // query — skipped entirely for the common job with no rules, on an endpoint
  // every applicant and every crawler hits.
  let automatedRejectionEnabled = false
  if (enabledRules.length > 0) {
    const jobStages = await jobPipelineStagesByKey(result.organizationId, result.id)
    automatedRejectionEnabled = enabledRules.some(
      rule => jobStages.get(rule.action)?.category === 'rejected',
    )
  }

  // Org-configured privacy notice shown on the application form.
  const settings = await db.query.orgSettings.findFirst({
    where: eq(orgSettings.organizationId, result.organizationId),
    columns: {
      privacyPolicyUrl: true,
      privacyPolicyText: true,
      privacyContactEmail: true,
      // Art. 13(2)(a): the candidate is entitled to the storage period before
      // they hand anything over, not only once they ask for it.
      retentionEnabled: true,
      retentionMonths: true,
      talentBankEnabled: true,
      livingApplicationsEnabled: true,
      talentBankMonths: true,
      openApplicationResponseDays: true,
      // AI-Free mode turns off AI screening whatever the job says.
      aiFreeMode: true,
      // A grants workspace publishes programmes, not vacancies: the page words
      // itself for a grant and drops the JobPosting markup.
      workspaceMode: true,
      maxUploadSizeMb: true,
    },
  })

  // Resolve the org's branded career page (if any) so the job page can link back
  // to the full list of open roles. Only surfaces when the org's plan includes
  // the careerPage feature and the page isn't disabled.
  //
  // The premium layout goes further: it is rendered *as part of* the career
  // site — same theme, logo, banner and "about" story — so it also carries the
  // published theme and the pieces of content it re-uses. Nothing else from the
  // builder (sections, drafts) leaves the server here.
  let careerPageSlug: string | null = null
  let organizationLogo = result.organization?.logo ?? null
  let organizationLogoStyle: CareerLogoStyle = DEFAULT_CAREER_LOGO_STYLE
  let organizationLogoScale = DEFAULT_CAREER_LOGO_SCALE
  let organizationLogoBackdrop = DEFAULT_CAREER_LOGO_BACKDROP
  let organizationLogoBackdropStyle: CareerLogoBackdropStyle = DEFAULT_CAREER_LOGO_BACKDROP_STYLE
  let pageDesign: JobPageDesign = result.pageDesign ?? 'classic'
  // The theme the career site draws the logo lockup with. The classic layout
  // isn't themed, but it shows the same lockup, so it still needs the accent
  // and corner radius the plate behind the logo is drawn with.
  let brandTheme: CareerTheme | null = null
  let heroImage: { url: string; position: number } | null = null
  /** The premium page's ordered content below the hero — see shared/job-page-content.ts. */
  let pageSections: CareerSection[] | null = null
  let pageAssets: Record<string, PublicCareerAsset> = {}
  /**
   * BCP 47 tag for `<html lang>`. A job ad is recruiter-authored in one
   * language whichever locale prefix the visitor arrived under, so the page
   * must declare the language of the prose, not of the chrome (WCAG 3.1.1).
   * NULL when the org never chose one — the page then inherits the request
   * locale, as it did before this existed, rather than asserting a guess.
   */
  let contentLanguage: string | null = null
  let site: {
    name: string
    logo: string | null
    logoStyle: CareerLogoStyle
    logoScale: number
    logoBackdrop: boolean
    logoBackdropStyle: CareerLogoBackdropStyle
    banner: { url: string; position: number } | null
    theme: CareerTheme | null
    about: { title: string; body: string; image: { url: string; alt: string } | null } | null
  } | null = null

  const tier = await resolveOrgPlanId(result.organizationId)
  if (tierHasFeature(tier, 'careerPage')) {
    const cp = await db.query.careerPage.findFirst({
      where: eq(careerPage.organizationId, result.organizationId),
      columns: {
        slug: true,
        enabled: true,
        logoStorageKey: true,
        logoStyle: true,
        logoScale: true,
        logoBackdrop: true,
        logoBackdropStyle: true,
        bannerStorageKey: true,
        bannerPosition: true,
        theme: true,
        sections: true,
        headline: true,
        description: true,
        accentColor: true,
        contentLanguage: true,
        updatedAt: true,
      },
    })
    // Asset URLs resolve through the career slug (custom, else org). They
    // work whether or not the page itself is switched on — a premium job page
    // still needs its photo when the org has turned its careers page off.
    const assetSlug = cp?.slug ?? result.organization?.slug ?? null
    const version = cp ? new Date(cp.updatedAt).getTime() : 0
    const assetUrl = (kind: 'logo' | 'banner') =>
      `/api/public/career-page/${assetSlug}/asset?kind=${kind}&v=${version}`

    // How the logo is drawn is brand identity, not page content: it applies to
    // the job and apply pages even while the careers page itself is switched off.
    if (cp) {
      organizationLogoStyle = cp.logoStyle
      organizationLogoScale = cp.logoScale
      organizationLogoBackdrop = cp.logoBackdrop
      organizationLogoBackdropStyle = normalizeCareerLogoBackdropStyle(cp.logoBackdropStyle)
      // Like the logo settings above, the content language describes the org's
      // candidate-facing writing, so it applies even with the careers page
      // itself switched off — the job ad is still in that language.
      if (cp.contentLanguage) contentLanguage = contentLanguageTag(cp.contentLanguage)
    }
    // No row means the org has never published its career page, so there is
    // nothing to link a candidate back to.
    if (cp?.enabled) {
      careerPageSlug = assetSlug
      if (cp?.logoStorageKey && assetSlug) organizationLogo = assetUrl('logo')
    }

    const content = resolvePublishedContent(
      { theme: cp?.theme ?? null, sections: cp?.sections ?? null },
      {
        headline: cp?.headline ?? null,
        description: cp?.description ?? null,
        accentColor: cp?.accentColor ?? null,
        orgName: result.organization?.name ?? '',
      },
    )
    if (cp) brandTheme = content.theme

    if (pageDesign === 'premium' && assetSlug) {
      const about = content.sections.find(
        (s): s is CareerSectionOf<'about'> => s.type === 'about' && s.visible,
      )

      // The job's own page content. Hidden sections never leave the server;
      // the anchors (description, form) are always present, so a page that has
      // never been through the builder still renders the original sequence.
      const resolved = resolveJobPageSections(result.pageSections, result.organization?.name ?? '')
      pageSections = resolved.filter((s) => s.visible)

      const aboutAssets = about ? await resolveCareerSectionAssets(result.organizationId, assetSlug, [about]) : {}
      const aboutImage = about?.data.imageAssetId ? aboutAssets[about.data.imageAssetId] : undefined
      pageAssets = await resolveCareerSectionAssets(result.organizationId, assetSlug, pageSections)

      if (result.heroAssetId) {
        heroImage = { url: careerLibraryAssetUrl(assetSlug, result.heroAssetId), position: clampHeroPosition(result.heroPosition) }
      }
      site = {
        name: result.organization?.name ?? '',
        logo: cp?.logoStorageKey ? assetUrl('logo') : (result.organization?.logo ?? null),
        logoStyle: organizationLogoStyle,
        logoScale: organizationLogoScale,
        logoBackdrop: organizationLogoBackdrop,
        logoBackdropStyle: organizationLogoBackdropStyle,
        banner: cp?.bannerStorageKey ? { url: assetUrl('banner'), position: cp.bannerPosition ?? 50 } : null,
        theme: content.theme,
        about: about && about.data.body.trim()
          ? {
              title: about.data.title,
              body: about.data.body,
              image: aboutImage ? { url: aboutImage.url, alt: aboutImage.alt } : null,
            }
          : null,
      }
    }
  }
  // Without the career-page feature there is no theme to render the premium
  // layout in, so the page falls back to the classic one rather than a
  // half-styled hybrid.
  if (pageDesign === 'premium' && !site) pageDesign = 'classic'

  // Flatten organization name into the response for SEO consumers
  const {
    organization: org,
    organizationId: _orgId,
    autoScoreOnApply,
    pageDesign: _pageDesign,
    heroAssetId: _heroAssetId,
    heroPosition: _heroPosition,
    pageSections: _pageSections,
    heroTitleWidth,
    ...jobData
  } = result
  return {
    ...jobData,
    /** Which public layout to render — see shared/job-page-design.ts */
    pageDesign,
    /** Premium hero photo (the job's own). Null → the page uses `site.banner`, then a gradient. */
    heroImage,
    /** Widest the premium hero title runs, in rem. */
    heroTitleWidth: clampHeroTitleWidth(heroTitleWidth),
    /** Ordered, visible content below the premium hero. Null on the classic layout. */
    pageSections,
    /** Media-library images those sections reference, by asset id. */
    pageAssets,
    /** Career-site identity + theme the premium layout renders inside. Null on the classic layout. */
    site,
    /**
     * Whether this page carries the "Powered by Reqcore" badge.
     *
     * Every Free and Start job page does: it is the acquisition surface the free
     * tier is paid for with, and it lands in front of every applicant the org
     * attracts. Removing it is the `whiteLabel` entitlement, which sits at the
     * same tier as the custom domain — a company that cares about its employer
     * brand has a team.
     */
    poweredBy: showsPoweredByBadge(tier),
    /**
     * True on a self-hosted instance (billing deliberately unconfigured). The
     * applicant notice must not then name Reqcore as the data processor: the
     * org runs the software itself and Reqcore never sees the application.
     */
    selfHosted: isBillingDisabled(),
    /** True when submitting sends this application to an LLM for scoring. */
    aiScreeningEnabled: autoScoreOnApply && !settings?.aiFreeMode,
    /** True when an enabled rule can reject this application on submit, with no
     *  human involved — see the Art. 22 note above. */
    automatedRejectionEnabled,
    /** Recruiting or grants — the public page's wording and markup follow it. */
    workspaceMode: settings?.workspaceMode ?? 'recruiting',
    organizationName: org?.name ?? null,
    organizationLogo,
    /** How to show the logo next to the name — see CAREER_LOGO_STYLES. */
    organizationLogoStyle,
    organizationLogoScale,
    organizationLogoBackdrop,
    /** Which plate sits behind the logo — a preset keyword or a hex colour. */
    organizationLogoBackdropStyle,
    /** Accent and corner radius the plate is drawn with, so the lockup on the
     *  classic job and apply pages matches the career site. Null without a
     *  career page, where the lockup falls back to the career defaults. */
    organizationBrandTheme: brandTheme,
    careerPageSlug,
    /** BCP 47 language of the recruiter-authored content — see contentLanguage above. */
    contentLanguage,
    privacyPolicyUrl: settings?.privacyPolicyUrl ?? null,
    privacyPolicyText: settings?.privacyPolicyText ?? null,
    privacyContactEmail: settings?.privacyContactEmail ?? null,
    /** Months applications are kept, or null when the org runs no automated
     *  retention — in which case the notice says "no fixed period" rather than
     *  quoting the unused default as if it were a promise. */
    retentionMonths: settings?.retentionEnabled ? (settings.retentionMonths ?? null) : null,
    /** Months an applicant who ticks the opt-in stays on file, or null when the
     *  org runs no talent bank — in which case the form shows no such box. */
    talentBankMonths: settings?.talentBankEnabled ? settings.talentBankMonths : null,
    /** Whether applicants get a link to update their application (confirmation page). */
    livingApplications: settings?.livingApplicationsEnabled ?? true,
    /** Largest file, in MB, an applicant may attach (CV and file questions). */
    maxUploadMb: effectiveUploadLimitMb(
      tier,
      settings?.maxUploadSizeMb,
      isBillingDisabled(),
    ),
    /**
     * True on the org's open application. The form uses it to make the
     * keep-me-on-file box required rather than optional: a speculative
     * application has no pre-contractual basis behind it, so consent is the
     * only basis for holding the CV at all, and there is nothing to hold
     * without it. Also tells the page to stay out of the search index.
     */
    isOpenApplication: result.kind === 'open_application',
    /** Days the org promises an open applicant they will hear back within. */
    openApplicationResponseDays: result.kind === 'open_application'
      ? (settings?.openApplicationResponseDays ?? OPEN_APPLICATION_DEFAULT_RESPONSE_DAYS)
      : null,
  }
})
