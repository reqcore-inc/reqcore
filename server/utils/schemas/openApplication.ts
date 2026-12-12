import { z } from 'zod'
// Imported rather than auto-imported: this helper is unit-tested outside a
// Nitro context, where the global does not exist.
import { createError } from 'h3'
import {
  OPEN_APPLICATION_ACK_PLACEHOLDERS,
  OPEN_APPLICATION_LIMITS,
} from '../../../shared/open-application'
import { CONTENT_LANGUAGES } from '../../../shared/content-language'

// ─────────────────────────────────────────────
// Open application validation schemas
// ─────────────────────────────────────────────

const area = z.string().trim().min(1).max(OPEN_APPLICATION_LIMITS.areaLength)

/**
 * The area list. Bounded on both ends: an empty list would leave the form
 * asking a multi-select with no options, and past the cap it stops being a
 * picker a candidate reads and becomes a taxonomy they scroll past.
 *
 * Duplicates and blanks are not rejected — `normalizeAreas` on the server
 * folds them out. Failing a settings save because someone left a trailing
 * empty row in a list editor is a validation error nobody learns anything
 * from.
 */
export const openApplicationAreasSchema = z
  .array(area)
  .min(1, 'Keep at least one area of interest')
  .max(OPEN_APPLICATION_LIMITS.maxAreas * 2)

export const provisionOpenApplicationSchema = z.object({
  areas: openApplicationAreasSchema.optional(),
  /**
   * The language the admin is looking at while they click the button. Only a
   * fallback: an organization that has chosen a content language gets that
   * one regardless of what the dashboard is set to. It exists because the
   * column is nullable and no career-page row is created until somebody edits
   * one, so "unset" is the normal state for a young workspace — and seeding a
   * Norwegian workspace's candidate-facing form in English because of that is
   * a worse guess than the dashboard the request came from.
   */
  language: z.enum(CONTENT_LANGUAGES).optional(),
})

/**
 * Everything the settings page can change. Every field optional: the page
 * saves the section that was edited, not the whole record.
 */
export const updateOpenApplicationSchema = z.object({
  /** Open or pause it. Pausing keeps the pipeline; it stops taking new ones. */
  enabled: z.boolean().optional(),
  areas: openApplicationAreasSchema.optional(),
  ackEnabled: z.boolean().optional(),
  ackSubject: z.string().trim().max(
    OPEN_APPLICATION_LIMITS.ackSubject,
    `Keep the subject under ${OPEN_APPLICATION_LIMITS.ackSubject} characters`,
  ).nullish(),
  ackBody: z.string().trim().max(
    OPEN_APPLICATION_LIMITS.ackBody,
    `Keep the message under ${OPEN_APPLICATION_LIMITS.ackBody} characters`,
  ).nullish(),
  responseDays: z.preprocess(
    value => typeof value === 'string' && value.trim() !== '' ? Number(value) : value,
    z.number({ message: `Enter a whole number of days between ${OPEN_APPLICATION_LIMITS.responseDaysMin} and ${OPEN_APPLICATION_LIMITS.responseDaysMax}` })
      .int(`Enter a whole number of days between ${OPEN_APPLICATION_LIMITS.responseDaysMin} and ${OPEN_APPLICATION_LIMITS.responseDaysMax}`)
      .min(OPEN_APPLICATION_LIMITS.responseDaysMin, `Promise at least ${OPEN_APPLICATION_LIMITS.responseDaysMin} day`)
      .max(OPEN_APPLICATION_LIMITS.responseDaysMax, `Promise at most ${OPEN_APPLICATION_LIMITS.responseDaysMax} days`),
  ).optional(),
  alertsEnabled: z.boolean().optional(),
})

export type UpdateOpenApplicationInput = z.infer<typeof updateOpenApplicationSchema>

/** Field name → what the recruiter sees it called on the settings page. */
const FIELD_LABELS: Record<string, string> = {
  // `areas` is deliberately absent: its message is already a full instruction
  // and prefixing it with the section name only repeats it.
  ackSubject: 'Subject',
  ackBody: 'Message',
  responseDays: 'Reply within',
}

/**
 * Validate a settings save, failing with something the recruiter can act on.
 *
 * Handing `schema.parse` straight to `readValidatedBody` turned every mistake
 * on this page — an emptied "reply within" box, a pasted acknowledgement over
 * the length cap, the last area removed — into the same bare "Validation
 * Error", with no indication of which of the page's five sections was at
 * fault. Mirrors `parsePublicApplication`.
 */
export function parseOpenApplicationUpdate(input: unknown): UpdateOpenApplicationInput {
  const result = updateOpenApplicationSchema.safeParse(input)
  if (result.success) return result.data

  const issue = result.error.issues[0]
  const field = typeof issue?.path?.[0] === 'string' ? issue.path[0] : undefined
  const label = field ? FIELD_LABELS[field] : undefined
  const detail = issue?.message ?? 'Invalid settings'

  throw createError({
    statusCode: 422,
    statusMessage: label ? `${label}: ${detail}` : detail,
    data: { field },
  })
}

/**
 * Placeholders the acknowledgement editor offers, exported so the settings
 * page and the server agree on the list shown under the textarea. An unknown
 * `{{placeholder}}` is left in the sent mail verbatim rather than erased —
 * visible nonsense is easier to notice and fix than a silently blank line.
 */
export const OPEN_APPLICATION_ACK_FIELDS = OPEN_APPLICATION_ACK_PLACEHOLDERS
