import type { H3Event } from 'h3'
import { z } from 'zod'
import { finnAdUrl, parseFinnAdId, FINN_URL_EXAMPLE } from '../../../shared/finn-import'
import { FinnImportError, importFinnJobAd, type FinnImportFailure } from '../../utils/finnImport'
import { importFinnCompanyLogo, type FinnLogoImportOutcome } from '../../utils/finnLogoImport'
import { createRateLimiter } from '../../utils/rateLimit'

const bodySchema = z.object({
  /** Whatever the recruiter pasted. Parsed, not trusted — see `parseFinnAdId`. */
  url: z.string().trim().min(1, 'Paste a FINN link').max(2000),
})

/**
 * Tighter than the AI endpoints, because every call here is a request to
 * someone else's server. Ten a minute is more ads than anyone opens by hand and
 * far less than anything FINN would call crawling.
 */
const limiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 10,
  message: 'Too many imports. Wait a moment before pasting another FINN link.',
})

const FAILURE_RESPONSE: Record<FinnImportFailure, { statusCode: number, statusMessage: string }> = {
  not_found: {
    statusCode: 404,
    statusMessage: 'That ad is not on FINN any more. Check the link, or fill the role in by hand.',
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
 * The ad's logo, into the org's career page, when there is room for it.
 *
 * Separated from the response so that no outcome of it — a CDN that is down, a
 * plan without a career page, a recruiter without `organization: ['update']` —
 * can cost the recruiter the import they actually asked for. See
 * `importFinnCompanyLogo` for why the logo is worth taking at all.
 */
async function importAdLogo(
  event: H3Event,
  actor: { userId: string, orgId: string },
  logoUrl: string | null,
): Promise<FinnLogoImportOutcome> {
  if (!logoUrl) return 'no_logo_in_ad'
  const { userId, orgId } = actor

  try {
    if (!await sessionHasPermission(event, { organization: ['update'] })) return 'not_allowed'

    const outcome = await importFinnCompanyLogo(orgId, logoUrl)
    if (outcome === 'imported') {
      await recordActivity({
        organizationId: orgId,
        actorId: userId,
        action: 'updated',
        resourceType: 'organization',
        resourceId: orgId,
        metadata: { settingsArea: 'career_page', asset: 'logo', source: 'finn_import' },
      })
    }
    return outcome
  }
  catch (error) {
    logWarn('job.import.finn.logo_failed', {
      organization_id: orgId,
      error_message: error instanceof Error ? error.message : String(error),
    })
    return 'failed'
  }
}

/**
 * POST /api/jobs/import-finn
 *
 * Read a published FINN job ad and hand back the job fields it fills, so the
 * create-job wizard can open already filled in. No job is written: the
 * recruiter reviews and edits what comes back, and the ordinary create endpoint
 * is still what makes the job.
 *
 * The one thing this does write is the career-page logo, and only into an empty
 * slot — see `importAdLogo`.
 *
 * Behind `job: ['create']` — this is a step in creating a job, and it spends an
 * outbound request on the org's behalf, so it is not for people who cannot open
 * roles.
 */
export default defineEventHandler(async (event) => {
  await limiter(event)
  const session = await requirePermission(event, { job: ['create'] })
  const body = await readValidatedBody(event, bodySchema.parse)

  const adId = parseFinnAdId(body.url)
  if (!adId) {
    throw createError({
      statusCode: 422,
      statusMessage: `That does not look like a FINN job ad. Paste a link like ${FINN_URL_EXAMPLE}.`,
    })
  }

  let draft: Awaited<ReturnType<typeof importFinnJobAd>>
  try {
    draft = await importFinnJobAd(adId)
  }
  catch (error) {
    if (error instanceof FinnImportError) {
      logApiRequest(event, session, 'job.import.finn.failed', { ad_id: adId, reason: error.reason })
      throw createError(FAILURE_RESPONSE[error.reason])
    }
    throw error
  }

  const logoOutcome = await importAdLogo(
    event,
    { userId: session.user.id, orgId: session.session.activeOrganizationId },
    draft.companyLogoUrl,
  )

  trackEvent(event, session, 'job imported from finn', {
    ad_id: adId,
    job_type: draft.type,
    has_salary: !!(draft.salaryMin || draft.salaryMax),
    has_location: !!draft.locationCountry,
    description_chars: draft.description.length,
    logo_outcome: logoOutcome,
  })

  logApiRequest(event, session, 'job.import.finn', {
    ad_id: adId,
    job_type: draft.type,
    description_chars: draft.description.length,
    logo_outcome: logoOutcome,
  })

  return {
    source: 'finn' as const,
    adId,
    adUrl: finnAdUrl(adId),
    draft,
    /** Whether the ad's logo became the org's career-page logo just now. */
    logoImported: logoOutcome === 'imported',
  }
})
