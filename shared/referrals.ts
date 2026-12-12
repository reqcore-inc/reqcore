/**
 * Employee referral programme — shared vocabulary.
 *
 * Imported by the server (attribution, sync, API validation), the dashboard,
 * and the public referral portal, so a referral means the same thing to the
 * recruiter reading the queue and to the employee watching their own list.
 */

import { isInterviewStageKey } from './pipeline-stages'
import type { StageCategory } from './pipeline-stages'

export const REFERRAL_STATUSES = [
  'invited',
  'applied',
  'in_review',
  'interviewing',
  'hired',
  'not_proceeding',
  'expired',
  'duplicate',
] as const
export type ReferralStatus = typeof REFERRAL_STATUSES[number]

export const REFERRAL_REWARD_STATUSES = ['none', 'pending', 'eligible', 'paid', 'void'] as const
export type ReferralRewardStatus = typeof REFERRAL_REWARD_STATUSES[number]

/**
 * Statuses a referral can still turn into a hire from. Drives the "open
 * referrals" count and the attribution-window expiry sweep — a referral that
 * has already resolved must never be re-expired.
 */
export const OPEN_REFERRAL_STATUSES: readonly ReferralStatus[] = [
  'invited',
  'applied',
  'in_review',
  'interviewing',
]

/** Statuses that mean the referred person entered the ATS under this referral. */
export const CONVERTED_REFERRAL_STATUSES: readonly ReferralStatus[] = [
  'applied',
  'in_review',
  'interviewing',
  'hired',
]

/**
 * Pipeline stage → referral status.
 *
 * Referral progress is *derived*, never separately maintained: the recruiter
 * moves the application and the employee's view follows. Mapping on the stage's
 * category rather than its key is what makes that work for organizations that
 * renamed or added stages — only the interview stage is special-cased, because
 * "they're interviewing my referral" is the one detail employees actually ask
 * about and the generic category cannot express it.
 */
export function referralStatusForStage(
  category: StageCategory,
  stageKey?: string | null,
): ReferralStatus {
  if (category === 'hired') return 'hired'
  if (category === 'rejected') return 'not_proceeding'
  if (category === 'new') return 'applied'
  return stageKey && isInterviewStageKey(stageKey) ? 'interviewing' : 'in_review'
}

/**
 * Reward status as the dashboard should show it.
 *
 * Only `pending` is stored while the tenure window runs; the transition to
 * payable is a function of the clock, not of anything a user does, so deriving
 * it beats a cron job that would otherwise have to touch every hired referral
 * on the day it matures.
 */
export function effectiveRewardStatus(
  row: { rewardStatus: ReferralRewardStatus, rewardDueAt: Date | string | null },
  now: Date = new Date(),
): ReferralRewardStatus {
  if (row.rewardStatus !== 'pending') return row.rewardStatus
  if (!row.rewardDueAt) return 'eligible'
  const due = row.rewardDueAt instanceof Date ? row.rewardDueAt : new Date(row.rewardDueAt)
  return due.getTime() <= now.getTime() ? 'eligible' : 'pending'
}

/**
 * Statuses as an employee is allowed to see them.
 *
 * `duplicate` and `expired` both collapse to `closed` on purpose. Telling a
 * member of staff "we already have this person" would disclose a colleague's or
 * an acquaintance's job hunting to someone who has no business knowing it — the
 * one piece of information a referral portal can leak that really hurts.
 *
 * Collapsing the label is not enough on its own, because the *timing* gives the
 * same answer away. `expired` is only ever written once the attribution window
 * has closed (see redactExpiredReferrals), so a row that reads `closed` moments
 * after it was submitted could only have been a duplicate. A duplicate
 * therefore reads `submitted` for as long as an invited referral would have,
 * and turns `closed` on the same deadline — the two are indistinguishable at
 * every point in time, not just in wording.
 */
export const PUBLIC_REFERRAL_STATUSES = [
  'submitted', 'applied', 'in_review', 'interviewing', 'hired', 'not_proceeding', 'closed',
] as const
export type PublicReferralStatus = typeof PUBLIC_REFERRAL_STATUSES[number]

export function publicReferralStatus(
  status: ReferralStatus,
  expiresAt: Date | string | null = null,
  now: Date = new Date(),
): PublicReferralStatus {
  switch (status) {
    case 'invited': return 'submitted'
    case 'expired': return 'closed'
    case 'duplicate': {
      if (!expiresAt) return 'closed'
      const due = expiresAt instanceof Date ? expiresAt : new Date(expiresAt)
      return due.getTime() <= now.getTime() ? 'closed' : 'submitted'
    }
    default: return status
  }
}

/** Colour token per status — mirrors the palette used by pipeline stage chips. */
export const REFERRAL_STATUS_COLORS: Record<ReferralStatus, string> = {
  invited: 'gray',
  applied: 'blue',
  in_review: 'amber',
  interviewing: 'purple',
  hired: 'green',
  not_proceeding: 'red',
  expired: 'gray',
  duplicate: 'gray',
}

export const REFERRAL_REWARD_STATUS_COLORS: Record<ReferralRewardStatus, string> = {
  none: 'gray',
  pending: 'amber',
  eligible: 'blue',
  paid: 'green',
  void: 'gray',
}

/** Bounds for the programme settings, enforced on both sides of the wire. */
export const REFERRAL_ATTRIBUTION_DAYS_MIN = 7
export const REFERRAL_ATTRIBUTION_DAYS_MAX = 730
export const REFERRAL_REWARD_DELAY_DAYS_MIN = 0
export const REFERRAL_REWARD_DELAY_DAYS_MAX = 730

/** How many referrals one employee may submit per day. Abuse ceiling, not a target. */
export const REFERRAL_DAILY_SUBMIT_LIMIT = 20
