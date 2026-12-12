/**
 * ─────────────────────────────────────────────
 * Applications analytics — shapes and date maths
 * ─────────────────────────────────────────────
 *
 * Backs the one analytics view this app has: /dashboard/applications/analytics,
 * a read-only summary of the applications list it hangs off. Nothing else
 * reports on it, so the vocabulary lives here rather than in a general
 * reporting layer that does not exist.
 *
 * The bucketing is shared on purpose. The server groups rows with Postgres
 * `date_trunc`, which returns only the buckets that have rows; the client has
 * to draw the empty ones too, or a quiet week renders as a shorter chart
 * instead of a dip. Both sides therefore derive bucket boundaries from the same
 * functions, and {@link startOfBucket} mirrors `date_trunc` exactly: UTC, and
 * weeks starting Monday.
 */

import type { StageCategory, StageColor } from './pipeline-stages'

// ─── Ranges ────────────────────────────────────────────────────────

export const ANALYTICS_RANGES = ['7d', '30d', '90d', 'all'] as const
export type AnalyticsRange = typeof ANALYTICS_RANGES[number]

export const DEFAULT_ANALYTICS_RANGE: AnalyticsRange = '30d'

const RANGE_DAYS: Record<Exclude<AnalyticsRange, 'all'>, number> = {
  '7d': 7,
  '30d': 30,
  '90d': 90,
}

const DAY_MS = 24 * 60 * 60 * 1000

/** Length of a range in days, or null for `all` (which has no fixed length). */
export function rangeDays(range: AnalyticsRange): number | null {
  return range === 'all' ? null : RANGE_DAYS[range]
}

/**
 * The window a range covers, plus the equally long window immediately before
 * it — the comparison every "vs previous period" delta is measured against.
 * Both are null for `all`: there is no earlier period to compare a lifetime to.
 */
export function rangeWindow(range: AnalyticsRange, now: Date): {
  from: Date | null
  previousFrom: Date | null
} {
  const days = rangeDays(range)
  if (days === null) return { from: null, previousFrom: null }
  const from = new Date(now.getTime() - days * DAY_MS)
  return { from, previousFrom: new Date(from.getTime() - days * DAY_MS) }
}

// ─── Buckets ───────────────────────────────────────────────────────

export type BucketUnit = 'day' | 'week' | 'month'

/**
 * Bucket size for a range, picked so the trend chart always lands between ~7
 * and ~30 columns: enough to show a shape, few enough that each column is
 * still wide enough to hit with a pointer.
 */
export function bucketUnit(range: AnalyticsRange): BucketUnit {
  switch (range) {
    case '7d':
    case '30d':
      return 'day'
    case '90d':
      return 'week'
    case 'all':
      return 'month'
  }
}

/**
 * Start of the bucket a date falls in, in UTC. Mirrors Postgres `date_trunc`,
 * including its Monday-based weeks — the server groups with `date_trunc` and
 * the client fills the gaps, so the two must agree on where a bucket begins.
 */
export function startOfBucket(date: Date, unit: BucketUnit): Date {
  const year = date.getUTCFullYear()
  const month = date.getUTCMonth()
  const day = date.getUTCDate()
  if (unit === 'month') return new Date(Date.UTC(year, month, 1))
  const midnight = Date.UTC(year, month, day)
  if (unit === 'day') return new Date(midnight)
  // getUTCDay() is Sunday-based (0); date_trunc('week') starts on Monday.
  const mondayOffset = (date.getUTCDay() + 6) % 7
  return new Date(midnight - mondayOffset * DAY_MS)
}

/** Stable key for a bucket: the ISO date of its first day. */
export function bucketKey(date: Date, unit: BucketUnit): string {
  return startOfBucket(date, unit).toISOString().slice(0, 10)
}

/**
 * Safety valve for `all` on an organization with years of history: a chart of
 * 400 columns is unreadable anyway, so the series is cut to the most recent
 * ones rather than allowed to grow without bound.
 */
export const MAX_BUCKETS = 400

/** Every bucket key from `from` to `to` inclusive, oldest first, no gaps. */
export function bucketKeys(from: Date, to: Date, unit: BucketUnit): string[] {
  const keys: string[] = []
  const first = startOfBucket(from, unit)
  let cursor = startOfBucket(to, unit)
  // Walked backwards from the newest bucket, so that hitting the cap drops the
  // oldest columns rather than the recent ones anybody is actually reading.
  while (cursor.getTime() >= first.getTime() && keys.length < MAX_BUCKETS) {
    keys.push(cursor.toISOString().slice(0, 10))
    cursor = unit === 'month'
      ? new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() - 1, 1))
      : new Date(cursor.getTime() - (unit === 'week' ? 7 : 1) * DAY_MS)
  }
  return keys.reverse()
}

export interface AnalyticsBucket {
  /** ISO date of the bucket's first day. */
  key: string
  count: number
}

/** The full, gap-free series: every bucket in range, missing ones at zero. */
export function zeroFilledBuckets(
  keys: readonly string[],
  counts: Readonly<Record<string, number>>,
): AnalyticsBucket[] {
  return keys.map(key => ({ key, count: Number(counts[key] ?? 0) || 0 }))
}

// ─── Deltas ────────────────────────────────────────────────────────

/**
 * Percentage change against the previous period, rounded to a whole percent.
 *
 * Null when there is nothing to compare against: growth from zero has no
 * percentage, and "+∞%" or a bare "+100%" both overstate what one application
 * after a silent month actually means.
 */
export function percentChange(current: number, previous: number): number | null {
  if (previous <= 0) return null
  return Math.round(((current - previous) / previous) * 100)
}

// ─── Score buckets ─────────────────────────────────────────────────

/**
 * The AI-score bands, identical to the score filter on the applications list
 * (server/utils/schemas/application.ts). Analytics that binned scores its own
 * way would report a "high scorers" number the list could not reproduce.
 */
export const SCORE_BANDS = [
  { key: 'high', min: 75, max: null },
  { key: 'medium', min: 40, max: 75 },
  { key: 'low', min: 0, max: 40 },
] as const

export type ScoreBandKey = typeof SCORE_BANDS[number]['key'] | 'none'

/** Counts per score band, plus the applications that were never scored. */
export type ScoreBandCounts = Record<ScoreBandKey, number>

// ─── Response ──────────────────────────────────────────────────────

export interface ApplicationAnalytics {
  range: AnalyticsRange
  unit: BucketUnit
  /** Start of the window, or null when the range is `all`. */
  from: string | null
  totals: {
    /** Applications received in the window. */
    received: number
    /** Same-length window immediately before it; null for `all`. */
    previous: number | null
    /** In the window, in a stage of category `hired`. */
    hired: number
    /** In the window, not yet opened by the signed-in user (rejected excluded). */
    toReview: number
    /** Mean AI score of the scored applications in the window, or null. */
    averageScore: number | null
    scored: number
    /** Every application on file, ignoring the window. */
    allTime: number
  }
  trend: AnalyticsBucket[]
  byStage: Array<{ key: string, name: string, color: StageColor, category: StageCategory, count: number }>
  byJob: Array<{ id: string, title: string, count: number }>
  byScore: ScoreBandCounts
}
