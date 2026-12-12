import { eq } from 'drizzle-orm'
import { orgSettings } from '../../database/schema'
import { updateOrgSettingsSchema } from '../../utils/schemas/orgSettings'
import { TALENT_BANK_MONTHS_DEFAULT } from '../../../shared/talent-bank'
import { DEFAULT_UPLOAD_LIMIT_MB } from '../../../shared/upload-limits'
import { isRevealStageCandidate } from '../../../shared/anonymous-screening'
import { listPipelineStages } from '../../utils/pipelineStages'

/** Empty strings from form inputs become NULL for nullable text fields. */
function emptyToNull(v: string | null | undefined): string | null | undefined {
  if (v === undefined) return undefined
  if (v === null || v === '') return null
  return v
}

export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { organization: ['update'] })
  const orgId = session.session.activeOrganizationId

  const body = await readValidatedBody(event, updateOrgSettingsSchema.parse)

  // Restricting recruiters to assigned jobs is the enterprise half of the
  // access model; `everyone` is what every org starts on and stays free.
  if (body.jobVisibility === 'assigned') {
    await assertPlanFeature(orgId, 'departments')
  }

  // Blind first-pass screening is a Team feature: masking identities before the
  // shortlist is what an org with a hiring team and a fairness report to write
  // needs, not something a single recruiter asks for.
  //
  // Gated on *switching it on* only. An org that already has it on and later
  // moves down keeps its candidates masked until it says otherwise — the same
  // rule as the role cap, and here it also matters that the alternative is
  // un-masking names in a process the org told its applicants was anonymous.
  if (body.anonymousScreeningEnabled === true) {
    await assertPlanFeature(orgId, 'anonymousScreening')
  }

  // The reveal stage has to be a stage on the shared pipeline that an
  // application actually moves into on the way to a decision. Checked here so
  // a typo can never silently switch masking back to the inbox-only rule.
  if (body.anonymousRevealStageKey) {
    const stages = await listPipelineStages(orgId)
    const stage = stages.find(s => s.key === body.anonymousRevealStageKey)
    if (!stage || !isRevealStageCandidate(stage)) {
      throw createError({ statusCode: 422, statusMessage: 'Choose a stage from your pipeline where names should be revealed' })
    }
  }

  // Retention controls are deliberately NOT plan-gated. Art. 5(1)(e) storage
  // limitation is a legal obligation of the customer as controller, not a
  // premium feature — gating it would leave orgs on cheaper plans unable to
  // honour a retention policy they are required to have. See DATA-RETENTION.md.

  const existing = await db.query.orgSettings.findFirst({
    where: eq(orgSettings.organizationId, orgId),
    columns: { retentionActivatedAt: true },
  })

  // Stamp the activation time the first time retention is turned on — this
  // anchors the review window so existing data isn't deleted immediately.
  const retentionActivatedAt = body.retentionEnabled === true
    ? (existing?.retentionActivatedAt ?? new Date())
    : existing?.retentionActivatedAt ?? null

  const privacyPolicyUrl = emptyToNull(body.privacyPolicyUrl)
  const privacyContactEmail = emptyToNull(body.privacyContactEmail)
  const privacyPolicyText = emptyToNull(body.privacyPolicyText)
  const awardAgreementTemplate = emptyToNull(body.awardAgreementTemplate)

  if (body.awardsEnabled === true) {
    await assertPlanFeature(orgId, 'awards')
  }

  // Raising the applicant file-size cap is a paid setting. Resetting it to the
  // default (null, or exactly the default) stays open to every plan, so a
  // downgraded org can always clear what it set before.
  if (body.maxUploadSizeMb != null && body.maxUploadSizeMb !== DEFAULT_UPLOAD_LIMIT_MB) {
    await assertPlanFeature(orgId, 'customUploadLimit')
  }

  const [result] = await db
    .insert(orgSettings)
    .values({
      organizationId: orgId,
      nameDisplayFormat: body.nameDisplayFormat ?? 'first_last',
      dateFormat: body.dateFormat ?? 'mdy',
      retentionEnabled: body.retentionEnabled ?? false,
      retentionMonths: body.retentionMonths ?? 24,
      quarantineDays: body.quarantineDays ?? 30,
      retentionActivatedAt,
      privacyPolicyUrl: privacyPolicyUrl ?? null,
      privacyPolicyText: privacyPolicyText ?? null,
      privacyContactEmail: privacyContactEmail ?? null,
      talentBankEnabled: body.talentBankEnabled ?? false,
      talentBankMonths: body.talentBankMonths ?? TALENT_BANK_MONTHS_DEFAULT,
      anonymousScreeningEnabled: body.anonymousScreeningEnabled ?? false,
      anonymousRevealStageKey: body.anonymousRevealStageKey ?? null,
      jobVisibility: body.jobVisibility ?? 'everyone',
      aiFreeMode: body.aiFreeMode ?? false,
      livingApplicationsEnabled: body.livingApplicationsEnabled ?? true,
      maxUploadSizeMb: body.maxUploadSizeMb ?? null,
      awardsEnabled: body.awardsEnabled ?? false,
      workspaceMode: body.workspaceMode ?? 'recruiting',
      awardAgreementTemplate: awardAgreementTemplate ?? null,
      awardDefaultCurrency: body.awardDefaultCurrency ?? 'NOK',
    })
    .onConflictDoUpdate({
      target: orgSettings.organizationId,
      set: {
        ...(body.nameDisplayFormat !== undefined && { nameDisplayFormat: body.nameDisplayFormat }),
        ...(body.dateFormat !== undefined && { dateFormat: body.dateFormat }),
        ...(body.retentionEnabled !== undefined && { retentionEnabled: body.retentionEnabled }),
        ...(body.retentionMonths !== undefined && { retentionMonths: body.retentionMonths }),
        ...(body.quarantineDays !== undefined && { quarantineDays: body.quarantineDays }),
        retentionActivatedAt,
        ...(privacyPolicyUrl !== undefined && { privacyPolicyUrl }),
        ...(privacyPolicyText !== undefined && { privacyPolicyText }),
        ...(privacyContactEmail !== undefined && { privacyContactEmail }),
        ...(body.talentBankEnabled !== undefined && { talentBankEnabled: body.talentBankEnabled }),
        ...(body.talentBankMonths !== undefined && { talentBankMonths: body.talentBankMonths }),
        ...(body.anonymousScreeningEnabled !== undefined && { anonymousScreeningEnabled: body.anonymousScreeningEnabled }),
        ...(body.anonymousRevealStageKey !== undefined && { anonymousRevealStageKey: body.anonymousRevealStageKey || null }),
        ...(body.jobVisibility !== undefined && { jobVisibility: body.jobVisibility }),
        ...(body.aiFreeMode !== undefined && { aiFreeMode: body.aiFreeMode }),
        ...(body.livingApplicationsEnabled !== undefined && { livingApplicationsEnabled: body.livingApplicationsEnabled }),
        ...(body.maxUploadSizeMb !== undefined && { maxUploadSizeMb: body.maxUploadSizeMb }),
        ...(body.awardsEnabled !== undefined && { awardsEnabled: body.awardsEnabled }),
        ...(body.workspaceMode !== undefined && { workspaceMode: body.workspaceMode }),
        ...(awardAgreementTemplate !== undefined && { awardAgreementTemplate }),
        ...(body.awardDefaultCurrency !== undefined && { awardDefaultCurrency: body.awardDefaultCurrency }),
        updatedAt: new Date(),
      },
    })
    .returning({
      nameDisplayFormat: orgSettings.nameDisplayFormat,
      dateFormat: orgSettings.dateFormat,
      retentionEnabled: orgSettings.retentionEnabled,
      retentionMonths: orgSettings.retentionMonths,
      quarantineDays: orgSettings.quarantineDays,
      retentionActivatedAt: orgSettings.retentionActivatedAt,
      privacyPolicyUrl: orgSettings.privacyPolicyUrl,
      privacyPolicyText: orgSettings.privacyPolicyText,
      privacyContactEmail: orgSettings.privacyContactEmail,
      talentBankEnabled: orgSettings.talentBankEnabled,
      talentBankMonths: orgSettings.talentBankMonths,
      anonymousScreeningEnabled: orgSettings.anonymousScreeningEnabled,
      anonymousRevealStageKey: orgSettings.anonymousRevealStageKey,
      aiFreeMode: orgSettings.aiFreeMode,
      livingApplicationsEnabled: orgSettings.livingApplicationsEnabled,
      maxUploadSizeMb: orgSettings.maxUploadSizeMb,
      awardsEnabled: orgSettings.awardsEnabled,
      workspaceMode: orgSettings.workspaceMode,
    })

  if (!result) {
    throw createError({ statusCode: 500, statusMessage: 'Failed to save settings' })
  }

  logApiRequest(event, session, 'org_settings.updated', {})
  if (
    body.retentionEnabled !== undefined
    || body.retentionMonths !== undefined
    || body.quarantineDays !== undefined
  ) {
    await recordActivity({
      organizationId: orgId,
      actorId: session.user.id,
      action: 'updated',
      resourceType: 'organization',
      resourceId: orgId,
      metadata: {
        settingsArea: 'retention',
        retentionEnabled: result.retentionEnabled,
        retentionMonths: result.retentionMonths,
        quarantineDays: result.quarantineDays,
      },
    })
  }

  if (body.talentBankEnabled !== undefined || body.talentBankMonths !== undefined) {
    await recordActivity({
      organizationId: orgId,
      actorId: session.user.id,
      action: 'updated',
      resourceType: 'organization',
      resourceId: orgId,
      metadata: {
        settingsArea: 'talentBank',
        talentBankEnabled: result.talentBankEnabled,
        talentBankMonths: result.talentBankMonths,
      },
    })
  }

  // Who screened blind and from when is the whole evidential value of the
  // feature, so the switch is logged rather than only stored.
  if (body.anonymousScreeningEnabled !== undefined || body.anonymousRevealStageKey !== undefined) {
    await recordActivity({
      organizationId: orgId,
      actorId: session.user.id,
      action: 'updated',
      resourceType: 'organization',
      resourceId: orgId,
      metadata: {
        settingsArea: 'anonymousScreening',
        anonymousScreeningEnabled: result.anonymousScreeningEnabled,
        anonymousRevealStageKey: result.anonymousRevealStageKey,
      },
    })
  }

  if (body.awardsEnabled !== undefined || body.workspaceMode !== undefined) {
    await recordActivity({
      organizationId: orgId,
      actorId: session.user.id,
      action: 'updated',
      resourceType: 'organization',
      resourceId: orgId,
      metadata: {
        settingsArea: 'awards',
        awardsEnabled: result.awardsEnabled,
        workspaceMode: result.workspaceMode,
      },
    })
  }

  // AI-Free mode is a promise the org makes to its candidates (and often its
  // works council), so when it was switched on or off is kept on record.
  if (body.aiFreeMode !== undefined) {
    await recordActivity({
      organizationId: orgId,
      actorId: session.user.id,
      action: 'updated',
      resourceType: 'organization',
      resourceId: orgId,
      metadata: {
        settingsArea: 'aiFreeMode',
        aiFreeMode: result.aiFreeMode,
      },
    })
  }

  return result
})
