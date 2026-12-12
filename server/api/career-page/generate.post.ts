import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { FINN_URL_EXAMPLE, finnAdUrl, parseFinnAdId } from '../../../shared/finn-import'
import { FinnImportError, importFinnJobAd, type FinnImportFailure } from '../../utils/finnImport'
import { importFinnCompanyLogo } from '../../utils/finnLogoImport'
import { buildCareerPage, generateCareerPageContent } from '../../utils/ai/careerPageContent'
import { hasMeaningfulJobDescription } from '../../utils/ai/screeningQuestions'
import { resolveAnalysisProvider } from '../../utils/ai/resolveProvider'
import { assertPlatformBudgetForRequest } from '../../utils/ai/budget'
import { recordAiGeneration } from '../../utils/ai/usage'
import { careerSiteContentSchema } from '../../utils/schemas/careerPage'
import { createRateLimiter } from '../../utils/rateLimit'
import { organization } from '../../database/schema'
import type { CareerSiteContent } from '../../../shared/career-site'

const bodySchema = z.object({
  /** Whatever the recruiter pasted. Parsed, not trusted — see `parseFinnAdId`. */
  url: z.string().trim().min(1, 'Paste a FINN link').max(2000),
})

/**
 * One outbound fetch to FINN plus one model call per request, so this is capped
 * tighter than either alone: five is more first drafts than anyone needs, and
 * the recruiter edits the result rather than re-rolling it.
 */
const limiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 5,
  message: 'Too many career-page drafts. Wait a moment before importing another ad.',
})

const FAILURE_RESPONSE: Record<FinnImportFailure, { statusCode: number, statusMessage: string }> = {
  not_found: {
    statusCode: 404,
    statusMessage: 'That ad is not on FINN any more. Check the link, or pick a template instead.',
  },
  not_a_job_ad: {
    statusCode: 422,
    statusMessage: 'That FINN page is not a job ad we can read. Make sure the link points at the ad itself.',
  },
  unavailable: {
    statusCode: 502,
    statusMessage: 'Could not reach FINN just now. Try again in a moment.',
  },
}

/**
 * POST /api/career-page/generate
 *
 * Draft a career page from a FINN ad the org already published.
 *
 * The two halves are both reused: the FINN importer that fills the create-job
 * wizard reads the ad (and its logo), and the AI layer turns the ad's
 * description into employer-branding copy — see `utils/ai/careerPageContent`
 * for why the model writes copy rather than sections.
 *
 * Nothing is saved. The builder receives the content, puts it in the working
 * copy, and its ordinary autosave writes the draft — so an import is undone by
 * discarding the draft, exactly like applying a template, and the live page is
 * untouched until the recruiter publishes.
 */
export default defineEventHandler(async (event) => {
  await limiter(event)
  const session = await requirePermission(event, { organization: ['update'] })
  const orgId = session.session.activeOrganizationId
  await assertPlanFeature(orgId, 'careerPage')

  const org = await db.query.organization.findFirst({
    where: eq(organization.id, orgId),
    columns: { name: true },
  })
  const orgName = org?.name ?? ''

  const body = await readValidatedBody(event, bodySchema.parse)
  const adId = parseFinnAdId(body.url)
  if (!adId) {
    throw createError({
      statusCode: 422,
      statusMessage: `That does not look like a FINN job ad. Paste a link like ${FINN_URL_EXAMPLE}.`,
    })
  }

  let ad: Awaited<ReturnType<typeof importFinnJobAd>>
  try {
    ad = await importFinnJobAd(adId)
  }
  catch (error) {
    if (error instanceof FinnImportError) {
      logApiRequest(event, session, 'career_page.generate.finn_failed', { ad_id: adId, reason: error.reason })
      throw createError(FAILURE_RESPONSE[error.reason])
    }
    throw error
  }

  // An ad with no real prose — a placeholder, a link to "søk her" — has nothing
  // for the model to ground a page in, and a page written from it would be
  // invention start to finish. Say so before spending the call.
  if (!hasMeaningfulJobDescription(ad.description)) {
    throw createError({
      statusCode: 422,
      statusMessage: 'That ad has too little text to write a career page from. Pick a template and write it yourself.',
    })
  }

  const resolved = await resolveAnalysisProvider(orgId, { feature: 'careerPageGeneration' })
  await assertPlatformBudgetForRequest(orgId, resolved.billingMode)

  const startedAt = Date.now()
  let result: Awaited<ReturnType<typeof generateCareerPageContent>>

  try {
    result = await generateCareerPageContent(resolved.providerConfig, {
      organizationName: orgName,
      adCompanyName: ad.companyName,
      jobTitle: ad.title,
      jobDescription: ad.description,
      location: [ad.locationCity, ad.locationRegion, ad.locationCountry].filter(Boolean).join(', ') || null,
    })
  }
  catch {
    await recordAiGeneration({
      orgId,
      userId: session.user.id,
      feature: 'career_page_generation',
      provider: resolved.provider,
      model: resolved.model,
      billingMode: resolved.billingMode,
      usage: null,
      latencyMs: Date.now() - startedAt,
      status: 'failed',
    })
    throw createError({
      statusCode: 502,
      statusMessage: 'Could not draft the page right now. Please try again.',
    })
  }

  await recordAiGeneration({
    orgId,
    userId: session.user.id,
    feature: 'career_page_generation',
    provider: resolved.provider,
    model: resolved.model,
    billingMode: resolved.billingMode,
    usage: result.usage,
    latencyMs: Date.now() - startedAt,
    status: 'completed',
  })

  // Validated here rather than only at autosave: the builder would otherwise
  // hold content its own draft endpoint rejects, and the recruiter would find
  // out through a failed autosave several edits later.
  const built = careerSiteContentSchema.safeParse(buildCareerPage(result.page, { orgName }))
  if (!built.success) {
    logWarn('career_page.generate.invalid_content', {
      organization_id: orgId,
      ad_id: adId,
      error_message: built.error.issues.map((issue) => issue.message).join('; '),
    })
    throw createError({
      statusCode: 502,
      statusMessage: 'The drafted page came back in a shape we could not use. Please try again.',
    })
  }

  // Same free logo the job import takes, for the same reason, and just as
  // non-fatal: a career page with the company's mark on it is the point of the
  // page, and this is the moment we know which company it is.
  const logoOutcome = await importFinnCompanyLogo(orgId, ad.companyLogoUrl).catch(() => 'failed' as const)

  const content = built.data as CareerSiteContent

  trackEvent(event, session, 'career page generated from finn', {
    ad_id: adId,
    section_count: content.sections.length,
    description_chars: ad.description.length,
    logo_outcome: logoOutcome,
  })

  logApiRequest(event, session, 'career_page.generate', {
    ad_id: adId,
    section_count: content.sections.length,
    logo_outcome: logoOutcome,
  })

  return {
    source: 'finn' as const,
    adId,
    adUrl: finnAdUrl(adId),
    companyName: ad.companyName,
    content,
    /** Whether the ad's logo became the org's career-page logo just now. */
    logoImported: logoOutcome === 'imported',
  }
})
