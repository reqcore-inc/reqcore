/**
 * Employee referral programme — server-side rules.
 *
 * Everything that decides *who gets credit for a hire* lives here, because that
 * question is answered from three different places (the public apply handler,
 * the pipeline-stage endpoint, the dashboard) and a referral programme nobody
 * trusts is worse than no referral programme at all.
 */
import { and, asc, eq, gt, isNull, lt, or, inArray } from 'drizzle-orm'
import type { StageCategory } from '~~/shared/pipeline-stages'
import { referralStatusForStage } from '~~/shared/referrals'
import type { ReferralStatus } from '~~/shared/referrals'
import { orgSettings, referral, referrer, trackingLink } from '../database/schema'
import { generateTrackingCode, isTrackingCodeCollision } from './trackingCode'
import { generateReferralToken } from './referral-token'
import { appBaseUrl } from './appUrl'

type DbExecutor = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0]

export interface ReferralSettings {
  enabled: boolean
  attributionDays: number
  rewardDelayDays: number
  rewardAmount: number | null
  rewardCurrency: string | null
  terms: string | null
}

const DEFAULT_SETTINGS: ReferralSettings = {
  enabled: false,
  attributionDays: 180,
  rewardDelayDays: 90,
  rewardAmount: null,
  rewardCurrency: null,
  terms: null,
}

/**
 * The organization's referral programme configuration.
 *
 * An org with no `org_settings` row has never opened the settings screen, so it
 * gets the defaults — programme off, which is the only safe default for a
 * feature that emails people who never contacted the organization.
 */
export async function getReferralSettings(
  organizationId: string,
  executor: DbExecutor = db,
): Promise<ReferralSettings> {
  const row = await executor.query.orgSettings.findFirst({
    where: eq(orgSettings.organizationId, organizationId),
    columns: {
      referralProgramEnabled: true,
      referralAttributionDays: true,
      referralRewardDelayDays: true,
      referralRewardAmount: true,
      referralRewardCurrency: true,
      referralTerms: true,
    },
  })

  if (!row) return { ...DEFAULT_SETTINGS }

  return {
    enabled: row.referralProgramEnabled,
    attributionDays: row.referralAttributionDays,
    rewardDelayDays: row.referralRewardDelayDays,
    rewardAmount: row.referralRewardAmount,
    rewardCurrency: row.referralRewardCurrency,
    terms: row.referralTerms,
  }
}

/** One-line summary of the bonus, for the portal invite email. Null when unset. */
export function formatRewardLine(settings: ReferralSettings): string | null {
  if (settings.rewardAmount == null) return null
  const amount = settings.rewardCurrency
    ? `${settings.rewardAmount.toLocaleString('en-US')} ${settings.rewardCurrency}`
    : settings.rewardAmount.toLocaleString('en-US')
  return settings.rewardDelayDays > 0
    ? `There is a ${amount} bonus for a referral you make who is hired and stays ${settings.rewardDelayDays} days.`
    : `There is a ${amount} bonus for a referral you make who is hired.`
}

/**
 * The `?ref=` code that credits this referrer, creating it if it is missing.
 *
 * Called from the unauthenticated portal, where there is no user to attribute
 * the link to, so it falls back to whoever enrolled the referrer. An enrolment
 * whose creator has since been deleted simply gets no share link — the referral
 * still works, it is matched by email instead.
 */
export async function referrerShareCode(
  organizationId: string,
  row: { id: string, name: string, createdById: string | null },
): Promise<string | null> {
  const existing = await db.query.trackingLink.findFirst({
    where: and(
      eq(trackingLink.organizationId, organizationId),
      eq(trackingLink.referrerId, row.id),
    ),
    columns: { code: true },
  })
  if (existing) return existing.code
  if (!row.createdById) return null

  try {
    const created = await createReferrerTrackingLink({
      organizationId,
      referrerId: row.id,
      referrerName: row.name,
      createdById: row.createdById,
    })
    return created?.code ?? null
  }
  catch {
    return null
  }
}

/** Absolute URL of a referrer's personal portal. */
export function referralPortalUrl(token: string): string {
  return `${appBaseUrl()}/refer/${encodeURIComponent(token)}`
}

/** Mint a portal link for a referrer at their current token version. */
export function issueReferralPortalUrl(row: { id: string, portalTokenVersion: number }): string {
  return referralPortalUrl(generateReferralToken(row.id, row.portalTokenVersion, env.BETTER_AUTH_SECRET))
}

/**
 * Create the personal `?ref=` link that carries a referrer's attribution.
 *
 * Modelled on POST /api/tracking-links: same code space, same collision retry.
 * Failure here is not fatal to enrolling the employee — they can still refer
 * people by name through the portal — so callers treat it as best-effort.
 */
export async function createReferrerTrackingLink(params: {
  organizationId: string
  referrerId: string
  referrerName: string
  createdById: string
  executor?: DbExecutor
}): Promise<{ id: string, code: string } | null> {
  const executor = params.executor ?? db
  const MAX_RETRIES = 3

  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    const code = generateTrackingCode()
    try {
      const [row] = await executor.insert(trackingLink).values({
        organizationId: params.organizationId,
        referrerId: params.referrerId,
        channel: 'referral',
        name: `Referral — ${params.referrerName}`,
        code,
        utmSource: 'employee_referral',
        utmMedium: 'referral',
        createdById: params.createdById,
      }).returning({ id: trackingLink.id, code: trackingLink.code })
      return row ?? null
    }
    catch (err: unknown) {
      if (!isTrackingCodeCollision(err) || attempt === MAX_RETRIES - 1) throw err
    }
  }
  return null
}

/**
 * Credit an application to a referrer, at apply time.
 *
 * Two paths converge here and both must end with one `referral` row, so the
 * dashboard, the leaderboard, and the bonus report never have to know which one
 * a given hire came from:
 *
 *   • The employee named the person first (double opt-in). A matching `invited`
 *     referral exists and is converted, first submission winning — later ones
 *     for the same person and role become `duplicate` rather than silently
 *     disappearing, because "who referred them first" is exactly the question
 *     that turns into an argument about money.
 *   • The employee just shared their link. No referral row exists yet, so one
 *     is written in the `applied` state from the details the candidate typed.
 *
 * Runs inside the caller's best-effort attribution block: an attribution that
 * cannot be recorded must never cost the candidate their application.
 */
export async function attributeReferralOnApply(params: {
  organizationId: string
  jobId: string
  applicationId: string
  candidateId: string
  candidateFirstName: string
  candidateLastName: string
  candidateEmail: string
  candidatePhone?: string | null
  /** Referrer resolved from the `?ref=` tracking link, when there was one */
  linkReferrerId: string | null
  executor?: DbExecutor
}): Promise<{ referrerId: string | null, referralId: string | null }> {
  const executor = params.executor ?? db
  const email = params.candidateEmail.trim().toLowerCase()
  const now = new Date()

  // Live invites for this address, oldest first. An invite whose attribution
  // window has closed is not a candidate for conversion — it stops being the
  // referrer's to claim on the day the org said it would.
  const openInvites = await executor.query.referral.findMany({
    where: and(
      eq(referral.organizationId, params.organizationId),
      eq(referral.candidateEmail, email),
      eq(referral.status, 'invited'),
      or(isNull(referral.expiresAt), gt(referral.expiresAt, now)),
    ),
    columns: { id: true, referrerId: true, jobId: true },
    orderBy: [asc(referral.createdAt)],
  })

  // A referral naming this exact role beats a general "you should talk to them".
  const match = openInvites.find(row => row.jobId === params.jobId)
    ?? openInvites.find(row => row.jobId === null)
    ?? null

  if (match) {
    await executor.update(referral)
      .set({
        status: 'applied',
        jobId: params.jobId,
        candidateId: params.candidateId,
        applicationId: params.applicationId,
        appliedAt: now,
        updatedAt: now,
      })
      .where(eq(referral.id, match.id))

    const superseded = openInvites.filter(row => row.id !== match.id).map(row => row.id)
    if (superseded.length > 0) {
      await executor.update(referral)
        .set({ status: 'duplicate', updatedAt: now })
        .where(inArray(referral.id, superseded))
    }

    return { referrerId: match.referrerId, referralId: match.id }
  }

  if (!params.linkReferrerId) return { referrerId: null, referralId: null }

  const settings = await getReferralSettings(params.organizationId, executor)
  const [created] = await executor.insert(referral).values({
    organizationId: params.organizationId,
    referrerId: params.linkReferrerId,
    jobId: params.jobId,
    candidateId: params.candidateId,
    applicationId: params.applicationId,
    candidateFirstName: params.candidateFirstName,
    candidateLastName: params.candidateLastName,
    candidateEmail: email,
    candidatePhone: params.candidatePhone ?? null,
    status: 'applied',
    appliedAt: now,
    expiresAt: addDays(now, settings.attributionDays),
  }).returning({ id: referral.id })

  return { referrerId: params.linkReferrerId, referralId: created?.id ?? null }
}

/**
 * Move a referral along with the application it produced.
 *
 * Called on every stage change. The referral's own status is never edited by
 * hand — a recruiter working the pipeline is already telling us everything the
 * referring employee needs to know, and asking them to also maintain a second
 * status is how the employee-facing view goes stale within a week.
 *
 * The hire is where money enters: the bonus amount and currency are snapshotted
 * from the settings *as they were on the hire date*, so a later change to the
 * programme cannot retroactively rewrite what someone was promised.
 */
export async function syncReferralForApplication(params: {
  organizationId: string
  applicationId: string
  stageCategory: StageCategory
  stageKey?: string | null
  executor?: DbExecutor
}): Promise<ReferralStatus | null> {
  const executor = params.executor ?? db

  const row = await executor.query.referral.findFirst({
    where: and(
      eq(referral.organizationId, params.organizationId),
      eq(referral.applicationId, params.applicationId),
    ),
    columns: { id: true, status: true, rewardStatus: true, hiredAt: true },
  })
  if (!row) return null

  const next = referralStatusForStage(params.stageCategory, params.stageKey)
  const now = new Date()
  const updates: Partial<typeof referral.$inferInsert> = { status: next, updatedAt: now }

  if (next === 'hired' && !row.hiredAt) {
    const settings = await getReferralSettings(params.organizationId, executor)
    updates.hiredAt = now
    updates.rewardStatus = 'pending'
    updates.rewardDueAt = addDays(now, settings.rewardDelayDays)
    updates.rewardAmount = settings.rewardAmount
    updates.rewardCurrency = settings.rewardCurrency
  }

  // A referral that falls out after the hire (offer withdrawn, probation ended)
  // takes an unpaid bonus with it. An already-paid one is left alone: clawing
  // that back is a payroll conversation, not a database write.
  if (next === 'not_proceeding' && row.rewardStatus === 'pending') {
    updates.rewardStatus = 'void'
  }

  await executor.update(referral).set(updates).where(eq(referral.id, row.id))
  return next
}

/**
 * Retire referrals whose attribution window closed without the person applying.
 *
 * These rows are the programme's sharpest privacy edge: they hold a name, an
 * email address and a colleague's opinion about someone who never approached
 * the organization and may not know the record exists. Once the window has
 * closed the referrer can no longer be credited for them, so the personal data
 * has served its purpose and comes out — the row survives only as an anonymous
 * counter of what the employee contributed.
 */
export async function redactExpiredReferrals(now: Date = new Date()): Promise<number> {
  const result = await db.update(referral)
    .set({
      status: 'expired',
      candidateFirstName: 'Redacted',
      candidateLastName: 'Redacted',
      candidateEmail: 'redacted@invalid',
      candidatePhone: null,
      relationship: null,
      note: null,
      updatedAt: now,
    })
    .where(and(
      eq(referral.status, 'invited'),
      lt(referral.expiresAt, now),
    ))
    .returning({ id: referral.id })

  return result.length
}

export function addDays(from: Date, days: number): Date {
  const out = new Date(from)
  out.setUTCDate(out.getUTCDate() + days)
  return out
}

