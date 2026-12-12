import { and, eq, gt, isNull, or } from 'drizzle-orm'
import { job } from '../database/schema'

/**
 * A job candidates can apply to right now: open, and either without a deadline
 * or with one that has not passed.
 *
 * `validThrough` is stored as the last instant of the deadline day (UTC), so
 * "apply by 30 September" still accepts on 30 September. Every public surface
 * — the job page, the apply endpoint, the org's careers listing, the sitemap,
 * the referral portal — filters on this rather than on `status` alone, so the
 * printed deadline is also the real one. The `job-deadline-close` task moves
 * the status to `closed` afterwards; this condition is what holds in between.
 */
export function openJobCondition(now: Date = new Date()) {
  return and(
    eq(job.status, 'open'),
    or(isNull(job.validThrough), gt(job.validThrough, now)),
  )
}

/** Same rule as `openJobCondition`, for a row already in hand. */
export function jobAcceptsApplications(row: { status: string; validThrough: Date | null }, now: Date = new Date()): boolean {
  return row.status === 'open' && (!row.validThrough || row.validThrough.getTime() > now.getTime())
}
