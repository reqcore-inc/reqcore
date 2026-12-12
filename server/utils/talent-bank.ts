/**
 * ─────────────────────────────────────────────
 * Talent bank — consent lifecycle and matching
 * ─────────────────────────────────────────────
 *
 * The bank fills itself: an applicant ticks the optional box on the form and
 * is on file until the date they agreed to. Nothing here requires a recruiter
 * to do anything. The three transitions — grant, renew, withdraw — all land on
 * `candidate.talentBankExpiresAt` and leave a `talent_bank_consent` row behind
 * as evidence. The daily sweep sends one reminder before expiry; expiry itself
 * is passive (the column is simply in the past) and the normal retention
 * anchor takes over from there (see server/utils/retention.ts).
 */
import { and, eq, gt, isNull, lte, sql } from 'drizzle-orm'
import {
  application,
  candidate,
  careerPage,
  organization,
  orgSettings,
  talentBankConsent,
} from '../database/schema'
import { appBaseUrl } from './appUrl'
import { sendTalentBankConfirmationEmail, sendTalentBankRenewalReminderEmail } from './email'
import { orgContentLanguage } from './emails/org-language'
import { generateTalentBankToken, verifyTalentBankToken } from './talent-bank-token'
import {
  TALENT_BANK_MONTHS_DEFAULT,
  TALENT_BANK_REMINDER_DAYS,
  extendTalentBankExpiry,
  isInTalentBank,
  talentBankStatus,
} from '../../shared/talent-bank'
import { CANDIDATE_PRIVACY_NOTICE_VERSION } from '../../shared/legal'

export interface TalentBankSettings {
  enabled: boolean
  months: number
}

export async function getTalentBankSettings(organizationId: string): Promise<TalentBankSettings> {
  const row = await db.query.orgSettings.findFirst({
    where: eq(orgSettings.organizationId, organizationId),
    columns: { talentBankEnabled: true, talentBankMonths: true },
  })
  return {
    enabled: row?.talentBankEnabled ?? false,
    months: row?.talentBankMonths ?? TALENT_BANK_MONTHS_DEFAULT,
  }
}

// ─── Links ───────────────────────────────────────────────────────

export function talentBankManageUrl(candidateId: string): string {
  return `${appBaseUrl()}/talent-bank/${encodeURIComponent(generateTalentBankToken(candidateId, env.BETTER_AUTH_SECRET))}`
}

export interface TalentBankLinkContext {
  candidate: {
    id: string
    organizationId: string
    firstName: string
    email: string
    talentBankExpiresAt: Date | null
    quarantinedAt: Date | null
  }
  organization: { id: string, name: string }
  settings: TalentBankSettings
}

/** Resolve a signed manage link to its candidate, or throw the right 4xx. */
export async function resolveTalentBankLink(token: string): Promise<TalentBankLinkContext> {
  const payload = verifyTalentBankToken(token, env.BETTER_AUTH_SECRET)
  if (!payload) {
    throw createError({ statusCode: 400, statusMessage: 'This link is invalid or has expired.' })
  }
  const row = await db.query.candidate.findFirst({
    where: eq(candidate.id, payload.id),
    columns: {
      id: true, organizationId: true, firstName: true, email: true,
      talentBankExpiresAt: true, quarantinedAt: true,
    },
  })
  if (!row) {
    throw createError({ statusCode: 404, statusMessage: 'This link is no longer valid.' })
  }
  const [org, settings] = await Promise.all([
    db.query.organization.findFirst({
      where: eq(organization.id, row.organizationId),
      columns: { id: true, name: true },
    }),
    getTalentBankSettings(row.organizationId),
  ])
  if (!org) {
    throw createError({ statusCode: 404, statusMessage: 'This link is no longer valid.' })
  }
  return { candidate: row, organization: org, settings }
}

// ─── Transitions ─────────────────────────────────────────────────

interface GrantParams {
  organizationId: string
  candidateId: string
  applicationId: string | null
  source: 'application' | 'renewal'
  months: number
  ipAddress: string | null
  userAgent: string | null
  now?: Date
}

/**
 * Record a grant and move the candidate's expiry forward. Safe to call inside
 * a transaction by passing `tx`; the candidate row is updated in the same
 * statement set as the consent row so the two can never disagree.
 */
export async function grantTalentBankConsent(
  params: GrantParams,
  tx: Pick<typeof db, 'insert' | 'update' | 'query'> = db,
): Promise<{ expiresAt: Date }> {
  const now = params.now ?? new Date()
  const current = await tx.query.candidate.findFirst({
    where: and(eq(candidate.id, params.candidateId), eq(candidate.organizationId, params.organizationId)),
    columns: { talentBankExpiresAt: true },
  })
  const expiresAt = extendTalentBankExpiry(current?.talentBankExpiresAt, now, params.months)

  await tx.insert(talentBankConsent).values({
    organizationId: params.organizationId,
    candidateId: params.candidateId,
    applicationId: params.applicationId,
    source: params.source,
    months: params.months,
    noticeVersion: CANDIDATE_PRIVACY_NOTICE_VERSION,
    grantedAt: now,
    expiresAt,
    ipAddress: params.ipAddress,
    userAgent: params.userAgent?.slice(0, 512) ?? null,
  })
  await tx.update(candidate)
    .set({ talentBankExpiresAt: expiresAt, talentBankReminderSentAt: null, updatedAt: now })
    .where(and(eq(candidate.id, params.candidateId), eq(candidate.organizationId, params.organizationId)))

  return { expiresAt }
}

/**
 * Take the candidate out of the bank. Idempotent. Records who did it — the
 * candidate through their link (`actorId` null, `via: 'candidate'`) or a
 * recruiter acting on a request that came in by other means.
 */
export async function withdrawTalentBankConsent(params: {
  organizationId: string
  candidateId: string
  actorId: string | null
  via: 'candidate' | 'recruiter'
  now?: Date
}): Promise<boolean> {
  const now = params.now ?? new Date()
  const [updated] = await db.update(candidate)
    .set({ talentBankExpiresAt: null, talentBankReminderSentAt: null, updatedAt: now })
    .where(and(
      eq(candidate.id, params.candidateId),
      eq(candidate.organizationId, params.organizationId),
      sql`${candidate.talentBankExpiresAt} IS NOT NULL`,
    ))
    .returning({ id: candidate.id })
  if (!updated) return false

  await db.update(talentBankConsent)
    .set({ withdrawnAt: now })
    .where(and(
      eq(talentBankConsent.candidateId, params.candidateId),
      eq(talentBankConsent.organizationId, params.organizationId),
      isNull(talentBankConsent.withdrawnAt),
    ))

  await recordActivity({
    organizationId: params.organizationId,
    actorId: params.actorId,
    action: 'updated',
    resourceType: 'candidate',
    resourceId: params.candidateId,
    metadata: { talentBank: 'withdrawn', via: params.via },
  })
  logInfo('talent_bank.withdrawn', {
    org_id: params.organizationId,
    candidate_id: params.candidateId,
    via: params.via,
  })
  return true
}

// ─── Apply-time hook ─────────────────────────────────────────────

/**
 * Called by the public apply endpoint once the application exists. Grants the
 * consent and mails the candidate their manage link. The mail is best-effort:
 * a transport failure is logged and the consent stands, since the candidate
 * can always write to the org and the recruiter can withdraw for them.
 */
export async function acceptTalentBankOptIn(params: {
  organizationId: string
  organizationName: string | null
  candidateId: string
  candidateName: string
  candidateEmail: string
  applicationId: string
  jobTitle: string
  ipAddress: string | null
  userAgent: string | null
}): Promise<{ expiresAt: Date } | null> {
  const settings = await getTalentBankSettings(params.organizationId)
  if (!settings.enabled) return null

  const { expiresAt } = await grantTalentBankConsent({
    organizationId: params.organizationId,
    candidateId: params.candidateId,
    applicationId: params.applicationId,
    source: 'application',
    months: settings.months,
    ipAddress: params.ipAddress,
    userAgent: params.userAgent,
  })

  await recordActivity({
    organizationId: params.organizationId,
    actorId: null,
    action: 'updated',
    resourceType: 'candidate',
    resourceId: params.candidateId,
    metadata: { talentBank: 'consented', months: settings.months, expiresAt: expiresAt.toISOString() },
  })

  try {
    await sendTalentBankConfirmationEmail({
      to: params.candidateEmail,
      candidateName: params.candidateName,
      organizationName: params.organizationName ?? 'the employer',
      jobTitle: params.jobTitle,
      expiresAt,
      manageUrl: talentBankManageUrl(params.candidateId),
      language: await orgContentLanguage(params.organizationId),
    })
  }
  catch (err) {
    logWarn('talent_bank.confirmation_email_failed', {
      org_id: params.organizationId,
      candidate_id: params.candidateId,
      error_message: err instanceof Error ? err.message : String(err),
    })
  }

  return { expiresAt }
}

// ─── Daily sweep ─────────────────────────────────────────────────

/**
 * Send the one renewal reminder per consent period. Runs from the retention
 * cleanup task. `talentBankReminderSentAt` is set before the send is attempted
 * and only rolled back on failure, so two overlapping runs cannot double-mail.
 */
export async function sendTalentBankRenewalReminders(now: Date = new Date()): Promise<{ sent: number, failed: number }> {
  const cutoff = new Date(now.getTime() + TALENT_BANK_REMINDER_DAYS * 24 * 60 * 60 * 1000)

  const due = await db
    .select({
      id: candidate.id,
      organizationId: candidate.organizationId,
      firstName: candidate.firstName,
      lastName: candidate.lastName,
      email: candidate.email,
      expiresAt: candidate.talentBankExpiresAt,
      organizationName: organization.name,
      months: orgSettings.talentBankMonths,
      contentLanguage: careerPage.contentLanguage,
    })
    .from(candidate)
    .innerJoin(orgSettings, and(
      eq(orgSettings.organizationId, candidate.organizationId),
      eq(orgSettings.talentBankEnabled, true),
    ))
    .innerJoin(organization, eq(organization.id, candidate.organizationId))
    // Joined rather than looked up per row: this batch spans every org with a
    // reminder due, and `orgContentLanguage` here would be one query each.
    // LEFT, because an org that never opened the career-page builder has no row
    // and must still get its reminders — in English, as before.
    .leftJoin(careerPage, eq(careerPage.organizationId, candidate.organizationId))
    .where(and(
      isNull(candidate.quarantinedAt),
      isNull(candidate.talentBankReminderSentAt),
      gt(candidate.talentBankExpiresAt, now),
      lte(candidate.talentBankExpiresAt, cutoff),
    ))
    .limit(500)

  let sent = 0
  let failed = 0
  for (const row of due) {
    if (!row.expiresAt) continue
    const [claimed] = await db.update(candidate)
      .set({ talentBankReminderSentAt: now })
      .where(and(eq(candidate.id, row.id), isNull(candidate.talentBankReminderSentAt)))
      .returning({ id: candidate.id })
    if (!claimed) continue

    try {
      await sendTalentBankRenewalReminderEmail({
        to: row.email,
        candidateName: `${row.firstName} ${row.lastName}`.trim(),
        organizationName: row.organizationName,
        expiresAt: row.expiresAt,
        renewMonths: row.months,
        manageUrl: talentBankManageUrl(row.id),
        language: row.contentLanguage,
      })
      sent++
    }
    catch (err) {
      failed++
      await db.update(candidate)
        .set({ talentBankReminderSentAt: null })
        .where(eq(candidate.id, row.id))
      logWarn('talent_bank.reminder_email_failed', {
        org_id: row.organizationId,
        candidate_id: row.id,
        error_message: err instanceof Error ? err.message : String(err),
      })
    }
  }

  if (sent > 0 || failed > 0) {
    logInfo('talent_bank.reminders_sent', { sent, failed })
  }
  return { sent, failed }
}

export { isInTalentBank, talentBankStatus }
