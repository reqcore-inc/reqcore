import { eq, and, asc } from 'drizzle-orm'
import { job, jobQuestion, scoringCriterion, applicationRule, jobMember } from '../../../database/schema'
import { idParamSchema } from '../../../utils/schemas/job'
import { pipelineStagesByKey } from '../../../utils/pipelineStages'
import { duplicateJobValues, remapDuplicatedRules } from '../../../../shared/job-duplicate'

/**
 * POST /api/jobs/:id/duplicate
 *
 * A new draft with this job's role details, application form, scoring
 * criteria and automation rules. For the shop that hires the same summer
 * staff every year and the clinic with a standing nurse vacancy: the last
 * posting is the template, and re-typing it was the reason those roles got
 * posted with an empty form and no rules.
 *
 * What carries over and what is reset is decided in shared/job-duplicate.ts.
 * In short: the role, yes; the previous round's deadline, start date, slug,
 * posting age and feed history, no. The copy is always a draft — it has to be
 * looked at once before it goes live, and a draft costs nothing against the
 * active-role cap.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { job: ['create'] })
  const orgId = session.session.activeOrganizationId
  const { id } = await getValidatedRouterParams(event, idParamSchema.parse)
  const { ctx } = await requireJobAccess(event, session, id, 'manage')

  const source = await db.query.job.findFirst({
    where: and(eq(job.id, id), eq(job.organizationId, orgId)),
  })
  if (!source) {
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  }
  // The walkthrough role is sample content. A copy of it would be a real job
  // full of a fictional company's questions, and the one-per-org test slot is
  // the only thing keeping "try it out" from becoming free open roles.
  if (source.isTest) {
    throw createError({ statusCode: 422, statusMessage: 'The test role cannot be duplicated. Create a real job instead.' })
  }

  const [questions, criteria, rules] = await Promise.all([
    db.select().from(jobQuestion)
      .where(and(eq(jobQuestion.jobId, id), eq(jobQuestion.organizationId, orgId)))
      .orderBy(asc(jobQuestion.displayOrder), asc(jobQuestion.createdAt)),
    db.select().from(scoringCriterion)
      .where(and(eq(scoringCriterion.jobId, id), eq(scoringCriterion.organizationId, orgId)))
      .orderBy(asc(scoringCriterion.displayOrder), asc(scoringCriterion.createdAt)),
    db.select().from(applicationRule)
      .where(and(eq(applicationRule.jobId, id), eq(applicationRule.organizationId, orgId)))
      .orderBy(asc(applicationRule.displayOrder), asc(applicationRule.createdAt)),
  ])

  // The copy runs the organization's shared pipeline, so a rule may only move
  // applicants to a shared stage. A source with its own pipeline may have
  // rules pointing at stages the copy does not have; those are reported, not
  // silently rewritten to a stage nobody chose.
  const sharedStages = await pipelineStagesByKey(orgId)

  const newJobId = crypto.randomUUID()
  const questionIdMap = new Map(questions.map(question => [question.id, crypto.randomUUID()]))
  const remapped = remapDuplicatedRules(rules, questionIdMap, new Set(sharedStages.keys()))

  const insertCopy = (slug: string) => db.transaction(async (tx) => {
    const [created] = await tx.insert(job).values({
      ...duplicateJobValues(source),
      id: newJobId,
      organizationId: orgId,
      slug,
    }).returning({
      id: job.id,
      slug: job.slug,
      title: job.title,
      status: job.status,
    })
    if (!created) {
      throw createError({ statusCode: 500, statusMessage: 'Failed to duplicate job' })
    }

    // Same as job creation: under assigned-only visibility the copy would
    // otherwise be invisible to the person who just made it.
    if (!ctx.orgWide) {
      await tx.insert(jobMember).values({
        organizationId: orgId,
        jobId: newJobId,
        userId: session.user.id,
        role: 'recruiter',
        createdById: session.user.id,
      }).onConflictDoNothing()
    }

    if (questions.length) {
      await tx.insert(jobQuestion).values(questions.map(question => ({
        id: questionIdMap.get(question.id)!,
        organizationId: orgId,
        jobId: newJobId,
        type: question.type,
        label: question.label,
        description: question.description,
        required: question.required,
        options: question.options,
        displayOrder: question.displayOrder,
        fileKinds: question.fileKinds,
        // Branching survives the copy, pointed at the copy's own questions.
        showIf: question.showIf && questionIdMap.has(question.showIf.questionId)
          ? { questionId: questionIdMap.get(question.showIf.questionId)!, values: question.showIf.values }
          : null,
      })))
    }

    if (criteria.length) {
      await tx.insert(scoringCriterion).values(criteria.map(criterion => ({
        organizationId: orgId,
        jobId: newJobId,
        key: criterion.key,
        name: criterion.name,
        description: criterion.description,
        category: criterion.category,
        maxScore: criterion.maxScore,
        weight: criterion.weight,
        displayOrder: criterion.displayOrder,
      })))
    }

    if (remapped.rules.length) {
      await tx.insert(applicationRule).values(remapped.rules.map((rule, index) => ({
        organizationId: orgId,
        jobId: newJobId,
        name: rule.name,
        matchType: rule.matchType,
        action: rule.action,
        enabled: rule.enabled,
        conditions: rule.conditions,
        displayOrder: index,
      })))
    }

    return created
  })

  // Same slug retry as job creation: the suffix is 32 bits drawn from the id,
  // and a duplicate of a duplicate makes a collision on the same title more
  // likely than usual, not less.
  const created = await insertCopy(generateJobSlug(source.title, newJobId)).catch(async (error) => {
    if (isDuplicateJobSlugError(error)) {
      return insertCopy(generateJobSlug(source.title, crypto.randomUUID()))
    }
    throw error
  })

  const droppedRules = remapped.droppedForMissingQuestion + remapped.droppedForMissingStage

  recordActivity({
    organizationId: orgId,
    actorId: session.user.id,
    action: 'created',
    resourceType: 'job',
    resourceId: created.id,
    metadata: { title: created.title, duplicatedFrom: id },
  })

  trackEvent(event, session, 'job duplicated', {
    job_id: created.id,
    source_job_id: id,
    copied_questions: questions.length,
    copied_criteria: criteria.length,
    copied_rules: remapped.rules.length,
    dropped_rules: droppedRules,
  })

  logApiRequest(event, session, 'job.duplicated', {
    job_id: created.id,
    source_job_id: id,
    copied_rules: remapped.rules.length,
    dropped_rules: droppedRules,
  })

  setResponseStatus(event, 201)
  return {
    ...created,
    copied: {
      questions: questions.length,
      criteria: criteria.length,
      rules: remapped.rules.length,
    },
    /** Rules that could not be carried over — see shared/job-duplicate.ts. */
    droppedRules,
  }
})
