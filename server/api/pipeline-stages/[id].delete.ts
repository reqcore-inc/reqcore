import { and, eq, sql } from 'drizzle-orm'
import { pipelineStage } from '../../database/schema'
import { deletePipelineStageSchema, pipelineStageIdParamSchema } from '../../utils/schemas/pipelineStage'
import { listAllPipelineStages, listJobPipelineStages } from '../../utils/pipelineStages'
import { moveApplicationsBetweenStages, repointRules } from '../../utils/jobPipeline'
import { effectivePipelineStages, stageDeletionViolation } from '~~/shared/pipeline-stages'

/**
 * DELETE /api/pipeline-stages/:id?moveTo=<stage key>
 *
 * Delete a custom stage of the shared pipeline or of a job's own. Everything
 * that referenced it is re-pointed inside the same transaction, so the
 * composite foreign keys never see a dangling key:
 *
 *   - applications in the stage move to `moveTo`, each with a system-actor
 *     `status_changed` audit entry that names the deleted stage, so a
 *     candidate's timeline still explains where they were;
 *   - automation rules whose action was this stage now target `moveTo`. A rule
 *     that would now "move to the inbox" is pointless, so it is disabled instead
 *     of silently doing nothing.
 *
 * `moveTo` must belong to the same pipeline as the deleted stage: a job-owned
 * stage's applications can only go to another stage that job shows.
 *
 * The target is read from the query string rather than the request body:
 * some proxies drop DELETE bodies, and a lost target must fail loudly (422)
 * rather than move applications somewhere unintended.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { pipelineStage: ['delete'] })
  const orgId = session.session.activeOrganizationId
  const { id } = await getValidatedRouterParams(event, pipelineStageIdParamSchema.parse)
  const { moveTo } = await getValidatedQuery(event, deletePipelineStageSchema.parse)

  const result = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`pipeline-stages:${orgId}`}))`)

    const all = await listAllPipelineStages(orgId, tx)
    const stage = all.find(s => s.id === id)
    if (!stage) {
      throw createError({ statusCode: 404, statusMessage: 'Stage not found' })
    }
    // A job-owned stage is part of that job's pipeline; the shared one is the org's.
    if (stage.jobId) await requireJobAccess(event, session, stage.jobId, 'manage')

    const violation = stageDeletionViolation(stage)
    if (violation) {
      throw createError({ statusCode: 422, statusMessage: violation.message })
    }

    const pipeline = stage.jobId
      ? (await listJobPipelineStages(orgId, stage.jobId, tx)).stages
      : effectivePipelineStages(all, all, null)

    const target = pipeline.find(s => s.key === moveTo)
    if (!target) {
      throw createError({ statusCode: 422, statusMessage: `Unknown pipeline stage "${moveTo}"` })
    }
    if (target.id === stage.id) {
      throw createError({ statusCode: 422, statusMessage: 'Pick a different stage to move applications to' })
    }

    // Applications first: the foreign key would otherwise block the delete.
    const movedApplications = await moveApplicationsBetweenStages(tx, {
      organizationId: orgId,
      from: stage,
      to: target,
      reason: 'stage_deleted',
      actorId: session.user.id,
    })
    const updatedRules = await repointRules(tx, { organizationId: orgId, from: stage, to: target })

    const deleted = await tx
      .delete(pipelineStage)
      .where(and(eq(pipelineStage.id, stage.id), eq(pipelineStage.organizationId, orgId)))
      .returning({ id: pipelineStage.id })

    if (deleted.length === 0) {
      throw createError({ statusCode: 404, statusMessage: 'Stage not found' })
    }

    // Close the gap in displayOrder so later inserts land where expected. Only
    // the rows this pipeline owns: shared system stages keep their own order.
    const remaining = pipeline.filter(s => s.id !== stage.id && s.jobId === stage.jobId)
    await Promise.all(remaining.map((s, index) => s.displayOrder === index
      ? Promise.resolve()
      : tx.update(pipelineStage)
          .set({ displayOrder: index })
          .where(and(eq(pipelineStage.id, s.id), eq(pipelineStage.organizationId, orgId))),
    ))

    return { stage, target, movedApplications, updatedRules }
  })

  recordActivity({
    organizationId: orgId,
    actorId: session.user.id,
    action: 'deleted',
    resourceType: 'pipelineStage',
    resourceId: id,
    metadata: {
      key: result.stage.key,
      name: result.stage.name,
      jobId: result.stage.jobId,
      movedTo: result.target.key,
      movedApplications: result.movedApplications,
      updatedRules: result.updatedRules,
    },
  })

  logApiRequest(event, session, 'pipeline_stage.deleted', {
    stage_key: result.stage.key,
    scope: result.stage.jobId ? 'job' : 'organization',
    moved_to: result.target.key,
    moved_applications: result.movedApplications,
    updated_rules: result.updatedRules,
  })

  const stages = await listAllPipelineStages(orgId)
  return {
    movedApplications: result.movedApplications,
    updatedRules: result.updatedRules,
    stages,
  }
})
