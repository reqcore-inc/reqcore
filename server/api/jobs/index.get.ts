import { eq, and, desc, count, inArray, isNull } from 'drizzle-orm'
import { job, application, candidate } from '../../database/schema'
import { jobQuerySchema } from '../../utils/schemas/job'
import { listPipelineStages } from '../../utils/pipelineStages'
import { zeroFilledStageCounts } from '~~/shared/pipeline-stages'

/** Application count per pipeline stage key; every org stage present, zero when empty. */
type PipelineCounts = Record<string, number>

export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { job: ['read'] })
  const orgId = session.session.activeOrganizationId

  const query = await getValidatedQuery(event, jobQuerySchema.parse)

  const offset = (query.page - 1) * query.limit
  const conditions = [eq(job.organizationId, orgId)]
  if (query.status) conditions.push(eq(job.status, query.status))
  // Row-level scope: undefined when the member reaches every job in the org.
  const ctx = await getAccessContext(event, session)
  const scope = jobScopeCondition(ctx)
  if (scope) conditions.push(scope)

  const [data, total] = await Promise.all([
    db.query.job.findMany({
      where: and(...conditions),
      limit: query.limit,
      offset,
      orderBy: [desc(job.createdAt)],
      columns: {
        id: true,
        title: true,
        slug: true,
        description: true,
        location: true,
        type: true,
        status: true,
        experienceLevel: true,
        remoteStatus: true,
        isTest: true,
        visibility: true,
        department: true,
        departmentId: true,
        createdAt: true,
        updatedAt: true,
      },
    }),
    db.$count(job, and(...conditions)),
  ])

  // Fetch pipeline counts (application count per stage) for returned jobs
  const jobIds = data.map((j) => j.id)
  const pipelineMap: Record<string, PipelineCounts> = {}
  const stages = await listPipelineStages(orgId)
  const emptyPipeline = () => zeroFilledStageCounts(stages)

  if (jobIds.length > 0) {
    const activeCandidateIds = db.select({ id: candidate.id }).from(candidate).where(and(
      eq(candidate.organizationId, orgId),
      isNull(candidate.quarantinedAt),
    ))
    const pipelineRows = await db
      .select({
        jobId: application.jobId,
        status: application.status,
        count: count().as('count'),
      })
      .from(application)
      .where(and(
        eq(application.organizationId, orgId),
        inArray(application.jobId, jobIds),
        inArray(application.candidateId, activeCandidateIds),
      ))
      .groupBy(application.jobId, application.status)

    for (const row of pipelineRows) {
      const entry = (pipelineMap[row.jobId] ??= emptyPipeline())
      entry[row.status] = Number(row.count)
    }
  }

  // "Applicants you haven't opened yet" — the number that actually needs the
  // recruiter's attention, unlike the `new` stage count, which stays high long
  // after every one of them has been read.
  const unviewedMap = await unviewedCountsByJob({
    organizationId: orgId,
    userId: session.user.id,
    jobIds,
  })

  const enrichedData = data.map((j) => ({
    ...j,
    pipeline: pipelineMap[j.id] ?? emptyPipeline(),
    unviewed: unviewedMap.get(j.id) ?? 0,
  }))

  return { data: enrichedData, total, page: query.page, limit: query.limit, stages }
})
