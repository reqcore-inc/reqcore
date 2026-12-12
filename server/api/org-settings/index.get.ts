import { eq } from 'drizzle-orm'
import { orgSettings } from '../../database/schema'
import { TALENT_BANK_MONTHS_DEFAULT } from '../../../shared/talent-bank'

export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { organization: ['read'] })
  const orgId = session.session.activeOrganizationId

  const settings = await db.query.orgSettings.findFirst({
    where: eq(orgSettings.organizationId, orgId),
    columns: {
      nameDisplayFormat: true,
      dateFormat: true,
      retentionEnabled: true,
      retentionMonths: true,
      quarantineDays: true,
      retentionActivatedAt: true,
      privacyPolicyUrl: true,
      privacyPolicyText: true,
      privacyContactEmail: true,
      talentBankEnabled: true,
      talentBankMonths: true,
      anonymousScreeningEnabled: true,
      anonymousRevealStageKey: true,
      jobVisibility: true,
      aiFreeMode: true,
      livingApplicationsEnabled: true,
      maxUploadSizeMb: true,
      awardsEnabled: true,
      workspaceMode: true,
      awardAgreementTemplate: true,
      awardDefaultCurrency: true,
    },
  })

  // Whether automated erasure can run AT ALL on this instance. `retentionEnabled`
  // on the org is only half the switch — GDPR_CLEANUP_ENABLED is the instance-wide
  // master. Surfacing it stops an org believing a policy is enforced when the
  // sweep is off (C5 in the GDPR gap analysis).
  const automatedDeletionAvailable = env.GDPR_CLEANUP_ENABLED

  // Return defaults if no settings row exists yet
  return {
    automatedDeletionAvailable,
    nameDisplayFormat: settings?.nameDisplayFormat ?? 'first_last',
    dateFormat: settings?.dateFormat ?? 'mdy',
    retentionEnabled: settings?.retentionEnabled ?? false,
    retentionMonths: settings?.retentionMonths ?? 24,
    quarantineDays: settings?.quarantineDays ?? 30,
    retentionActivatedAt: settings?.retentionActivatedAt ?? null,
    privacyPolicyUrl: settings?.privacyPolicyUrl ?? null,
    privacyPolicyText: settings?.privacyPolicyText ?? null,
    privacyContactEmail: settings?.privacyContactEmail ?? null,
    talentBankEnabled: settings?.talentBankEnabled ?? false,
    talentBankMonths: settings?.talentBankMonths ?? TALENT_BANK_MONTHS_DEFAULT,
    anonymousScreeningEnabled: settings?.anonymousScreeningEnabled ?? false,
    /** Null = names show once an application leaves the inbox. */
    anonymousRevealStageKey: settings?.anonymousRevealStageKey ?? null,
    jobVisibility: settings?.jobVisibility ?? 'everyone',
    aiFreeMode: settings?.aiFreeMode ?? false,
    livingApplicationsEnabled: settings?.livingApplicationsEnabled ?? true,
    /** The stored cap (null = default). What applicants get also depends on the plan. */
    maxUploadSizeMb: settings?.maxUploadSizeMb ?? null,
    awardsEnabled: settings?.awardsEnabled ?? false,
    workspaceMode: settings?.workspaceMode ?? 'recruiting',
    awardAgreementTemplate: settings?.awardAgreementTemplate ?? null,
    awardDefaultCurrency: settings?.awardDefaultCurrency ?? 'NOK',
  }
})
