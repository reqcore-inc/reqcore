import { eq, and, inArray, isNull } from 'drizzle-orm'
import { application, candidate } from '../../database/schema'
import { applicationIdParamSchema, updateApplicationSchema } from '../../utils/schemas/application'
import { isStageForeignKeyViolation, listJobPipelineStages } from '../../utils/pipelineStages'
import { syncReferralForApplication } from '../../utils/referrals'
import type { StageCategory } from '~~/shared/pipeline-stages'

/**
 * PATCH /api/applications/:id
 * Update an application's pipeline stage, notes, and score.
 *
 * Stage moves are free-form — any stage of the organization can be reached from
 * any other — but the target must be one of the organization's stages. The
 * database enforces the same thing through a composite foreign key; the check
 * here exists to return a readable 422 instead of a constraint error.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { application: ['update'] })
  const orgId = session.session.activeOrganizationId

  const { id } = await getValidatedRouterParams(event, applicationIdParamSchema.parse)
  const body = await readValidatedBody(event, updateApplicationSchema.parse)
  await requireApplicationAccess(event, session, id, 'decide')
  const activeCandidateIds = db.select({ id: candidate.id }).from(candidate).where(and(
    eq(candidate.organizationId, orgId),
    isNull(candidate.quarantinedAt),
  ))

  const current = await db.query.application.findFirst({
    where: and(
      eq(application.id, id),
      eq(application.organizationId, orgId),
      inArray(application.candidateId, activeCandidateIds),
    ),
    columns: { id: true, jobId: true, status: true },
  })

  if (!current) {
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  }

  const isStageChange = body.status !== undefined && body.status !== current.status
  let fromLabel: string | null = null
  let toLabel: string | null = null
  let targetStage: { key: string, category: StageCategory } | null = null

  if (isStageChange) {
    // The target must be a stage this application's job actually shows — the
    // shared pipeline's, or the job's own when it has one.
    const { stages: jobStages, all } = await listJobPipelineStages(orgId, current.jobId)
    const target = jobStages.find(stage => stage.key === body.status)
    if (!target) {
      throw createError({
        statusCode: 422,
        statusMessage: `Unknown pipeline stage "${body.status}". Pick one of: ${jobStages.map(stage => stage.key).join(', ')}`,
      })
    }
    // Labels are snapshotted into the audit trail so a candidate's history still
    // reads correctly after the stage is renamed or deleted.
    fromLabel = all.find(stage => stage.key === current.status)?.name ?? null
    toLabel = target.name
    targetStage = { key: target.key, category: target.category }
  }

  let updated: {
    id: string
    candidateId: string
    jobId: string
    status: string
    score: number | null
    notes: string | null
    createdAt: Date
    updatedAt: Date
  } | undefined

  try {
    ;[updated] = await db.update(application)
      .set({ ...body, updatedAt: new Date() })
      .where(and(
        eq(application.id, id),
        eq(application.organizationId, orgId),
        inArray(application.candidateId, activeCandidateIds),
      ))
      .returning({
        id: application.id,
        candidateId: application.candidateId,
        jobId: application.jobId,
        status: application.status,
        score: application.score,
        notes: application.notes,
        createdAt: application.createdAt,
        updatedAt: application.updatedAt,
      })
  }
  catch (err) {
    // The stage was deleted between our lookup and the write. Tell the client to
    // reload its stage list rather than surfacing a database error.
    if (isStageForeignKeyViolation(err)) {
      throw createError({
        statusCode: 409,
        statusMessage: 'That pipeline stage was just removed. Reload and try again.',
      })
    }
    throw err
  }

  if (!updated) {
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  }

  // A referral follows the application it produced, so the employee who made it
  // sees the move without anyone maintaining a second status. Best-effort: a
  // stage change must not fail because a referral row could not be updated.
  if (isStageChange && targetStage) {
    try {
      await syncReferralForApplication({
        organizationId: orgId,
        applicationId: id,
        stageCategory: targetStage.category,
        stageKey: targetStage.key,
      })
    }
    catch (err) {
      logWarn('referral.stage_sync_failed', {
        org_id: orgId,
        application_id: id,
        error_message: err instanceof Error ? err.message : String(err),
      })
    }
  }

  recordActivity({
    organizationId: orgId,
    actorId: session.user.id,
    action: isStageChange ? 'status_changed' : 'updated',
    resourceType: 'application',
    resourceId: id,
    metadata: isStageChange
      ? { from: current.status, to: body.status, fromLabel, toLabel }
      : undefined,
  })

  // Track to PostHog for per-user debugging and funnel analytics
  if (isStageChange) {
    trackEvent(event, session, 'application status_changed', {
      application_id: id,
      job_id: updated.jobId,
      from_status: current.status,
      to_status: body.status,
    })

    logApiRequest(event, session, 'application.status_changed', {
      application_id: id,
      job_id: updated.jobId,
      from_status: current.status,
      to_status: body.status,
    })
  }

  return updated
})
