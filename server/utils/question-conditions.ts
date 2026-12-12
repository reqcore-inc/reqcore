import { and, eq } from 'drizzle-orm'
import { jobQuestion } from '../database/schema'
import {
  conditionCreatesCycle, conditionValueChoices, isConditionTriggerType, type QuestionCondition,
} from '../../shared/question-conditions'

/**
 * Server side of conditional questions — see shared/question-conditions.ts.
 *
 * Checks a condition before it is saved, and keeps saved conditions honest when
 * the question they hang off changes: a trigger that is deleted, turned into a
 * free-text question, or loses the option a rule waited for would otherwise
 * leave a question that can never be shown.
 */

type JobQuestionRow = {
  id: string
  type: string
  options: string[] | null
  showIf: QuestionCondition | null
}

async function loadJobQuestions(orgId: string, jobId: string): Promise<JobQuestionRow[]> {
  const rows = await db.select({
    id: jobQuestion.id, type: jobQuestion.type, options: jobQuestion.options, showIf: jobQuestion.showIf,
  })
    .from(jobQuestion)
    .where(and(eq(jobQuestion.jobId, jobId), eq(jobQuestion.organizationId, orgId)))
  return rows.map(row => ({ ...row, options: (row.options as string[] | null) ?? null }))
}

/**
 * Throws 400 unless `condition` may be saved on `questionId` (null for a
 * question that is being created). Returns the condition with its values
 * de-duplicated.
 */
export async function validateQuestionCondition(
  orgId: string,
  jobId: string,
  questionId: string | null,
  condition: QuestionCondition,
): Promise<QuestionCondition> {
  const questions = await loadJobQuestions(orgId, jobId)
  const trigger = questions.find(q => q.id === condition.questionId)
  if (!trigger) {
    throw createError({ statusCode: 400, statusMessage: 'The question this one depends on is not on this form' })
  }
  if (!isConditionTriggerType(trigger.type)) {
    throw createError({ statusCode: 400, statusMessage: 'Only a choice or checkbox question can show or hide another question' })
  }
  if (questionId && conditionCreatesCycle(questions, questionId, trigger.id)) {
    throw createError({ statusCode: 400, statusMessage: 'These questions would depend on each other in a loop' })
  }
  const allowed = new Set(conditionValueChoices(trigger).map(choice => choice.value))
  const values = [...new Set(condition.values)]
  if (values.some(value => !allowed.has(value))) {
    throw createError({ statusCode: 400, statusMessage: 'Pick answers from the question this one depends on' })
  }
  return { questionId: trigger.id, values }
}

/**
 * Re-check every condition that points at `triggerId` after it was edited or
 * deleted: drop answers that no longer exist, and drop the condition entirely
 * when none are left or the trigger can no longer be one. The dependent then
 * shows to everyone, which is the safe direction to fail in.
 */
export async function pruneDependentConditions(orgId: string, jobId: string, triggerId: string): Promise<void> {
  const questions = await loadJobQuestions(orgId, jobId)
  const trigger = questions.find(q => q.id === triggerId)
  const allowed = trigger && isConditionTriggerType(trigger.type)
    ? new Set(conditionValueChoices(trigger).map(choice => choice.value))
    : null

  for (const q of questions) {
    if (q.showIf?.questionId !== triggerId) continue
    const kept = allowed ? q.showIf.values.filter(value => allowed.has(value)) : []
    if (kept.length === q.showIf.values.length) continue
    await db.update(jobQuestion)
      .set({ showIf: kept.length ? { questionId: triggerId, values: kept } : null, updatedAt: new Date() })
      .where(and(eq(jobQuestion.id, q.id), eq(jobQuestion.organizationId, orgId)))
  }
}
