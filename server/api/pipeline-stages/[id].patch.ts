import { and, eq, sql } from 'drizzle-orm'
import { pipelineStage } from '../../database/schema'
import { pipelineStageIdParamSchema, updatePipelineStageSchema } from '../../utils/schemas/pipelineStage'
import { listAllPipelineStages, listJobPipelineStages } from '../../utils/pipelineStages'
import { effectivePipelineStages, stageCategoryViolation, stageCreationViolation } from '~~/shared/pipeline-stages'

/**
 * PATCH /api/pipeline-stages/:id
 * Rename, recolour or re-categorise a stage of the shared pipeline or of a
 * job's own. The key never changes, so nothing that references the stage
 * (applications, rules, URLs, saved views) needs to.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { pipelineStage: ['update'] })
  const orgId = session.session.activeOrganizationId
  const { id } = await getValidatedRouterParams(event, pipelineStageIdParamSchema.parse)
  const body = await readValidatedBody(event, updatePipelineStageSchema.parse)

  const updated = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`pipeline-stages:${orgId}`}))`)

    const all = await listAllPipelineStages(orgId, tx)
    const current = all.find(stage => stage.id === id)
    if (!current) {
      throw createError({ statusCode: 404, statusMessage: 'Stage not found' })
    }
    // A job-owned stage is part of that job's pipeline; the shared one is the org's.
    if (current.jobId) await requireJobAccess(event, session, current.jobId, 'manage')

    if (body.category !== undefined) {
      const violation = stageCategoryViolation(current, body.category)
      if (violation) throw createError({ statusCode: 422, statusMessage: violation.message })
    }

    if (body.name !== undefined && body.name.toLowerCase() !== current.name.toLowerCase()) {
      // Names only need to be unique within the pipeline the stage belongs to.
      const pipeline = current.jobId
        ? (await listJobPipelineStages(orgId, current.jobId, tx)).stages
        : effectivePipelineStages(all, all, null)
      const violation = stageCreationViolation(pipeline.filter(stage => stage.id !== id), body.name)
      if (violation?.code === 'duplicate_name') {
        throw createError({ statusCode: 422, statusMessage: violation.message })
      }
    }

    const [row] = await tx
      .update(pipelineStage)
      .set({
        ...(body.name !== undefined && { name: body.name }),
        ...(body.color !== undefined && { color: body.color }),
        ...(body.category !== undefined && { category: body.category }),
        updatedAt: new Date(),
      })
      .where(and(eq(pipelineStage.id, id), eq(pipelineStage.organizationId, orgId)))
      .returning()

    if (!row) {
      throw createError({ statusCode: 404, statusMessage: 'Stage not found' })
    }
    return { before: current, after: row }
  })

  recordActivity({
    organizationId: orgId,
    actorId: session.user.id,
    action: 'updated',
    resourceType: 'pipelineStage',
    resourceId: id,
    metadata: {
      key: updated.after.key,
      jobId: updated.after.jobId,
      ...(body.name !== undefined && { name: { from: updated.before.name, to: updated.after.name } }),
      ...(body.color !== undefined && { color: { from: updated.before.color, to: updated.after.color } }),
      ...(body.category !== undefined && { category: { from: updated.before.category, to: updated.after.category } }),
    },
  })

  logApiRequest(event, session, 'pipeline_stage.updated', {
    stage_key: updated.after.key,
    scope: updated.after.jobId ? 'job' : 'organization',
    fields: Object.keys(body),
  })

  const stages = await listAllPipelineStages(orgId)
  return { stage: stages.find(stage => stage.id === id), stages }
})
