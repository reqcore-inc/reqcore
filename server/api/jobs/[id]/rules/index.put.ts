import { eq, and, asc } from 'drizzle-orm'
import { applicationRule, jobQuestion } from '../../../../database/schema'
import { bulkRulesSchema, ruleJobIdParamSchema } from '../../../../utils/schemas/applicationRule'
import { jobPipelineStagesByKey } from '../../../../utils/pipelineStages'
import { INITIAL_STAGE_KEY } from '~~/shared/pipeline-stages'
import { ruleProtectedTraitWarnings, summarizeRuleWarnings } from '~~/shared/rule-compliance'

/**
 * PUT /api/jobs/:id/rules
 * Replace the full automation-rule set for a job (atomic save from the builder).
 * displayOrder is derived from array position.
 *
 * Returns `protectedTraitWarnings` alongside the saved rules: rules that read a
 * question looking like it asks about a protected trait. The save is never
 * blocked — the lawful exceptions are real and only the recruiter knows which
 * applies — but the warning and the recruiter who saved through it are written
 * to the activity log. See shared/rule-compliance.ts.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { job: ['update'] })
  const orgId = session.session.activeOrganizationId
  const { id: jobId } = await getValidatedRouterParams(event, ruleJobIdParamSchema.parse)
  const body = await readValidatedBody(event, bulkRulesSchema.parse)
  await requireJobAccess(event, session, jobId, 'manage')

  // Every action must be one of the stages this job shows (the shared
  // pipeline's, or the job's own), and never the inbox — a rule that "moves" a
  // fresh application to where it already is does nothing.
  const stages = await jobPipelineStagesByKey(orgId, jobId)
  for (const rule of body.rules) {
    if (!stages.has(rule.action)) {
      throw createError({
        statusCode: 422,
        statusMessage: `Rule "${rule.name}" targets an unknown pipeline stage "${rule.action}".`,
      })
    }
    if (rule.action === INITIAL_STAGE_KEY) {
      throw createError({
        statusCode: 422,
        statusMessage: `Rule "${rule.name}" cannot move applicants to the inbox stage they already start in.`,
      })
    }
  }

  // Computed before the write so the record in the activity log describes what
  // the recruiter was told about the set they actually saved.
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

  const rejectingActions = new Set(
    [...stages.values()].filter(stage => stage.category === 'rejected').map(stage => stage.key),
  )
  const protectedTraitWarnings = ruleProtectedTraitWarnings(body.rules, questions, rejectingActions)

  const saved = await db.transaction(async (tx) => {
    await tx.delete(applicationRule)
      .where(and(
        eq(applicationRule.jobId, jobId),
        eq(applicationRule.organizationId, orgId),
      ))

    if (body.rules.length === 0) return []

    return tx.insert(applicationRule)
      .values(body.rules.map((r, index) => ({
        organizationId: orgId,
        jobId,
        name: r.name,
        matchType: r.matchType,
        action: r.action,
        enabled: r.enabled,
        conditions: r.conditions,
        displayOrder: index,
      })))
      .returning()
  })

  recordActivity({
    organizationId: orgId,
    actorId: session.user.id,
    action: 'updated',
    resourceType: 'applicationRules',
    resourceId: jobId,
    metadata: {
      count: saved.length,
      ...(protectedTraitWarnings.length > 0
        ? { protectedTraitWarnings: summarizeRuleWarnings(protectedTraitWarnings) }
        : {}),
    },
  })

  logApiRequest(event, session, 'application_rules.saved', {
    job_id: jobId,
    rule_count: saved.length,
    protected_trait_warnings: protectedTraitWarnings.length,
    protected_trait_rejecting_rules: protectedTraitWarnings.filter(w => w.rejects).length,
  })

  const rules = await db
    .select()
    .from(applicationRule)
    .where(and(
      eq(applicationRule.jobId, jobId),
      eq(applicationRule.organizationId, orgId),
    ))
    .orderBy(asc(applicationRule.displayOrder))

  return { rules, protectedTraitWarnings }
})
