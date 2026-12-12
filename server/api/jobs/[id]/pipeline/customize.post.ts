import { idParamSchema } from '../../../../utils/schemas/job'
import { customizeJobPipeline } from '../../../../utils/jobPipeline'

/**
 * POST /api/jobs/:id/pipeline/customize
 * Give the job its own pipeline: a copy of the shared stages that this job's
 * page edits from now on, with the job's applications and rules carried over.
 * Idempotent — a job that already has its own pipeline is returned unchanged.
 * See server/utils/jobPipeline.ts.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { pipelineStage: ['update'] })
  const orgId = session.session.activeOrganizationId
  const { id: jobId } = await getValidatedRouterParams(event, idParamSchema.parse)
  await requireJobAccess(event, session, jobId, 'manage')

  const result = await customizeJobPipeline(orgId, jobId, session.user.id)

  if (result.changed) {
    const movedApplications = result.moves.reduce((sum, move) => sum + move.movedApplications, 0)
    recordActivity({
      organizationId: orgId,
      actorId: session.user.id,
      action: 'updated',
      resourceType: 'job',
      resourceId: jobId,
      metadata: { pipeline: 'customized', copiedStages: result.moves.length, movedApplications },
    })
    logApiRequest(event, session, 'job.pipeline_customized', {
      job_id: jobId,
      copied_stages: result.moves.length,
      moved_applications: movedApplications,
    })
  }

  return result
})
