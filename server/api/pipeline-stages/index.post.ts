import { and, eq, sql } from 'drizzle-orm'
import { pipelineStage } from '../../database/schema'
import { createPipelineStageSchema } from '../../utils/schemas/pipelineStage'
import { listAllPipelineStages, listJobPipelineStages, toStage } from '../../utils/pipelineStages'
import {
  effectivePipelineStages,
  sortStages,
  stageCreationViolation,
  uniqueStageKey,
  type PipelineStage,
} from '~~/shared/pipeline-stages'

/**
 * POST /api/pipeline-stages
 * Add a custom stage — to the organization's shared pipeline, or with `jobId`
 * to one job's own pipeline (the job must have one; see
 * POST /api/jobs/:id/pipeline/customize). The key is derived from the name
 * once, kept unique across every stage of the organization, and never changes.
 *
 * Runs under a per-organization advisory lock so two admins adding stages at
 * the same moment cannot exceed the stage limit or derive the same key.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { pipelineStage: ['create'] })
  const orgId = session.session.activeOrganizationId
  const body = await readValidatedBody(event, createPipelineStageSchema.parse)
  if (body.jobId) await requireJobAccess(event, session, body.jobId, 'manage')

  const created = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`pipeline-stages:${orgId}`}))`)

    const all = await listAllPipelineStages(orgId, tx)

    // The pipeline the stage joins: what its members will see next to it.
    let pipeline: PipelineStage[]
    if (body.jobId) {
      const jobPipeline = await listJobPipelineStages(orgId, body.jobId, tx)
      if (!jobPipeline.job.hasCustomPipeline) {
        throw createError({
          statusCode: 422,
          statusMessage: 'This job uses the shared pipeline. Give it its own pipeline before adding stages to it.',
        })
      }
      pipeline = jobPipeline.stages
    }
    else {
      pipeline = effectivePipelineStages(all, all, null)
    }

    const violation = stageCreationViolation(pipeline, body.name)
    if (violation) {
      throw createError({ statusCode: 422, statusMessage: violation.message })
    }

    if (body.afterKey !== undefined && !pipeline.some(stage => stage.key === body.afterKey)) {
      throw createError({ statusCode: 422, statusMessage: `Unknown pipeline stage "${body.afterKey}"` })
    }

    const key = uniqueStageKey(body.name, all.map(stage => stage.key))

    // Only the rows this pipeline owns get renumbered: the shared system stages
    // shown inside a job's pipeline keep the order they have in the shared one.
    const own = pipeline.filter(stage => (body.jobId ? stage.jobId === body.jobId : stage.jobId === null))

    const [row] = await tx
      .insert(pipelineStage)
      .values({
        organizationId: orgId,
        jobId: body.jobId ?? null,
        key,
        name: body.name,
        category: body.category,
        color: body.color,
        // Provisional; the whole order is rewritten below.
        displayOrder: own.length,
        isSystem: false,
      })
      .returning()

    if (!row) {
      throw createError({ statusCode: 500, statusMessage: 'Failed to create stage' })
    }

    const newStage = toStage(row)

    // Place the new stage: right after `afterKey` when that is one of the
    // pipeline's own stages, otherwise at the end of its category group. Then
    // renumber so displayOrder is a dense 0..n-1 sequence — the read side sorts
    // by (category, displayOrder).
    const afterIndex = body.afterKey !== undefined ? own.findIndex(stage => stage.key === body.afterKey) : -1
    let ordered: PipelineStage[]
    if (afterIndex !== -1) {
      ordered = [...own.slice(0, afterIndex + 1), newStage, ...own.slice(afterIndex + 1)]
    }
    else {
      const lastSameCategory = own.map(stage => stage.category).lastIndexOf(newStage.category)
      ordered = lastSameCategory === -1
        ? [...own, newStage]
        : [...own.slice(0, lastSameCategory + 1), newStage, ...own.slice(lastSameCategory + 1)]
    }

    await Promise.all(ordered.map((stage, index) => stage.displayOrder === index && stage.id !== newStage.id
      ? Promise.resolve()
      : tx.update(pipelineStage)
          .set({ displayOrder: index, updatedAt: new Date() })
          .where(and(eq(pipelineStage.id, stage.id), eq(pipelineStage.organizationId, orgId))),
    ))

    const finalIndex = ordered.findIndex(stage => stage.id === newStage.id)
    return { ...newStage, displayOrder: finalIndex }
  })

  recordActivity({
    organizationId: orgId,
    actorId: session.user.id,
    action: 'created',
    resourceType: 'pipelineStage',
    resourceId: created.id,
    metadata: { key: created.key, name: created.name, category: created.category, jobId: created.jobId },
  })

  logApiRequest(event, session, 'pipeline_stage.created', {
    stage_key: created.key,
    category: created.category,
    scope: created.jobId ? 'job' : 'organization',
  })

  const stages = sortStages(await listAllPipelineStages(orgId))
  setResponseStatus(event, 201)
  return { stage: created, stages }
})
