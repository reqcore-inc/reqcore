import { eq } from 'drizzle-orm'
import { orgSettings } from '../database/schema'
import { MB, effectiveUploadLimitMb } from '../../shared/upload-limits'
import { isBillingDisabled, resolveOrgPlanId } from './billing/plan'

/**
 * The applicant file-size cap for an org, in MB and bytes: the CV and every
 * file question on its application forms, drafts included. See
 * shared/upload-limits.ts for how the plan and the setting combine.
 */
export async function resolveApplicantUploadLimit(orgId: string): Promise<{ mb: number, bytes: number }> {
  const [settings, tier] = await Promise.all([
    db.query.orgSettings.findFirst({
      where: eq(orgSettings.organizationId, orgId),
      columns: { maxUploadSizeMb: true },
    }),
    resolveOrgPlanId(orgId),
  ])
  const mb = effectiveUploadLimitMb(tier, settings?.maxUploadSizeMb, isBillingDisabled())
  return { mb, bytes: mb * MB }
}

/** The 413 every applicant upload endpoint answers with, carrying the cap. */
export function applicantFileTooLarge(maxMb: number, data: Record<string, unknown> = {}) {
  return createError({
    statusCode: 413,
    statusMessage: `File too large. Maximum size is ${maxMb} MB`,
    data: { code: 'file_too_large', maxMb, ...data },
  })
}
