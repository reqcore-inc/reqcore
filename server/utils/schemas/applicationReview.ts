import { z } from 'zod'
import { SCORECARD_MAX_CRITERIA } from '../../../shared/scorecards'

/** Set up or change the review panel of one application. */
export const setupReviewPanelSchema = z.object({
  /** The rubric. Required the first time; changing it is refused once anyone has submitted. */
  templateId: z.string().min(1).max(100).optional(),
  /** The reviewers: workspace members. */
  userIds: z.array(z.string().min(1).max(100)).min(1).max(50),
})

/** Save (draft) or submit the caller's own review. */
export const saveReviewSchema = z.object({
  ratings: z.array(z.object({
    criterionKey: z.string().min(1).max(64),
    score: z.number().int().min(1).max(10).nullish(),
    comment: z.string().trim().max(4000).nullish(),
  })).max(SCORECARD_MAX_CRITERIA).default([]),
  summary: z.string().trim().max(8000).nullish(),
  submit: z.boolean().default(false),
})
