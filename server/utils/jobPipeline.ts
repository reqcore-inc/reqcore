import { and, eq, sql } from 'drizzle-orm'
import { activityLog, application, applicationRule, job, pipelineStage } from '../database/schema'
import { listAllPipelineStages, toStage, type DbExecutor } from './pipelineStages'
import {
  INITIAL_STAGE_KEY,
  effectivePipelineStages,
  sortStages,
  uniqueStageKey,
  type PipelineStage,
  type StageCategory,
} from '~~/shared/pipeline-stages'

/**
 * ─────────────────────────────────────────────
 * A job's own pipeline
 * ─────────────────────────────────────────────
 *
 * Every job starts on the organization's shared pipeline. Giving a job its own
 * copies the shared custom stages into job-owned rows and moves the job's
 * applications (and rules) onto the copies, so nothing about the job looks
 * different the moment after — but from then on the shared pipeline page no
 * longer touches it, and its stages are edited from the job. Resetting does
 * the reverse: applications go back to the shared stage of the same name (or
 * the closest thing), the copies are deleted, and the job follows the shared
 * pipeline again.
 *
 * Both run in one transaction under the per-organization stage lock, like
 * every other stage write, and every application moved gets a system-actor
 * `status_changed` entry so its timeline explains the move.
 */

const ACTIVITY_INSERT_CHUNK = 500

type MoveReason = 'stage_deleted' | 'pipeline_customized' | 'pipeline_reset'

/**
 * Move every application in `from` to `to` (optionally only one job's), writing
 * one audit entry per application. Returns how many moved.
 */
export async function moveApplicationsBetweenStages(tx: DbExecutor, params: {
  organizationId: string
  jobId?: string
  from: Pick<PipelineStage, 'key' | 'name'>
  to: Pick<PipelineStage, 'key' | 'name'>
  reason: MoveReason
  actorId: string
}): Promise<number> {
  const moved = await tx
    .update(application)
    .set({ status: params.to.key, updatedAt: new Date() })
    .where(and(
      eq(application.organizationId, params.organizationId),
      eq(application.status, params.from.key),
      ...(params.jobId ? [eq(application.jobId, params.jobId)] : []),
    ))
    .returning({ id: application.id })

  for (let i = 0; i < moved.length; i += ACTIVITY_INSERT_CHUNK) {
    const chunk = moved.slice(i, i + ACTIVITY_INSERT_CHUNK)
    await tx.insert(activityLog).values(chunk.map(row => ({
      organizationId: params.organizationId,
      // System actor: an admin reshaped the pipeline, they did not review each candidate.
      actorId: null,
      action: 'status_changed' as const,
      resourceType: 'application',
      resourceId: row.id,
      metadata: {
        from: params.from.key,
        to: params.to.key,
        fromLabel: params.from.name,
        toLabel: params.to.name,
        reason: params.reason,
        changedBy: params.actorId,
      },
    })))
  }

  return moved.length
}

/**
 * Point every rule targeting `from` at `to` instead. A rule that would now
 * "move to the inbox" is pointless, so it is disabled rather than left to do
 * nothing. Returns how many rules changed.
 */
export async function repointRules(tx: DbExecutor, params: {
  organizationId: string
  jobId?: string
  from: Pick<PipelineStage, 'key'>
  to: Pick<PipelineStage, 'key'>
}): Promise<number> {
  const rules = await tx
    .update(applicationRule)
    .set({
      action: params.to.key,
      ...(params.to.key === INITIAL_STAGE_KEY && { enabled: false }),
      updatedAt: new Date(),
    })
    .where(and(
      eq(applicationRule.organizationId, params.organizationId),
      eq(applicationRule.action, params.from.key),
      ...(params.jobId ? [eq(applicationRule.jobId, params.jobId)] : []),
    ))
    .returning({ id: applicationRule.id })
  return rules.length
}

export interface PipelineMove {
  from: Pick<PipelineStage, 'key' | 'name'>
  to: Pick<PipelineStage, 'key' | 'name'>
  movedApplications: number
  updatedRules: number
}

export interface JobPipelineChange {
  /** False when the job was already in the requested state (nothing changed). */
  changed: boolean
  moves: PipelineMove[]
  stages: PipelineStage[]
}

async function loadJob(tx: DbExecutor, organizationId: string, jobId: string) {
  const [row] = await tx
    .select({ id: job.id, hasCustomPipeline: job.hasCustomPipeline })
    .from(job)
    .where(and(eq(job.id, jobId), eq(job.organizationId, organizationId)))
    .limit(1)
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Job not found' })
  return row
}

/**
 * Give a job its own pipeline: copy the shared custom stages into job-owned
 * rows and move the job's applications and rules onto the copies.
 *
 * Copies take their key from the original's key (`interview` → `interview-2`)
 * rather than its name, so the interview-scheduling automation keeps working
 * on the copy however the stage has been renamed; see `findInterviewStage`.
 */
export async function customizeJobPipeline(organizationId: string, jobId: string, actorId: string): Promise<JobPipelineChange> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`pipeline-stages:${organizationId}`}))`)

    const jobRow = await loadJob(tx, organizationId, jobId)
    const all = await listAllPipelineStages(organizationId, tx)
    if (jobRow.hasCustomPipeline) {
      return { changed: false, moves: [], stages: effectivePipelineStages(all, all, jobRow) }
    }

    const sources = all.filter(stage => stage.jobId === null && !stage.isSystem)
    const taken = new Set(all.map(stage => stage.key))
    const moves: PipelineMove[] = []

    for (const source of sources) {
      const key = uniqueStageKey(source.key, taken)
      taken.add(key)
      const [row] = await tx
        .insert(pipelineStage)
        .values({
          organizationId,
          jobId,
          key,
          name: source.name,
          category: source.category,
          color: source.color,
          displayOrder: source.displayOrder,
          isSystem: false,
        })
        .returning()
      if (!row) throw createError({ statusCode: 500, statusMessage: 'Failed to copy stage' })
      const copy = toStage(row)

      const movedApplications = await moveApplicationsBetweenStages(tx, {
        organizationId, jobId, from: source, to: copy, reason: 'pipeline_customized', actorId,
      })
      const updatedRules = await repointRules(tx, { organizationId, jobId, from: source, to: copy })
      moves.push({ from: source, to: copy, movedApplications, updatedRules })
    }

    await tx.update(job)
      .set({ hasCustomPipeline: true, updatedAt: new Date() })
      .where(and(eq(job.id, jobId), eq(job.organizationId, organizationId)))

    const after = await listAllPipelineStages(organizationId, tx)
    return { changed: true, moves, stages: effectivePipelineStages(after, after, { id: jobId, hasCustomPipeline: true }) }
  })
}

/** Where an application of a job-owned stage lands when the job goes back to the shared pipeline. */
export function resetTargetFor(own: PipelineStage, shared: readonly PipelineStage[]): PipelineStage {
  const name = own.name.trim().toLowerCase()
  const sameName = (stage: PipelineStage) => stage.name.trim().toLowerCase() === name
  const systemFallback: Record<StageCategory, string> = {
    new: INITIAL_STAGE_KEY,
    in_progress: INITIAL_STAGE_KEY,
    hired: 'hired',
    rejected: 'rejected',
  }
  const sorted = sortStages(shared)
  return sorted.find(stage => sameName(stage) && stage.category === own.category)
    ?? sorted.find(sameName)
    ?? sorted.find(stage => stage.category === own.category && !stage.isSystem)
    ?? sorted.find(stage => stage.key === systemFallback[own.category])
    ?? sorted[0]!
}

/**
 * Put a job back on the shared pipeline. Each job-owned stage's applications
 * and rules move to the shared stage with the same name (same type preferred),
 * else the first shared stage of the same type, else the system stage for that
 * type (the inbox for in-progress stages); then the job-owned rows are deleted.
 */
export async function resetJobPipeline(organizationId: string, jobId: string, actorId: string): Promise<JobPipelineChange> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`pipeline-stages:${organizationId}`}))`)

    const jobRow = await loadJob(tx, organizationId, jobId)
    const all = await listAllPipelineStages(organizationId, tx)
    const shared = all.filter(stage => stage.jobId === null)
    const own = all.filter(stage => stage.jobId === jobId)

    if (!jobRow.hasCustomPipeline && own.length === 0) {
      return { changed: false, moves: [], stages: effectivePipelineStages(all, all, jobRow) }
    }

    const moves: PipelineMove[] = []
    for (const stage of own) {
      const target = resetTargetFor(stage, shared)
      const movedApplications = await moveApplicationsBetweenStages(tx, {
        organizationId, jobId, from: stage, to: target, reason: 'pipeline_reset', actorId,
      })
      const updatedRules = await repointRules(tx, { organizationId, jobId, from: stage, to: target })
      moves.push({ from: stage, to: target, movedApplications, updatedRules })
    }

    await tx.delete(pipelineStage)
      .where(and(eq(pipelineStage.organizationId, organizationId), eq(pipelineStage.jobId, jobId)))

    await tx.update(job)
      .set({ hasCustomPipeline: false, updatedAt: new Date() })
      .where(and(eq(job.id, jobId), eq(job.organizationId, organizationId)))

    return { changed: true, moves, stages: effectivePipelineStages(shared, shared, null) }
  })
}
