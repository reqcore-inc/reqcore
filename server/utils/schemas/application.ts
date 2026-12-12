import { z } from 'zod'
import { STAGE_KEY_MAX_LENGTH } from '~~/shared/pipeline-stages'
import { BULK_STAGE_MOVE_MAX } from '~~/shared/bulk-actions'

// ─────────────────────────────────────────────
// Application validation schemas — shared across API routes
// ─────────────────────────────────────────────

/**
 * A pipeline stage key. Stages are configurable per organization
 * (shared/pipeline-stages.ts), so the shape is validated here and the value is
 * checked against the stages the application's job uses in the handler
 * (`listJobPipelineStages`).
 */
export const stageKeySchema = z.string().trim().min(1).max(STAGE_KEY_MAX_LENGTH)

/** Schema for creating a new application (recruiter links candidate → job) */
export const createApplicationSchema = z.object({
  candidateId: z.string().min(1, 'Candidate is required'),
  jobId: z.string().min(1, 'Job is required'),
  notes: z.string().max(5000).optional(),
})

/** Schema for updating an existing application (stage moves, notes, score) */
export const updateApplicationSchema = z.object({
  status: stageKeySchema.optional(),
  notes: z.string().max(5000).nullish(),
  score: z.number().int().min(0).max(100).nullish(),
})

/**
 * Schema for moving many applications into one stage. The cap is shared with
 * the client so the table can never offer a selection the API will reject; the
 * ids themselves are checked against the organization in the handler.
 */
export const bulkApplicationStatusSchema = z.object({
  applicationIds: z.array(z.string().min(1)).min(1).max(BULK_STAGE_MOVE_MAX),
  status: stageKeySchema,
})

/** Schema for application list query params */
export const applicationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  jobId: z.string().min(1).optional(),
  candidateId: z.string().min(1).optional(),
  status: stageKeySchema.optional(),
  search: z.string().trim().max(200).optional(),
  score: z.enum(['high', 'medium', 'low', 'none']).optional(),
  interview: z.enum(['has-interview', 'no-interview']).optional(),
  /** Read receipts for the requesting user — see server/utils/applicationViews.ts */
  viewed: z.enum(['viewed', 'unviewed']).optional(),
  sort: z.enum(['date-desc', 'date-asc', 'name-asc', 'name-desc', 'score-desc', 'score-asc', 'updated-desc']).default('date-desc'),
  /** JSON-encoded array of { propertyDefinitionId, op, value } filters */
  propertyFilters: z.string().optional(),
})

/** Reusable schema for `:id` route params */
export const applicationIdParamSchema = z.object({
  id: z.string().min(1),
})
