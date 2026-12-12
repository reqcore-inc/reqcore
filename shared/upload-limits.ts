/**
 * How large a file an applicant may attach to an application form — the CV
 * and every file-upload question, including files kept with a saved draft.
 *
 * Free stays at 10 MB and cannot change it. On a paid plan the workspace sets
 * its own cap in Settings → Application form, up to 100 MB (portfolios,
 * design work, scanned certificates and grant attachments are the reason).
 *
 * The stored setting is only honoured while the org is entitled to
 * `customUploadLimit`. An org that downgrades keeps its stored number, but
 * applicants are held to the Free cap again until it upgrades. Nothing already
 * uploaded is touched — the cap only applies to new uploads.
 */
import { tierHasFeature, type BillingTier } from './billing'

/** What every org gets, and all a Free org can have. */
export const DEFAULT_UPLOAD_LIMIT_MB = 10
/** The smallest cap a paid org may set. */
export const MIN_UPLOAD_LIMIT_MB = 1
/** The largest cap any org may set. */
export const MAX_UPLOAD_LIMIT_MB = 100

export const MB = 1024 * 1024

/**
 * The cap, in MB, that applicants of an org are held to.
 *
 * @param tier          the org's billing tier
 * @param settingMb     `org_settings.max_upload_size_mb`, null when never set
 * @param billingDisabled self-hosted install with no Stripe configured: every
 *                      plan feature is unlocked there, so the setting applies
 */
export function effectiveUploadLimitMb(
  tier: BillingTier,
  settingMb: number | null | undefined,
  billingDisabled = false,
): number {
  if (!billingDisabled && !tierHasFeature(tier, 'customUploadLimit')) return DEFAULT_UPLOAD_LIMIT_MB
  if (settingMb == null || !Number.isFinite(settingMb)) return DEFAULT_UPLOAD_LIMIT_MB
  return Math.min(MAX_UPLOAD_LIMIT_MB, Math.max(MIN_UPLOAD_LIMIT_MB, Math.round(settingMb)))
}
