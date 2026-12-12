/**
 * ─────────────────────────────────────────────
 * Saved application drafts ("save and continue later")
 * ─────────────────────────────────────────────
 *
 * A grant application can take days: a budget to build, a partner to confirm,
 * a board to sign off. So an applicant can save what they have, get a private
 * link by email, and come back on any device. From the first save on, the form
 * autosaves as they type and keeps uploaded files too.
 *
 * A draft is not an application. Staff never see it and nothing counts it:
 * it becomes an application only when submitted, through the ordinary apply
 * endpoint, and is deleted at that moment.
 *
 * Imported by both sides: the shapes, the limits and the timings below are
 * what the form sends and what the endpoints accept.
 */

/** Upload key for the built-in CV field; every other key is a question id. */
export const DRAFT_RESUME_KEY = 'resume'

export type DraftAnswer = string | string[] | number | boolean

/** Everything typed into the form. Files are kept separately (`DraftFile`). */
export type DraftData = {
  firstName?: string
  lastName?: string
  phone?: string
  coverLetterText?: string
  /** questionId → answer, exactly as the form holds it. */
  responses?: Record<string, DraftAnswer>
}

export type DraftFile = {
  storageKey: string
  filename: string
  mime: string
  size: number
}

/** What the form is told about a kept file. The storage key stays on the server. */
export type DraftFileSummary = Pick<DraftFile, 'filename' | 'size'>

/** How long a resume link works. A fresh one is mailed by saving again with the same email. */
export const DRAFT_LINK_TTL_MS = 30 * 24 * 60 * 60 * 1000

/** A draft untouched this long is deleted, files and all. */
export const DRAFT_STALE_AFTER_DAYS = 90

/** A draft whose programme stopped taking applications is kept this long, then deleted. */
export const DRAFT_CLOSED_GRACE_DAYS = 14

/** The reminder goes out when the deadline is this close and the draft is still unsent. */
export const DRAFT_REMINDER_DAYS_BEFORE_DEADLINE = 3

/** Shortest gap between two resume-link emails to the same draft. */
export const DRAFT_LINK_RESEND_MIN_MS = 2 * 60 * 1000

/** Debounce between the last keystroke and an autosave. */
export const DRAFT_AUTOSAVE_DELAY_MS = 1500

/** Browser storage key holding this device's resume token for a programme. */
export function draftStorageKey(jobSlug: string): string {
  return `reqcore:application-draft:${jobSlug}`
}

/**
 * Whether a draft should be swept now: stale, or its programme closed a while
 * ago. `jobOpenUntil` is null when the programme takes applications with no
 * deadline; `jobAccepting` is false once it stopped taking them.
 */
export function isDraftExpired(params: {
  updatedAt: Date
  jobAccepting: boolean
  jobClosedAt: Date | null
  now: Date
}): boolean {
  const day = 24 * 60 * 60 * 1000
  if (params.now.getTime() - params.updatedAt.getTime() > DRAFT_STALE_AFTER_DAYS * day) return true
  if (params.jobAccepting) return false
  const closedSince = params.jobClosedAt ?? params.updatedAt
  return params.now.getTime() - closedSince.getTime() > DRAFT_CLOSED_GRACE_DAYS * day
}

/** Whether this draft is due its one deadline reminder. */
export function isDraftReminderDue(params: {
  deadline: Date | null
  reminderSentAt: Date | null
  now: Date
}): boolean {
  if (!params.deadline || params.reminderSentAt) return false
  const msLeft = params.deadline.getTime() - params.now.getTime()
  return msLeft > 0 && msLeft <= DRAFT_REMINDER_DAYS_BEFORE_DEADLINE * 24 * 60 * 60 * 1000
}
