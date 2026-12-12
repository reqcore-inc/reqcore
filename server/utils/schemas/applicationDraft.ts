import { z } from 'zod'
import { ANSWER_MAX_SELECTIONS, ANSWER_TEXT_HARD_LIMIT, MAX_RESPONSES_PER_APPLICATION } from '../../../shared/question-answers'

/**
 * What a draft may hold. Same bounds as a submission (a draft becomes one),
 * but nothing is required: half a form is the whole point.
 */
const draftAnswerSchema = z.union([
  z.string().max(ANSWER_TEXT_HARD_LIMIT),
  z.array(z.string().max(ANSWER_TEXT_HARD_LIMIT)).max(ANSWER_MAX_SELECTIONS),
  z.number().finite(),
  z.boolean(),
])

export const draftDataSchema = z.object({
  firstName: z.string().max(100).optional(),
  lastName: z.string().max(100).optional(),
  phone: z.string().max(50).optional(),
  coverLetterText: z.string().max(10_000).optional(),
  responses: z.record(z.string().min(1).max(100), draftAnswerSchema)
    .refine(value => Object.keys(value).length <= MAX_RESPONSES_PER_APPLICATION, 'Too many answers')
    .optional(),
}).strict()

export const startDraftSchema = z.object({
  email: z.string().trim().email().max(254),
  data: draftDataSchema,
})

export const updateDraftSchema = z.object({ data: draftDataSchema })

export const draftTokenParamSchema = z.object({ token: z.string().min(10).max(2000) })

/** A question id, or `resume` for the CV field. */
export const draftFileKeySchema = z.string().min(1).max(100).regex(/^[\w-]+$/)
