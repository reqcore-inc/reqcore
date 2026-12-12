/**
 * ─────────────────────────────────────────────
 * Bulk actions on applications — shared rules
 * ─────────────────────────────────────────────
 *
 * A recruiter working a pipeline decides about applicants in batches: twenty
 * rejections after a screening round, a whole stage moved forward, one update
 * mailed to everyone who reached the interview stage. Doing that one row at a
 * time is the single biggest source of daily friction in the applications
 * table, so the table lets rows be selected and acted on together.
 *
 * A bulk action is deliberately **partial**: some of the selected applications
 * may not be able to take the action (their job's pipeline doesn't have the
 * target stage, the free conversation cap ran out mid-send). The server never
 * fails the whole batch for those — it applies what it can and reports the rest
 * back per application, and the UI says exactly what was skipped and why. The
 * reasons live here so client and server name them identically.
 *
 * Imported by both sides: the batch caps bound what the UI offers *and* what
 * the API accepts, and the same template renderer produces the recruiter's
 * preview and the mail that actually goes out.
 */

// ─── Batch caps ────────────────────────────────────────────────────

/**
 * Applications one stage move may touch. Generous enough to move a whole
 * filtered page (the table pages at 100) plus room to spare, low enough that
 * the update, its audit rows and its referral sync stay one quick request.
 */
export const BULK_STAGE_MOVE_MAX = 200

/**
 * Recipients one bulk email may address. Each recipient is a separate provider
 * call made in sequence, so this bounds both request duration and how much of
 * the org's hourly outbound budget (`OUTBOUND_LIMITS.outboundMessagesPerHour`)
 * a single click can spend.
 */
export const BULK_EMAIL_MAX_RECIPIENTS = 50

// ─── Skip reasons ──────────────────────────────────────────────────

/**
 * Why a selected application did not receive the action.
 *
 *  - `not_found`         — gone, or its candidate has been quarantined for
 *                          deletion, since the list was loaded.
 *  - `stage_unavailable` — the target stage isn't part of the pipeline that
 *                          application's job runs on (jobs can have their own).
 *  - `unchanged`         — already in the target stage; nothing to move.
 *  - `no_email`          — no address to send to.
 *  - `plan_limit`        — the org's free candidate-conversation cap is used up.
 *  - `rate_limited`      — the hourly outbound-email cap was reached mid-batch.
 *  - `send_failed`       — the provider rejected this one message.
 */
export const BULK_SKIP_REASONS = [
  'not_found',
  'stage_unavailable',
  'unchanged',
  'no_email',
  'plan_limit',
  'rate_limited',
  'send_failed',
] as const

export type BulkSkipReason = typeof BULK_SKIP_REASONS[number]

export interface BulkSkip {
  applicationId: string
  reason: BulkSkipReason
}

/** What every bulk endpoint returns: what it did, and what it couldn't. */
export interface BulkActionResult {
  /** Applications the action actually applied to. */
  succeeded: number
  skipped: BulkSkip[]
}

/**
 * Skips tallied by reason, for a message like "3 already there, 2 not in that
 * job's pipeline". Preserves the declaration order of `BULK_SKIP_REASONS` so
 * the same batch always reads back the same way.
 */
export function countSkipsByReason(skipped: readonly BulkSkip[]): Array<{ reason: BulkSkipReason, count: number }> {
  return BULK_SKIP_REASONS
    .map(reason => ({ reason, count: skipped.filter(skip => skip.reason === reason).length }))
    .filter(entry => entry.count > 0)
}

/**
 * Whether a reason means the batch hit a ceiling rather than a problem with
 * that one application. Once one is hit, every remaining recipient carries the
 * same reason — the sender stops instead of burning through the rest.
 */
export function isBatchStoppingReason(reason: BulkSkipReason): boolean {
  return reason === 'plan_limit' || reason === 'rate_limited'
}

// ─── Range selection ───────────────────────────────────────────────

/**
 * The ids from `anchor` to `target` inclusive, in list order — what a
 * shift-click on a table row selects. Order of the two endpoints doesn't
 * matter (shift-clicking upwards works the same). An id that isn't in the
 * list — the row was filtered away between the two clicks — yields just the
 * target, which is what a plain click would have done.
 */
export function idsBetween(ordered: readonly string[], anchor: string, target: string): string[] {
  const from = ordered.indexOf(anchor)
  const to = ordered.indexOf(target)
  if (from === -1 || to === -1) return to === -1 ? [] : [target]
  return ordered.slice(Math.min(from, to), Math.max(from, to) + 1)
}

// ─── Bulk email personalisation ────────────────────────────────────

/**
 * Placeholders a bulk email may use. One message is written once and rendered
 * per recipient, so without these every candidate in the batch would get a
 * visibly impersonal mail. Deliberately limited to facts the sender already
 * sees in the table — nothing here can pull in data the recruiter didn't
 * select.
 */
export const BULK_EMAIL_VARIABLES = [
  'candidateFirstName',
  'candidateLastName',
  'candidateName',
  'jobTitle',
  'organizationName',
] as const

export type BulkEmailVariable = typeof BULK_EMAIL_VARIABLES[number]

export type BulkEmailVariables = Record<BulkEmailVariable, string>

/**
 * Substitute `{{variable}}` placeholders for one recipient. Mirrors
 * `renderTemplate` in server/utils/email.ts: only known variables are
 * replaced, so an unknown or malformed placeholder is left verbatim rather
 * than silently becoming an empty string in a candidate-facing email.
 */
export function renderBulkEmailTemplate(template: string, variables: BulkEmailVariables): string {
  return template.replace(/\{\{(\w+)\}\}/g, (match, key: string) => (
    key in variables ? variables[key as BulkEmailVariable] : match
  ))
}

/**
 * The variables for one recipient. `candidateName` is built from the parts
 * rather than taken from the caller so a template can mix "Hi {{candidateFirstName}}"
 * and a formal full name without the two ever disagreeing.
 */
export function bulkEmailVariablesFor(recipient: {
  candidateFirstName: string
  candidateLastName: string
  jobTitle: string
  organizationName: string
}): BulkEmailVariables {
  return {
    candidateFirstName: recipient.candidateFirstName,
    candidateLastName: recipient.candidateLastName,
    candidateName: `${recipient.candidateFirstName} ${recipient.candidateLastName}`.trim(),
    jobTitle: recipient.jobTitle,
    organizationName: recipient.organizationName,
  }
}
