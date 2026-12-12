import { fileTypeFromBuffer } from 'file-type'
import { tierHasFeature } from '../../shared/billing'
import { resolveOrgPlanId } from './billing/plan'
import { fetchFinnImage } from './finnImport'
import { existingCareerBrandAssets, storeCareerAsset } from './careerAssetStorage'
import {
  CAREER_ASSET_MAX_BYTES,
  CAREER_ASSET_MIME_TYPES,
  type CareerAssetMime,
} from './schemas/careerPage'

/**
 * Fill an empty career-page logo slot from the FINN ad the recruiter just
 * imported.
 *
 * A workspace with no logo shows candidates its name in plain text on every job
 * page and application form, and uploading one is a step most new workspaces
 * never take — while the ad they are importing from is already carrying the
 * exact image, because FINN made them upload it to publish. So the logo comes
 * along with the description and the location, for free, at the one moment the
 * recruiter has told us which company this is.
 *
 * Two rules keep that from being presumptuous:
 *
 * - **Only into an empty slot.** An org that has a logo has chosen one, and an
 *   ad posted through a recruitment agency carries the agency's mark, not the
 *   employer's. Never overwrite.
 * - **Never fatal.** Every failure here returns an outcome; the job import that
 *   called it is unaffected. A logo is a bonus, not part of the job.
 */
export type FinnLogoImportOutcome =
  /** The ad's logo is now the org's career-page logo. */
  | 'imported'
  /** The ad had no logo we could identify. */
  | 'no_logo_in_ad'
  /** The org already shows a logo; left alone. */
  | 'logo_already_set'
  /** The caller may create jobs but not edit the org's branding. */
  | 'not_allowed'
  /** The org's plan has no career page to put a logo on. */
  | 'plan_excluded'
  /** FINN's CDN, the image itself, or storage let us down. */
  | 'failed'

export async function importFinnCompanyLogo(
  orgId: string,
  logoUrl: string | null,
): Promise<FinnLogoImportOutcome> {
  if (!logoUrl) return 'no_logo_in_ad'

  const tier = await resolveOrgPlanId(orgId)
  if (!tierHasFeature(tier, 'careerPage')) return 'plan_excluded'

  const existing = await existingCareerBrandAssets(orgId)
  if (existing.logoStorageKey || existing.orgLogo) return 'logo_already_set'

  const image = await fetchFinnImage(logoUrl, CAREER_ASSET_MAX_BYTES.logo)
  if (!image?.length) return 'failed'

  // MIME from magic bytes, exactly as an upload is checked — the bytes came
  // off a CDN, and its Content-Type is no more trustworthy than a browser's.
  const detected = await fileTypeFromBuffer(image)
  if (!detected || !CAREER_ASSET_MIME_TYPES.includes(detected.mime as CareerAssetMime)) {
    return 'failed'
  }

  try {
    await storeCareerAsset(orgId, 'logo', image, detected.mime as CareerAssetMime)
  }
  catch (error) {
    logWarn('career_page.finn_logo_import_failed', {
      organization_id: orgId,
      error_message: error instanceof Error ? error.message : String(error),
    })
    return 'failed'
  }

  return 'imported'
}
