import { idParamSchema } from '../../../../utils/schemas/job'
import { resetJobPipeline } from '../../../../utils/jobPipeline'

/**
 * POST /api/jobs/:id/pipeline/reset
 * Put the job back on the shared pipeline. Its applications and rules move to
 * the closest shared stage (same name first) and its own stages are deleted.
 * Idempotent — a job already on the shared pipeline is returned unchanged.
 * See server/utils/jobPipeline.ts.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { pipelineStage: ['update'] })
  const orgId = session.session.activeOrganizationId
  const { id: jobId } = await getValidatedRouterParams(event, idParamSchema.parse)
  await requireJobAccess(event, session, jobId, 'manage')

  const result = await resetJobPipeline(orgId, jobId, session.user.id)

  if (result.changed) {
    const movedApplications = result.moves.reduce((sum, move) => sum + move.movedApplications, 0)
    recordActivity({
      organizationId: orgId,
      actorId: session.user.id,
      action: 'updated',
      resourceType: 'job',
      resourceId: jobId,
      metadata: {
        pipeline: 'reset',
        movedApplications,
        moves: result.moves.map(move => ({ from: move.from.key, to: move.to.key, count: move.movedApplications })),
      },
    })
    logApiRequest(event, session, 'job.pipeline_reset', {
      job_id: jobId,
      removed_stages: result.moves.length,
      moved_applications: movedApplications,
    })
  }

  return result
})
