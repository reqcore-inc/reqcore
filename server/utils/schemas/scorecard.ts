import { z } from 'zod'
import {
  SCORECARD_DEFAULT_SCALE_MAX,
  SCORECARD_MAX_CRITERIA,
  SCORECARD_MAX_SCALE_MAX,
  SCORECARD_MIN_SCALE_MAX,
  SCORECARD_RECOMMENDATIONS,
} from '../../../shared/scorecards'

// ─────────────────────────────────────────────
// Interview scorecard validation schemas
// ─────────────────────────────────────────────

const criterionSchema = z.object({
  /** Omitted for new criteria; the server derives a key from the title. */
  key: z.string().max(64).optional(),
  title: z.string().trim().min(1, 'A criterion needs a title').max(120),
  description: z.string().trim().max(1000).nullish(),
})

const scaleLabelsSchema = z.array(z.string().trim().max(60)).max(SCORECARD_MAX_SCALE_MAX).nullish()

const templateBodySchema = z.object({
  name: z.string().trim().min(1, 'A scorecard needs a name').max(120),
  description: z.string().trim().max(1000).nullish(),
  /** Null = an org-wide template usable on any job. */
  jobId: z.string().uuid().nullish(),
  scaleMax: z.coerce.number().int().min(SCORECARD_MIN_SCALE_MAX).max(SCORECARD_MAX_SCALE_MAX)
    .default(SCORECARD_DEFAULT_SCALE_MAX),
  scaleLabels: scaleLabelsSchema,
  isDefault: z.boolean().default(false),
  criteria: z.array(criterionSchema).min(1, 'A scorecard needs at least one criterion').max(SCORECARD_MAX_CRITERIA),
})

/**
 * Labels are optional, but a partial set is worse than none: half the scale
 * named and half numbered reads as a bug and defeats the point of naming the
 * points at all.
 */
function labelsMatchScale(data: { scaleMax: number, scaleLabels?: string[] | null }) {
  const labels = data.scaleLabels?.filter(l => l.length > 0)
  return !labels || labels.length === 0 || labels.length === data.scaleMax
}

const labelsRefinement = {
  message: 'Give a label for every point on the scale, or none at all',
  path: ['scaleLabels'] as PropertyKey[],
}

export const createScorecardTemplateSchema = templateBodySchema.refine(labelsMatchScale, labelsRefinement)

/** Full replace, like the rules builder — the editor saves the whole template. */
export const updateScorecardTemplateSchema = templateBodySchema
  .extend({ archived: z.boolean().optional() })
  .refine(labelsMatchScale, labelsRefinement)

export const scorecardTemplateQuerySchema = z.object({
  /** Templates usable on this job: the job's own plus the org-wide ones. */
  jobId: z.string().uuid().optional(),
  includeArchived: z.coerce.boolean().default(false),
})

export const scorecardTemplateIdParamSchema = z.object({
  id: z.string().uuid('Invalid scorecard template ID'),
})

// ─── Attaching a scorecard to an interview ─────────────────────────

export const attachScorecardSchema = z.object({
  templateId: z.string().uuid('Invalid scorecard template ID'),
  /**
   * Org member ids that make up the panel. Omitted = derived from the
   * interview's interviewer emails plus its creator.
   */
  userIds: z.array(z.string().min(1)).max(20).optional(),
})

/** Adding or removing a panellist after the scorecard is attached. */
export const updatePanelSchema = z.object({
  userIds: z.array(z.string().min(1)).min(1).max(20),
})

// ─── Filling one in ────────────────────────────────────────────────

const ratingSchema = z.object({
  criterionKey: z.string().min(1).max(64),
  /** Null = "I did not get to assess this", which is not a low score. */
  score: z.number().int().min(1).max(SCORECARD_MAX_SCALE_MAX).nullish(),
  comment: z.string().trim().max(4000).nullish(),
})

export const saveScorecardSchema = z.object({
  ratings: z.array(ratingSchema).max(SCORECARD_MAX_CRITERIA).default([]),
  recommendation: z.enum(SCORECARD_RECOMMENDATIONS).nullish(),
  summary: z.string().trim().max(8000).nullish(),
  /**
   * Submitting is a one-way door: it locks the answers and lifts the blind on
   * everyone else's. Saving without it keeps the draft private and editable.
   */
  submit: z.boolean().default(false),
})

// Route params reuse the canonical `interviewIdParamSchema` and
// `applicationIdParamSchema` from their own modules. Redeclaring them here
// would shadow those in Nitro's auto-import registry, so a future handler that
// relied on the auto-import would silently get this file's stricter version.
