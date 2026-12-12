import { and, eq } from 'drizzle-orm'
import { application } from '../database/schema'
import { listJobPipelineStages } from './pipelineStages'
import { syncReferralForApplication } from './referrals'
import { findInterviewStage } from '~~/shared/pipeline-stages'

export interface InterviewStageAdvance {
  fromStatus: string
  toStatus: string
  fromLabel: string | null
  toLabel: string
}

/**
 * Scheduling an interview advances the candidate into the job's "interview"
 * stage, when that stage still exists and the candidate is earlier in the
 * pipeline than it. Done server-side so the move is guaranteed once the
 * interview exists, regardless of how the client leaves the scheduling flow —
 * and regardless of whether a recruiter picked the time or the candidate
 * booked it from a self-service link.
 *
 * Candidates already at or past the interview stage (later rounds, offer) are
 * left where they are; a pipeline without the stage gets no automation.
 * Returns the move that happened, or null when nothing changed. The caller
 * owns product analytics; the audit log and referral sync happen here.
 */
export async function advanceApplicationToInterviewStage(params: {
  organizationId: string
  application: { id: string, jobId: string, status: string }
  /** Null when the move was triggered by the candidate, not a recruiter. */
  actorId: string | null
}): Promise<InterviewStageAdvance | null> {
  const { organizationId: orgId, application: app } = params
  const { stages } = await listJobPipelineStages(orgId, app.jobId)
  const interviewStage = findInterviewStage(stages)
  const interviewIndex = interviewStage ? stages.indexOf(interviewStage) : -1
  const currentIndex = stages.findIndex(stage => stage.key === app.status)
  if (!interviewStage || currentIndex === -1 || currentIndex >= interviewIndex) return null

  const moved = await db.update(application)
    .set({ status: interviewStage.key, updatedAt: new Date() })
    .where(and(
      eq(application.id, app.id),
      eq(application.organizationId, orgId),
      // Guard against a concurrent manual move between our read and write.
      eq(application.status, app.status),
    ))
    .returning({ id: application.id })
  if (moved.length === 0) return null

  const advance: InterviewStageAdvance = {
    fromStatus: app.status,
    toStatus: interviewStage.key,
    fromLabel: stages[currentIndex]?.name ?? null,
    toLabel: interviewStage.name,
  }

  recordActivity({
    organizationId: orgId,
    actorId: params.actorId,
    action: 'status_changed',
    resourceType: 'application',
    resourceId: app.id,
    metadata: {
      from: advance.fromStatus,
      to: advance.toStatus,
      fromLabel: advance.fromLabel,
      toLabel: advance.toLabel,
      reason: 'interview_scheduled',
    },
  })

  // Keep a referring employee's view in step with the move the scheduling
  // just made on their behalf. "They're interviewing" is the one update
  // referrers ask for, and it happens here rather than in the stage
  // endpoint because this path never goes through it.
  try {
    await syncReferralForApplication({
      organizationId: orgId,
      applicationId: app.id,
      stageCategory: interviewStage.category,
      stageKey: interviewStage.key,
    })
  }
  catch (err) {
    logWarn('referral.stage_sync_failed', {
      org_id: orgId,
      application_id: app.id,
      error_message: err instanceof Error ? err.message : String(err),
    })
  }

  return advance
}
