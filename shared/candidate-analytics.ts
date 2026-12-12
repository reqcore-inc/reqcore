/**
 * ─────────────────────────────────────────────
 * Candidate analytics — response shape
 * ─────────────────────────────────────────────
 *
 * The candidates list answers "who is on file"; this answers "how the file is
 * growing, and how much of it we are still allowed to keep". Both questions are
 * scoped by the same rolling window as the applications analytics, so ranges,
 * bucketing and deltas are imported from there rather than redefined — two
 * analytics surfaces that disagree on where a week starts are worse than one.
 */

import type { AnalyticsBucket, AnalyticsRange, BucketUnit } from './application-analytics'

/**
 * Where a candidate stands on keeping their data on file. Derived from
 * `candidate.talentBankExpiresAt`: a future date is live consent, a past one
 * lapsed, and null means they were never asked or never agreed.
 */
export const TALENT_BANK_STATUSES = ['active', 'expired', 'never'] as const
export type TalentBankStatus = typeof TALENT_BANK_STATUSES[number]

export interface CandidateAnalytics {
  range: AnalyticsRange
  unit: BucketUnit
  /** Start of the window, or null when the range is `all`. */
  from: string | null
  totals: {
    /** Candidates added in the window. */
    added: number
    /** Same-length window immediately before it; null for `all`. */
    previous: number | null
    /** Of those added, how many still have valid talent-bank consent. */
    talentBank: number
    /** Of those added, how many have at least one application. */
    withApplications: number
    /** Mean applications per candidate added in the window, or null if none were. */
    averageApplications: number | null
    /** Every candidate on file, ignoring the window. */
    allTime: number
  }
  trend: AnalyticsBucket[]
  /** Top jobs by how many of these candidates applied to them. */
  byJob: Array<{ id: string, title: string, count: number }>
  byTalentBank: Array<{ status: TalentBankStatus, count: number }>
}
