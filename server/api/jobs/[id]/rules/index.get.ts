import { eq, and, asc } from 'drizzle-orm'
import { applicationRule, jobQuestion } from '../../../../database/schema'
import { ruleJobIdParamSchema } from '../../../../utils/schemas/applicationRule'
import { jobPipelineStagesByKey } from '../../../../utils/pipelineStages'
import { ruleProtectedTraitWarnings } from '~~/shared/rule-compliance'

/**
 * GET /api/jobs/:id/rules
 * List all automation rules for a job, ordered by displayOrder.
 *
 * `protectedTraitWarnings` is derived on read rather than stored, so rules
 * written before the check existed — and rules whose question was edited into a
 * protected-trait question afterwards — warn the next time the builder opens
 * instead of only on the next save.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { job: ['read'] })
  const orgId = session.session.activeOrganizationId
  const { id: jobId } = await getValidatedRouterParams(event, ruleJobIdParamSchema.parse)
  await requireJobAccess(event, session, jobId, 'view')

  const rules = await db
    .select()
    .from(applicationRule)
    .where(and(
      eq(applicationRule.jobId, jobId),
      eq(applicationRule.organizationId, orgId),
    ))
    .orderBy(asc(applicationRule.displayOrder))

  const questions = await db
    .select({
      id: jobQuestion.id,
      label: jobQuestion.label,
      description: jobQuestion.description,
    })
    .from(jobQuestion)
    .where(and(
      eq(jobQuestion.jobId, jobId),
      eq(jobQuestion.organizationId, orgId),
    ))

  const stages = await jobPipelineStagesByKey(orgId, jobId)
  const rejectingActions = new Set(
    [...stages.values()].filter(stage => stage.category === 'rejected').map(stage => stage.key),
  )

  return {
    rules,
    protectedTraitWarnings: ruleProtectedTraitWarnings(rules, questions, rejectingActions),
  }
})
