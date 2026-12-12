/**
 * ─────────────────────────────────────────────
 * Limits on what an applicant may put into a recruiter-authored question
 * ─────────────────────────────────────────────
 *
 * Imported by both sides on purpose. `DynamicField` uses these for `maxlength`
 * and the remaining-characters counter, `usePublicApplicationForm` to fail the
 * submit before it leaves the browser, and the apply endpoint to enforce it —
 * the form is a public endpoint, so a `maxlength` attribute proves nothing
 * about what actually arrives.
 *
 * The caps are per question type rather than one global number, because the
 * type is the recruiter's own statement of what they asked for: a `short_text`
 * "notice period" answer running to five thousand characters is a paste
 * accident or an abuse attempt, not an essay someone wants read.
 */
import type { QuestionType } from './application-rules'

/**
 * Ceiling applied before the question types are known.
 *
 * The request body is validated first and the job's questions are read from the
 * database only afterwards, so this is what stands between an unbounded string
 * and the server in between. Equal to the largest per-type cap below, so it
 * never rejects an answer the per-type pass would have allowed.
 */
export const ANSWER_TEXT_HARD_LIMIT = 5000

/**
 * Per-type caps.
 *
 * Types without text — `number`, `checkbox`, `file_upload` — are absent rather
 * than given a meaningless zero; `answerMaxLength` falls back to the hard limit
 * for anything not listed, including a question type added later.
 */
const TEXT_ANSWER_MAX_LENGTH: Partial<Record<QuestionType, number>> = {
  short_text: 500,
  long_text: ANSWER_TEXT_HARD_LIMIT,
  // Selects carry recruiter-authored option labels, not applicant prose, so the
  // cap here is a sanity bound on a forged submission rather than a word limit.
  single_select: 500,
  multi_select: 500,
  date: 40,
  url: 2048,
}

/** The cap for one question, by type. Unknown types get the hard limit. */
export function answerMaxLength(type: string | undefined | null): number {
  return TEXT_ANSWER_MAX_LENGTH[type as QuestionType] ?? ANSWER_TEXT_HARD_LIMIT
}

/** True for a type whose answer is free text the candidate composes. */
export function isFreeTextAnswer(type: string | undefined | null): boolean {
  return type === 'short_text' || type === 'long_text' || type === 'url'
}

/** How many options a single `multi_select` answer may carry. */
export const ANSWER_MAX_SELECTIONS = 100

/**
 * How many questions one submission may answer.
 *
 * Far above any real form — the application builder caps a job well below this
 * — so it only bites on a hand-rolled request.
 */
export const MAX_RESPONSES_PER_APPLICATION = 200

/**
 * The length of an answer that breaks its cap, or `null` when it fits.
 *
 * A `multi_select` answer is measured per option rather than by the joined
 * string: twenty legitimate 60-character options are not one 1200-character
 * answer, and reporting them as one would reject a form nobody could fix.
 */
export function overlongAnswerLength(type: string | undefined | null, value: unknown): number | null {
  const max = answerMaxLength(type)

  if (typeof value === 'string') return value.length > max ? value.length : null

  if (Array.isArray(value)) {
    const longest = value.reduce<number>((n, v) => (typeof v === 'string' && v.length > n ? v.length : n), 0)
    return longest > max ? longest : null
  }

  return null
}

/**
 * True when an answer carries nothing.
 *
 * Whitespace counts as nothing, which is the point: a required question
 * answered with a single space used to satisfy both the browser check and the
 * server's "was this question answered" test, so a recruiter's required field
 * was skippable with the space bar.
 *
 * A `false` boolean is *not* blank — a required checkbox answered "no" is an
 * answer, and treating it as missing would make such a question unanswerable.
 */
export function isAnswerBlank(value: unknown): boolean {
  if (value === undefined || value === null) return true
  if (typeof value === 'string') return value.trim().length === 0
  if (Array.isArray(value)) {
    return value.length === 0 || value.every((v) => typeof v === 'string' && v.trim().length === 0)
  }
  return false
}
