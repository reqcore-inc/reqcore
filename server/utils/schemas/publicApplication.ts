import { createError } from 'h3'
import { z } from 'zod'
import { JOB_TYPES } from '../../../shared/job-types'
import {
  ANSWER_MAX_SELECTIONS,
  ANSWER_TEXT_HARD_LIMIT,
  MAX_RESPONSES_PER_APPLICATION,
} from '../../../shared/question-answers'

// ─────────────────────────────────────────────
// Public application submission schemas
// ─────────────────────────────────────────────

/**
 * Attribution values come from URLs nobody here controls: ad platforms mint
 * long `utm_content`/`utm_term` strings, and job boards re-append params so the
 * same key can arrive twice (`?ref=a&ref=b`, which arrives as an array).
 *
 * Losing an application over a tracking parameter is never the right trade, so
 * these are clamped — first usable value, truncated to the column budget — and
 * dropped when unusable, instead of failing validation.
 */
function attributionField(maxLength: number) {
  return z.preprocess((value) => {
    const raw = Array.isArray(value)
      ? value.find((v) => typeof v === 'string' && v.trim().length > 0)
      : value

    if (typeof raw !== 'string') return undefined

    const clamped = raw.trim().slice(0, maxLength)
    return clamped.length > 0 ? clamped : undefined
  }, z.string().optional())
}

/**
 * Schema for a single question response in a public application.
 *
 * The value union stays permissive — the question's type is not known until the
 * job's questions have been read from the database — but it is no longer
 * unbounded. The bound here is the hard limit; the apply handler tightens it to
 * the per-type cap once it knows what was asked. Applied through `superRefine`
 * rather than on the union members so a too-long string reports as itself
 * ("Must be N characters or fewer" at `responses.0.value`) instead of as an
 * `invalid_union` with no usable message.
 */
const questionResponseSchema = z.object({
  questionId: z.string().min(1),
  value: z.union([
    z.string(),
    z.array(z.string()),
    z.number(),
    z.boolean(),
  ]),
}).superRefine((response, ctx) => {
  const { value } = response

  if (typeof value === 'string' && value.length > ANSWER_TEXT_HARD_LIMIT) {
    ctx.addIssue({
      code: 'custom',
      path: ['value'],
      message: `Must be ${ANSWER_TEXT_HARD_LIMIT} characters or fewer`,
      params: { code: 'answer_too_long', max: ANSWER_TEXT_HARD_LIMIT },
    })
    return
  }

  if (!Array.isArray(value)) return

  if (value.length > ANSWER_MAX_SELECTIONS) {
    ctx.addIssue({
      code: 'custom',
      path: ['value'],
      message: `Select ${ANSWER_MAX_SELECTIONS} options or fewer`,
      params: { code: 'too_many_selections', max: ANSWER_MAX_SELECTIONS },
    })
    return
  }

  if (value.some((option) => option.length > ANSWER_TEXT_HARD_LIMIT)) {
    ctx.addIssue({
      code: 'custom',
      path: ['value'],
      message: `Must be ${ANSWER_TEXT_HARD_LIMIT} characters or fewer`,
      params: { code: 'answer_too_long', max: ANSWER_TEXT_HARD_LIMIT },
    })
  }
})

/** Schema for public application submission on an open job */
export const publicApplicationSchema = z.object({
  firstName: z.string().min(1, 'First name is required').max(100, 'Must be 100 characters or fewer'),
  lastName: z.string().min(1, 'Last name is required').max(100, 'Must be 100 characters or fewer'),
  email: z.string().email('Invalid email address').max(254, 'Must be 254 characters or fewer'),
  phone: z.string().max(50, 'Must be 50 characters or fewer').optional(),
  responses: z.array(questionResponseSchema)
    .max(MAX_RESPONSES_PER_APPLICATION, `Must be ${MAX_RESPONSES_PER_APPLICATION} answers or fewer`)
    .default([]),
  /** Optional cover letter text submitted by the candidate */
  coverLetterText: z.string().max(10000, 'Must be 10000 characters or fewer').optional(),
  /** Honeypot field — bots fill it, humans don't see it. Validated at runtime in the handler. */
  website: z.string().optional(),
  /**
   * The candidate ticked the box confirming they read the Art. 13 privacy notice
   * at /jobs/:slug/privacy. Required, and enforced here rather than only in the
   * browser: the form is a public endpoint, so a client-side `disabled` attribute
   * proves nothing about what an applicant was shown.
   *
   * Preprocessed because multipart submissions arrive as the string "true" while
   * JSON sends a real boolean — and anything that is not an explicit yes is a no.
   */
  privacyAccepted: z.preprocess(
    (value) => value === true || value === 'true' || value === 'on' || value === '1',
    z.boolean().refine((accepted) => accepted, 'You must confirm you have read the privacy notice before applying'),
  ),
  /**
   * The optional "keep my application on file for future roles" box. Unlike
   * the privacy acknowledgment this is real consent (Art. 6(1)(a)) and so must
   * be freely given: it is never required, and it is unticked by default. The
   * handler ignores it when the org has not enabled the talent bank.
   */
  talentBankOptIn: z.preprocess(
    (value) => value === true || value === 'true' || value === 'on' || value === '1',
    z.boolean(),
  ).optional().default(false),
  /** Source attribution — captured from URL query parameters on the apply page. Clamped, never rejected. */
  ref: attributionField(100),
  utmSource: attributionField(200),
  utmMedium: attributionField(200),
  utmCampaign: attributionField(200),
  utmTerm: attributionField(200),
  utmContent: attributionField(200),
  /**
   * The saved draft this submission finishes, if any. Files kept with the
   * draft fill any upload slot the submission leaves empty, and the draft is
   * deleted once the application exists. An invalid token is ignored rather
   * than failing the submission: everything the form shows is also sent.
   */
  draftToken: z.preprocess(
    value => (typeof value === 'string' && value.length > 0 && value.length <= 2000 ? value : undefined),
    z.string().optional(),
  ),
})

/** Human-readable field names for validation errors shown to the candidate. */
const FIELD_LABELS: Record<string, string> = {
  firstName: 'First name',
  lastName: 'Last name',
  email: 'Email address',
  phone: 'Phone number',
  coverLetterText: 'Cover letter',
  responses: 'Answers',
  // privacyAccepted is deliberately absent: its message is a full sentence
  // addressed to the candidate, and prefixing it with a field name reads worse.
}

/**
 * Classify a Zod issue into one of the stable codes the apply form translates.
 *
 * The `statusMessage` these accompany is written once, in English, for logs and
 * for any client that is not the form. The code is what the candidate actually
 * reads, because the browser resolves it against its own locale — see the
 * `jobs.apply.errors.*` catalogue and `usePublicApplicationForm`.
 *
 * `params` is only set by the answer-length checks in `questionResponseSchema`,
 * which already know their own code; everything else is derived from the issue.
 */
function issueErrorCode(issue: z.core.$ZodIssue | undefined): { code: string, max?: number } {
  if (!issue) return { code: 'invalid_application_data' }

  const params = (issue as { params?: Record<string, unknown> }).params
  if (params && typeof params.code === 'string') {
    return { code: params.code, max: typeof params.max === 'number' ? params.max : undefined }
  }

  const field = typeof issue.path?.[0] === 'string' ? issue.path[0] : undefined
  if (field === 'privacyAccepted') return { code: 'privacy_not_accepted' }
  if (field === 'email' && issue.code !== 'too_big') return { code: 'email_invalid' }

  if (issue.code === 'too_big') {
    const max = typeof issue.maximum === 'number' ? issue.maximum : undefined
    return field === 'responses' ? { code: 'too_many_answers', max } : { code: 'field_too_long', max }
  }
  if (issue.code === 'too_small' || issue.code === 'invalid_type') return { code: 'field_required' }

  return { code: 'field_invalid' }
}

/**
 * Validate a public application submission, failing with a 400 the candidate can
 * act on.
 *
 * Both submission paths go through this. The multipart path used to call
 * `.parse()` directly, so a ZodError escaped as an unhandled error and the
 * applicant got "Internal Server Error" with no hint about which field was at
 * fault; the JSON path produced a bare "Validation Error", which is no better.
 */
export function parsePublicApplication(input: unknown) {
  const result = publicApplicationSchema.safeParse(input)
  if (result.success) return result.data

  const issue = result.error.issues[0]
  const field = typeof issue?.path?.[0] === 'string' ? issue.path[0] : undefined
  const label = field ? FIELD_LABELS[field] : undefined
  const detail = issue?.message ?? 'Invalid application data'
  const { code, max } = issueErrorCode(issue)

  throw createError({
    statusCode: 400,
    statusMessage: label ? `${label}: ${detail}` : detail,
    data: {
      code,
      max,
      field,
      issues: result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    },
  })
}

/** Route param for public job slug */
export const publicJobSlugSchema = z.object({
  slug: z.string().min(1),
})

/** Route param for public job ID (legacy, used internally) */
export const publicJobIdSchema = z.object({
  id: z.string().min(1),
})

// ─────────────────────────────────────────────
// Public job board query schemas
// ─────────────────────────────────────────────

/** Schema for public job listing query params */
export const publicJobsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().min(1).max(200).optional(),
  type: z.enum(JOB_TYPES).optional(),
  location: z.string().min(1).max(200).optional(),
})
