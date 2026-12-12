import { and, count, eq, inArray, isNull, ne } from 'drizzle-orm'
import { application, candidate, job } from '../../database/schema'
import { listAllPipelineStages } from '../../utils/pipelineStages'
import { zeroFilledStageCounts } from '~~/shared/pipeline-stages'

/**
 * GET /api/pipeline-stages
 *
 * Everything the client needs to render and edit pipelines, in one fetch:
 *
 *   - `stages`: the organization's shared pipeline in display order;
 *   - `jobStages`: every job-owned stage (each carries its `jobId`), so any
 *     application's stage can be labelled wherever it shows up, and so a job's
 *     page can assemble the list that job actually uses;
 *   - `customPipelineJobIds`: which jobs run their own pipeline — a job can
 *     have one with no stages of its own yet, so this cannot be inferred from
 *     `jobStages`;
 *   - `sharedJobCount`: how many live jobs a change to the shared pipeline
 *     reaches, for the confirmation before such a change;
 *   - `applicationCounts`: how many applications currently sit in each stage
 *     key (quarantined candidates excluded, like every other pipeline count).
 *     A job-owned stage only ever holds that job's applications, so this
 *     doubles as the per-job count. Lets the editor show what a deletion would
 *     move and pick a sensible default target.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { pipelineStage: ['read'] })
  const orgId = session.session.activeOrganizationId
  // Job-owned stages, custom-pipeline ids and application counts are limited
  // to the jobs the member reaches; the shared pipeline is everyone's.
  const ctx = await getAccessContext(event, session)
  const jobScope = jobScopeCondition(ctx)

  const activeCandidateIds = db.select({ id: candidate.id }).from(candidate).where(and(
    eq(candidate.organizationId, orgId),
    isNull(candidate.quarantinedAt),
  ))

  const [allStages, countRows, customJobs, sharedJobRows] = await Promise.all([
    listAllPipelineStages(orgId),
    db
      .select({ status: application.status, count: count() })
      .from(application)
      .where(and(
        eq(application.organizationId, orgId),
        inArray(application.candidateId, activeCandidateIds),
        applicationScopeCondition(ctx),
      ))
      .groupBy(application.status),
    db
      .select({ id: job.id })
      .from(job)
      .where(and(eq(job.organizationId, orgId), eq(job.hasCustomPipeline, true), jobScope)),
    db
      .select({ count: count() })
      .from(job)
      .where(and(
        eq(job.organizationId, orgId),
        eq(job.hasCustomPipeline, false),
        ne(job.status, 'archived'),
      )),
  ])

  const applicationCounts = zeroFilledStageCounts(
    allStages,
    Object.fromEntries(countRows.map(row => [row.status, Number(row.count)])),
  )

  const visibleJobIds = ctx.orgWide
    ? null
    : new Set((await visibleJobIdsSubquery(ctx)).map(row => row.id))

  return {
    stages: allStages.filter(stage => stage.jobId === null),
    jobStages: allStages.filter(stage => stage.jobId !== null && (!visibleJobIds || visibleJobIds.has(stage.jobId))),
    customPipelineJobIds: customJobs.map(row => row.id),
    sharedJobCount: Number(sharedJobRows[0]?.count ?? 0),
    applicationCounts,
  }
})
