import { eq, and, desc, sql, count, inArray, isNull } from 'drizzle-orm'
import { application, candidate, job } from '../../database/schema'
import { listPipelineStages } from '../../utils/pipelineStages'
import { zeroFilledStageCounts } from '~~/shared/pipeline-stages'
import { openApplicationWaitingByArea } from '../../utils/open-application'
import { loadAnonymousScreening, maskApplicationRows } from '../../utils/anonymousScreening'

/**
 * GET /api/dashboard/stats
 * Returns aggregated dashboard data for the current organization:
 * - Summary counts (open jobs, candidates, applications, unviewed applicants)
 * - Pipeline breakdown (application count per status)
 * - Jobs breakdown (job count per status)
 * - Recent applications (last 10 with candidate + job info)
 * - Top active jobs (open jobs sorted by application count, top 5)
 * - Unanswered candidate replies (threads where the candidate spoke last)
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { job: ['read'], candidate: ['read'], application: ['read'] })
  const orgId = session.session.activeOrganizationId
  // Row-level scope: every count below is confined to the jobs, applications
  // and candidates this member can open, so a hiring manager's dashboard only
  // describes their own roles. All three are undefined for org-wide members.
  const ctx = await getAccessContext(event, session)
  const jobScope = jobScopeCondition(ctx)
  const applicationScope = applicationScopeCondition(ctx)
  const candidateScope = candidateScopeCondition(ctx)
  const activeCandidateIds = db.select({ id: candidate.id }).from(candidate).where(and(
    eq(candidate.organizationId, orgId),
    isNull(candidate.quarantinedAt),
  ))
  const activeApplicationCondition = and(
    eq(application.organizationId, orgId),
    inArray(application.candidateId, activeCandidateIds),
    applicationScope,
  )

  // ─────────────────────────────────────────────
  // Run all queries in parallel for performance
  // ─────────────────────────────────────────────
  const [
    stages,
    openJobsCount,
    totalCandidatesCount,
    totalApplicationsCount,
    unviewedApplicationsCount,
    pipelineRows,
    jobStatusRows,
    recentApplications,
    topJobRows,
    unansweredReplyRows,
    unansweredReplyCountRow,
    openApplicationWaiting,
  ] = await Promise.all([
    // 0. The org's pipeline stages — the keys every per-stage count below uses.
    listPipelineStages(orgId),

    // 1. Open jobs count
    db.$count(job, and(eq(job.organizationId, orgId), eq(job.status, 'open'), jobScope)),

    // 2. Total candidates
    db.$count(candidate, and(eq(candidate.organizationId, orgId), isNull(candidate.quarantinedAt), candidateScope)),

    // 3. Total applications
    db.$count(application, activeApplicationCondition),

    // 4. Applicants this user has never opened. Read receipts, not the `new`
    //    stage: a stack of applications someone has already read through isn't a
    //    to-do, and moving a candidate along the pipeline is a separate decision
    //    from having looked at them. Matches the per-job badges on /jobs.
    db.$count(application, and(
      unviewedApplicationCondition({ organizationId: orgId, userId: session.user.id }),
      applicationScope,
    )),

    // 5. Pipeline breakdown — application count per status
    db
      .select({
        status: application.status,
        count: count().as('count'),
      })
      .from(application)
      .where(activeApplicationCondition)
      .groupBy(application.status),

    // 6. Jobs by status
    db
      .select({
        status: job.status,
        count: count().as('count'),
      })
      .from(job)
      .where(and(eq(job.organizationId, orgId), jobScope))
      .groupBy(job.status),

    // 7. Recent applications (last 10) with candidate + job details
    db
      .select({
        id: application.id,
        status: application.status,
        createdAt: application.createdAt,
        candidateId: application.candidateId,
        candidateFirstName: candidate.firstName,
        candidateLastName: candidate.lastName,
        candidateEmail: candidate.email,
        jobId: application.jobId,
        jobTitle: job.title,
      })
      .from(application)
      .innerJoin(candidate, eq(candidate.id, application.candidateId))
      .innerJoin(job, eq(job.id, application.jobId))
      .where(and(eq(application.organizationId, orgId), isNull(candidate.quarantinedAt), applicationScope))
      .orderBy(desc(application.createdAt))
      .limit(10),

    // 8. Top 5 active (open) jobs by total application count. The per-stage
    //    breakdown is a second grouped query below, since stages are dynamic.
    db
      .select({
        id: job.id,
        title: job.title,
        slug: job.slug,
        status: job.status,
        createdAt: job.createdAt,
        applicationCount: count(application.id).as('application_count'),
      })
      .from(job)
      .leftJoin(application, and(
        eq(application.jobId, job.id),
        inArray(application.candidateId, activeCandidateIds),
        applicationScope,
      ))
      .where(and(eq(job.organizationId, orgId), eq(job.status, 'open'), jobScope))
      .groupBy(job.id)
      .orderBy(sql`count(${application.id}) desc`)
      .limit(5),

    // 9. Candidate replies still owed an answer — threads whose newest message
    //    is inbound. Not `unreadCount`: nothing clears that counter, so it can
    //    only grow. See server/utils/unansweredReplies.ts.
    //    The helper takes no row scope, so a scoped member gets a wider pull
    //    that is filtered against their visible applications below.
    unansweredReplies({ organizationId: orgId, limit: ctx.orgWide ? 5 : 200 }),

    // 10. Total waiting threads, so the card can say "+N more" honestly.
    ctx.orgWide ? unansweredReplyCount({ organizationId: orgId }) : Promise.resolve(null),

    // 11. People on file by area of interest, from the open application.
    //     The one number that says what the open application is worth: not
    //     how many CVs arrived, but how many usable candidates are sitting
    //     there right now for each kind of role the org actually hires.
    //     Empty when the org runs no open application.
    openApplicationWaitingByArea(orgId),
  ])

  // Per-stage counts for the top jobs, keyed by stage key. One grouped query
  // instead of one CASE column per stage, because the stage list is the org's.
  const topJobIds = topJobRows.map(j => j.id)
  const topJobStageRows = topJobIds.length > 0
    ? await db
        .select({ jobId: application.jobId, status: application.status, count: count().as('count') })
        .from(application)
        .where(and(
          eq(application.organizationId, orgId),
          inArray(application.jobId, topJobIds),
          inArray(application.candidateId, activeCandidateIds),
          applicationScope,
        ))
        .groupBy(application.jobId, application.status)
    : []

  // Unanswered replies for a scoped member: keep only the threads on
  // applications they can open, then take the same five the card shows.
  let unansweredReplyList = unansweredReplyRows
  let unansweredReplyTotal = unansweredReplyCountRow ?? unansweredReplyRows.length
  if (!ctx.orgWide) {
    const replyAppIds = [...new Set(unansweredReplyRows.map(r => r.applicationId))]
    const visibleReplyApps = replyAppIds.length > 0
      ? await db
          .select({ id: application.id })
          .from(application)
          .where(and(
            eq(application.organizationId, orgId),
            inArray(application.id, replyAppIds),
            applicationScope,
          ))
      : []
    const visibleReplyAppIds = new Set(visibleReplyApps.map(r => r.id))
    const visibleReplies = unansweredReplyRows.filter(r => visibleReplyAppIds.has(r.applicationId))
    unansweredReplyList = visibleReplies.slice(0, 5)
    unansweredReplyTotal = visibleReplies.length
  }
  const stageCountsByJob = new Map<string, Record<string, number>>()
  for (const row of topJobStageRows) {
    const entry = stageCountsByJob.get(row.jobId) ?? zeroFilledStageCounts(stages)
    entry[row.status] = Number(row.count)
    stageCountsByJob.set(row.jobId, entry)
  }
  const topJobs = topJobRows.map(j => ({
    ...j,
    applicationCount: Number(j.applicationCount),
    stageCounts: stageCountsByJob.get(j.id) ?? zeroFilledStageCounts(stages),
  }))

  // ─────────────────────────────────────────────
  // Transform grouped rows into keyed objects
  // ─────────────────────────────────────────────
  const pipeline = zeroFilledStageCounts(
    stages,
    Object.fromEntries(pipelineRows.map(row => [row.status, Number(row.count)])),
  )

  const jobsByStatus: Record<string, number> = {
    draft: 0,
    open: 0,
    closed: 0,
    archived: 0,
  }
  for (const row of jobStatusRows) {
    jobsByStatus[row.status] = row.count
  }

  const screening = await loadAnonymousScreening(orgId)

  return {
    counts: {
      openJobs: openJobsCount,
      totalCandidates: totalCandidatesCount,
      totalApplications: totalApplicationsCount,
      unviewedApplications: unviewedApplicationsCount,
      unansweredReplies: unansweredReplyTotal,
    },
    pipeline,
    stages,
    jobsByStatus,
    // "Recently applied" is the inbox by another name, so it is masked on the
    // same terms as the list it links to.
    recentApplications: maskApplicationRows(recentApplications, screening),
    topJobs,
    unansweredReplies: unansweredReplyList,
    /** Open applicants waiting, per area of interest. Empty without one. */
    openApplicationsByArea: openApplicationWaiting.byArea,
    /**
     * Distinct people waiting. Not the sum of the areas above — the areas
     * question is a multi-select, so most candidates sit in several.
     */
    openApplicationsWaiting: openApplicationWaiting.total,
  }
})
