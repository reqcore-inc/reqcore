import { and, eq, sql } from 'drizzle-orm'
import { pipelineStage } from '../../database/schema'
import { reorderPipelineStagesSchema } from '../../utils/schemas/pipelineStage'
import { listAllPipelineStages, listJobPipelineStages } from '../../utils/pipelineStages'
import { effectivePipelineStages } from '~~/shared/pipeline-stages'

/**
 * POST /api/pipeline-stages/reorder
 * Body: the complete list of a pipeline's stage ids in the desired order —
 * the shared pipeline's, or with `jobId` the list that job shows (its own
 * stages plus the shared system stages, which are left untouched).
 *
 * Requiring the whole list (not a single move) makes the request idempotent and
 * self-describing, and lets the server reject a stale client whose list no
 * longer matches the stages that exist. Category grouping is applied on read,
 * so ordering only ever matters within a category.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { pipelineStage: ['update'] })
  const orgId = session.session.activeOrganizationId
  const { ids, jobId } = await readValidatedBody(event, reorderPipelineStagesSchema.parse)
  if (jobId) await requireJobAccess(event, session, jobId, 'manage')

  await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`pipeline-stages:${orgId}`}))`)

    const all = await listAllPipelineStages(orgId, tx)
    const pipeline = jobId
      ? (await listJobPipelineStages(orgId, jobId, tx)).stages
      : effectivePipelineStages(all, all, null)
    const known = new Set(pipeline.map(stage => stage.id))
    const unique = new Set(ids)

    if (unique.size !== ids.length || unique.size !== known.size || ![...unique].every(id => known.has(id))) {
      throw createError({
        statusCode: 409,
        statusMessage: 'The stage list is out of date. Reload and try again.',
      })
    }

    const own = new Set(pipeline.filter(stage => stage.jobId === (jobId ?? null)).map(stage => stage.id))
    await Promise.all(ids.map((id, index) => own.has(id)
      ? tx
          .update(pipelineStage)
          .set({ displayOrder: index, updatedAt: new Date() })
          .where(and(eq(pipelineStage.id, id), eq(pipelineStage.organizationId, orgId)))
      : Promise.resolve(),
    ))
  })

  recordActivity({
    organizationId: orgId,
    actorId: session.user.id,
    action: 'updated',
    resourceType: 'pipelineStage',
    resourceId: jobId ?? orgId,
    metadata: { reordered: true, count: ids.length, jobId: jobId ?? null },
  })

  logApiRequest(event, session, 'pipeline_stage.reordered', { count: ids.length, scope: jobId ? 'job' : 'organization' })

  const stages = await listAllPipelineStages(orgId)
  return { stages }
})
