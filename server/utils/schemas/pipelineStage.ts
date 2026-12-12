import { z } from 'zod'
import {
  CUSTOM_STAGE_CATEGORIES,
  MAX_STAGES_PER_ORG,
  STAGE_COLORS,
  STAGE_KEY_MAX_LENGTH,
  STAGE_NAME_MAX_LENGTH,
} from '~~/shared/pipeline-stages'

// ─────────────────────────────────────────────
// Pipeline stage validation schemas
// ─────────────────────────────────────────────

const stageName = z.string().trim().min(1, 'Name is required').max(STAGE_NAME_MAX_LENGTH)
const stageColor = z.enum(STAGE_COLORS)
const customCategory = z.enum(CUSTOM_STAGE_CATEGORIES)

/**
 * Which pipeline a request is about: the organization's shared one (omitted)
 * or one job's own (`jobId`). The job must already have its own pipeline —
 * see POST /api/jobs/:id/pipeline/customize.
 */
const pipelineScope = z.string().min(1).optional()

/** POST /api/pipeline-stages */
export const createPipelineStageSchema = z.object({
  name: stageName,
  color: stageColor.default('gray'),
  category: customCategory.default('in_progress'),
  /**
   * Key of an existing stage to insert after. Omitted → appended to the end of
   * the stage's category group.
   */
  afterKey: z.string().min(1).max(STAGE_KEY_MAX_LENGTH).optional(),
  jobId: pipelineScope,
})

/** PATCH /api/pipeline-stages/:id */
export const updatePipelineStageSchema = z.object({
  name: stageName.optional(),
  color: stageColor.optional(),
  category: customCategory.optional(),
}).refine(body => Object.keys(body).length > 0, { message: 'Nothing to update' })

/** DELETE /api/pipeline-stages/:id */
export const deletePipelineStageSchema = z.object({
  /** Stage the deleted stage's applications (and rules) move to. */
  moveTo: z.string().min(1).max(STAGE_KEY_MAX_LENGTH),
})

/**
 * POST /api/pipeline-stages/reorder — the complete list of stage ids the
 * pipeline shows, in order. For a job's own pipeline that includes the shared
 * system stages, which are left untouched.
 */
export const reorderPipelineStagesSchema = z.object({
  ids: z.array(z.string().min(1)).min(1).max(MAX_STAGES_PER_ORG),
  jobId: pipelineScope,
})

export const pipelineStageIdParamSchema = z.object({
  id: z.string().min(1),
})
