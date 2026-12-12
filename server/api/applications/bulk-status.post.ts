import { and, eq, inArray, isNull } from 'drizzle-orm'
import { application, candidate, job, referral } from '../../database/schema'
import { bulkApplicationStatusSchema } from '../../utils/schemas/application'
import { isStageForeignKeyViolation, listAllPipelineStages } from '../../utils/pipelineStages'
import { syncReferralForApplication } from '../../utils/referrals'
import { effectivePipelineStages, type PipelineStage } from '~~/shared/pipeline-stages'
import type { BulkActionResult, BulkSkip } from '~~/shared/bulk-actions'

/**
 * POST /api/applications/bulk-status
 * Move many applications into one stage — the batch form of PATCH
 * /api/applications/:id, and what the applications table's "Move to" and
 * "Reject" bulk actions call.
 *
 * Partial by design (see shared/bulk-actions.ts): a selection made on the
 * cross-job list can span jobs that run different pipelines, so the target
 * stage is validated per application's job and the ones that can't take it are
 * reported back rather than failing the whole batch. Applications already in
 * the target stage are skipped too — moving one to where it already is would
 * write a meaningless entry onto the candidate's timeline.
 *
 * A stage key that exists in no pipeline at all is a caller error, not a
 * per-row outcome, so that one still throws 422 like the single-application
 * endpoint does.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { application: ['update'] })
  const orgId = session.session.activeOrganizationId

  const body = await readValidatedBody(event, bulkApplicationStatusSchema.parse)
  // The client selects rows, so duplicates shouldn't occur — but a duplicated id
  // would otherwise be counted twice in the report it gets back.
  const requestedIds = [...new Set(body.applicationIds)]
  const ctx = await getAccessContext(event, session)

  const rows = await db
    .select({
      id: application.id,
      jobId: application.jobId,
      status: application.status,
      hasCustomPipeline: job.hasCustomPipeline,
      departmentId: job.departmentId,
    })
    .from(application)
    .innerJoin(candidate, eq(candidate.id, application.candidateId))
    .innerJoin(job, eq(job.id, application.jobId))
    .where(and(
      eq(application.organizationId, orgId),
      inArray(application.id, requestedIds),
      // Candidates queued for deletion are invisible everywhere else; a bulk
      // action must not be the one path that still writes to them.
      isNull(candidate.quarantinedAt),
    ))

  // Row-level access, checked once for the whole batch: every application must
  // sit on a job the member can see (404 otherwise, so ids do not leak), and the
  // member must hold `decide` on each distinct job in the selection (403).
  if (!ctx.orgWide && rows.length > 0) {
    const visible = await db
      .select({ id: application.id })
      .from(application)
      .where(and(
        eq(application.organizationId, orgId),
        inArray(application.id, rows.map(row => row.id)),
        applicationScopeCondition(ctx),
      ))
    const visibleIds = new Set(visible.map(row => row.id))
    if (rows.some(row => !visibleIds.has(row.id))) {
      throw createError({ statusCode: 404, statusMessage: 'Application not found' })
    }
  }
  const jobsById = new Map(rows.map(row => [row.jobId, { id: row.jobId, departmentId: row.departmentId }]))
  for (const jobRow of jobsById.values()) {
    const { actions } = await jobActionsFor(ctx, jobRow)
    if (!actions.has('decide')) {
      throw createError({ statusCode: 403, statusMessage: 'Forbidden: no access to this job' })
    }
  }

  const skipped: BulkSkip[] = []
  const found = new Set(rows.map(row => row.id))
  for (const id of requestedIds) {
    if (!found.has(id)) skipped.push({ applicationId: id, reason: 'not_found' })
  }

  // One read of the organization's stages for the whole batch; each job's
  // effective pipeline is then derived from it in memory rather than
  // re-querying per job.
  const allStages = await listAllPipelineStages(orgId)
  if (!allStages.some(stage => stage.key === body.status)) {
    throw createError({
      statusCode: 422,
      statusMessage: `Unknown pipeline stage "${body.status}".`,
    })
  }

  const pipelineByJob = new Map<string, PipelineStage[]>()
  function stagesForJob(row: { jobId: string, hasCustomPipeline: boolean }): PipelineStage[] {
    const cached = pipelineByJob.get(row.jobId)
    if (cached) return cached
    const stages = effectivePipelineStages(allStages, allStages, { id: row.jobId, hasCustomPipeline: row.hasCustomPipeline })
    pipelineByJob.set(row.jobId, stages)
    return stages
  }

  const stageNameByKey = new Map(allStages.map(stage => [stage.key, stage.name]))
  const movable: Array<{ id: string, jobId: string, from: string, target: PipelineStage }> = []

  for (const row of rows) {
    if (row.status === body.status) {
      skipped.push({ applicationId: row.id, reason: 'unchanged' })
      continue
    }
    const target = stagesForJob(row).find(stage => stage.key === body.status)
    if (!target) {
      skipped.push({ applicationId: row.id, reason: 'stage_unavailable' })
      continue
    }
    movable.push({ id: row.id, jobId: row.jobId, from: row.status, target })
  }

  if (movable.length === 0) {
    return { succeeded: 0, skipped } satisfies BulkActionResult
  }

  const movableIds = movable.map(row => row.id)
  const now = new Date()
  let updatedIds: string[]

  try {
    const updated = await db.update(application)
      .set({ status: body.status, updatedAt: now })
      .where(and(
        eq(application.organizationId, orgId),
        inArray(application.id, movableIds),
        // Re-checked in the write itself, as the single-application endpoint
        // does: a candidate quarantined between the read above and here must
        // not be moved by a batch that was assembled before they were.
        inArray(
          application.candidateId,
          db.select({ id: candidate.id }).from(candidate).where(and(
            eq(candidate.organizationId, orgId),
            isNull(candidate.quarantinedAt),
          )),
        ),
      ))
      .returning({ id: application.id })
    updatedIds = updated.map(row => row.id)
  }
  catch (err) {
    // The stage was deleted between our lookup and the write — same contract as
    // the single-application endpoint: tell the client to reload its stages.
    if (isStageForeignKeyViolation(err)) {
      throw createError({
        statusCode: 409,
        statusMessage: 'That pipeline stage was just removed. Reload and try again.',
      })
    }
    throw err
  }

  const updatedIdSet = new Set(updatedIds)
  const moved = movable.filter(row => updatedIdSet.has(row.id))
  // Anything that was movable a moment ago and isn't now has gone away under
  // us; report it rather than quietly counting it as done.
  for (const row of movable) {
    if (!updatedIdSet.has(row.id)) skipped.push({ applicationId: row.id, reason: 'not_found' })
  }
  if (moved.length === 0) {
    return { succeeded: 0, skipped } satisfies BulkActionResult
  }

  // Labels are snapshotted into the audit trail so a candidate's history still
  // reads correctly after the stage is renamed or deleted.
  await recordActivities(moved.map(row => ({
    organizationId: orgId,
    actorId: session.user.id,
    action: 'status_changed' as const,
    resourceType: 'application',
    resourceId: row.id,
    metadata: {
      from: row.from,
      to: row.target.key,
      fromLabel: stageNameByKey.get(row.from) ?? null,
      toLabel: row.target.name,
      bulk: true,
    },
  })))

  // A referral follows the application it produced. Only the applications that
  // actually have one are synced, so a 200-row move doesn't cost 200 lookups.
  const referralIds = await db
    .select({ applicationId: referral.applicationId })
    .from(referral)
    .where(and(
      eq(referral.organizationId, orgId),
      inArray(referral.applicationId, moved.map(row => row.id)),
    ))
  const withReferral = new Set(referralIds.map(row => row.applicationId))

  for (const row of moved.filter(row => withReferral.has(row.id))) {
    try {
      await syncReferralForApplication({
        organizationId: orgId,
        applicationId: row.id,
        stageCategory: row.target.category,
        stageKey: row.target.key,
      })
    }
    catch (err) {
      // Best-effort, exactly as in the single-application move: a stage change
      // must not fail because a referral row could not be updated.
      logWarn('referral.stage_sync_failed', {
        org_id: orgId,
        application_id: row.id,
        error_message: err instanceof Error ? err.message : String(err),
      })
    }
  }

  trackEvent(event, session, 'applications bulk_status_changed', {
    count: moved.length,
    skipped: skipped.length,
    to_status: body.status,
    job_count: new Set(moved.map(row => row.jobId)).size,
  })

  logApiRequest(event, session, 'application.bulk_status_changed', {
    count: moved.length,
    skipped: skipped.length,
    to_status: body.status,
  })

  return { succeeded: moved.length, skipped } satisfies BulkActionResult
})
