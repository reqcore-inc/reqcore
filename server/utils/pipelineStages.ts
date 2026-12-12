import { and, asc, eq, inArray } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import * as schema from '../database/schema'
import { job, pipelineStage } from '../database/schema'
import {
  DEFAULT_PIPELINE_STAGES,
  effectivePipelineStages,
  sortStages,
  type PipelineStage,
  type StageCategory,
} from '../../shared/pipeline-stages'

/**
 * Anything that can run Drizzle queries: the shared `db` client or a
 * transaction handle from `db.transaction(async (tx) => …)`.
 */
export type DbExecutor =
  | PostgresJsDatabase<typeof schema>
  | Parameters<Parameters<PostgresJsDatabase<typeof schema>['transaction']>[0]>[0]

export function toStage(row: typeof pipelineStage.$inferSelect): PipelineStage {
  return {
    id: row.id,
    key: row.key,
    name: row.name,
    category: row.category,
    color: row.color as PipelineStage['color'],
    displayOrder: row.displayOrder,
    isSystem: row.isSystem,
    jobId: row.jobId,
  }
}

/**
 * Insert the default six stages for an organization. Idempotent: existing keys
 * are left untouched, so calling it on an org that already has stages is a
 * no-op. Used when an organization is created and as a self-heal for any org
 * found without stages.
 *
 * Takes an explicit executor rather than the global `db` so the seed script
 * (which has its own connection) and transactions can reuse it.
 */
export async function seedDefaultPipelineStages(executor: DbExecutor, organizationId: string): Promise<void> {
  await executor
    .insert(pipelineStage)
    .values(DEFAULT_PIPELINE_STAGES.map(stage => ({
      organizationId,
      key: stage.key,
      name: stage.name,
      category: stage.category,
      color: stage.color,
      displayOrder: stage.displayOrder,
      isSystem: stage.isSystem,
    })))
    .onConflictDoNothing({ target: [pipelineStage.organizationId, pipelineStage.key] })
}

/**
 * Every stage row of an organization — the shared pipeline *and* every job's
 * own stages — in display order. This is the list to resolve any application's
 * stage key against (labels, colours, categories), since an application may
 * sit in either kind. For what a particular job offers, see
 * {@link listJobPipelineStages}.
 *
 * An organization without a single stage cannot hold applications (the
 * composite foreign key forbids it), so this is where a missing set is
 * repaired: if no shared stage comes back the defaults are seeded and re-read.
 * That covers organizations created through any path that skipped the
 * creation hook, and makes "no stages" a state the rest of the code never sees.
 */
export async function listAllPipelineStages(organizationId: string, executor: DbExecutor = db): Promise<PipelineStage[]> {
  const rows = await executor
    .select()
    .from(pipelineStage)
    .where(eq(pipelineStage.organizationId, organizationId))
    .orderBy(asc(pipelineStage.displayOrder), asc(pipelineStage.createdAt))

  if (rows.some(row => row.jobId === null)) return sortStages(rows.map(toStage))

  logWarn('pipeline_stages.missing_seeded_defaults', { organization_id: organizationId })
  await seedDefaultPipelineStages(executor, organizationId)
  const seeded = await executor
    .select()
    .from(pipelineStage)
    .where(eq(pipelineStage.organizationId, organizationId))
  return sortStages(seeded.map(toStage))
}

/**
 * The organization's shared pipeline in display order: the stages every job
 * without a pipeline of its own uses. Job-owned stages are excluded.
 */
export async function listPipelineStages(organizationId: string, executor: DbExecutor = db): Promise<PipelineStage[]> {
  const all = await listAllPipelineStages(organizationId, executor)
  return all.filter(stage => stage.jobId === null)
}

export interface JobPipeline {
  job: { id: string, hasCustomPipeline: boolean }
  /** The stages this job actually uses, in display order. */
  stages: PipelineStage[]
  /** Every stage of the organization, for labelling keys outside `stages`. */
  all: PipelineStage[]
}

/**
 * The stages a job actually uses: the shared pipeline, or — when the job has
 * its own — the shared system stages plus the job's own stages. Throws 404 for
 * a job outside the organization. Everything that moves an application of the
 * job, or validates a rule target for it, must check against this list.
 */
export async function listJobPipelineStages(organizationId: string, jobId: string, executor: DbExecutor = db): Promise<JobPipeline> {
  const [jobRow] = await executor
    .select({ id: job.id, hasCustomPipeline: job.hasCustomPipeline })
    .from(job)
    .where(and(eq(job.id, jobId), eq(job.organizationId, organizationId)))
    .limit(1)
  if (!jobRow) {
    throw createError({ statusCode: 404, statusMessage: 'Job not found' })
  }
  const all = await listAllPipelineStages(organizationId, executor)
  return { job: jobRow, stages: effectivePipelineStages(all, all, jobRow), all }
}

/** Map of stage key → stage over every stage of the organization (shared and job-owned). */
export async function pipelineStagesByKey(organizationId: string, executor: DbExecutor = db): Promise<Map<string, PipelineStage>> {
  const stages = await listAllPipelineStages(organizationId, executor)
  return new Map(stages.map(stage => [stage.key, stage]))
}

/** Map of stage key → stage over the stages one job uses (see {@link listJobPipelineStages}). */
export async function jobPipelineStagesByKey(organizationId: string, jobId: string, executor: DbExecutor = db): Promise<Map<string, PipelineStage>> {
  const { stages } = await listJobPipelineStages(organizationId, jobId, executor)
  return new Map(stages.map(stage => [stage.key, stage]))
}

/**
 * Resolve a stage key an API caller supplied for an application of `jobId`,
 * or throw 422. Every endpoint that writes `application.status` or
 * `application_rule.action` goes through this (or the map above) so an unknown
 * key — or a stage of some other job's pipeline — produces a readable error
 * instead of a foreign-key violation or a candidate stranded in a stage the
 * job never shows.
 */
export async function requireJobPipelineStage(
  organizationId: string,
  jobId: string,
  key: string,
  executor: DbExecutor = db,
): Promise<PipelineStage> {
  const stages = await jobPipelineStagesByKey(organizationId, jobId, executor)
  const stage = stages.get(key)
  if (!stage) {
    throw createError({
      statusCode: 422,
      statusMessage: `Unknown pipeline stage "${key}". Pick one of: ${[...stages.keys()].join(', ')}`,
    })
  }
  return stage
}

/**
 * Subquery of the organization's stage keys in the given categories, for use in
 * `inArray` / `notInArray` filters — e.g. "every stage that means rejected".
 * Includes job-owned stages: category semantics hold across every pipeline.
 * Keeps category semantics in SQL so counts and lists never disagree with the
 * stage configuration.
 */
export function stageKeysInCategories(organizationId: string, categories: readonly StageCategory[]) {
  return db
    .select({ key: pipelineStage.key })
    .from(pipelineStage)
    .where(and(
      eq(pipelineStage.organizationId, organizationId),
      inArray(pipelineStage.category, [...categories]),
    ))
}

/** Postgres error code for a foreign-key violation. */
const FK_VIOLATION = '23503'

/**
 * True when `err` is the composite stage foreign key rejecting a write — i.e.
 * the stage was deleted between the caller reading it and writing. Callers turn
 * this into a 409 so the client refreshes its stage list instead of showing a
 * generic failure.
 */
export function isStageForeignKeyViolation(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const e = err as { code?: string, constraint_name?: string, constraint?: string, cause?: unknown }
  const code = e.code ?? (e.cause as { code?: string } | undefined)?.code
  const constraint = e.constraint_name ?? e.constraint ?? (e.cause as { constraint_name?: string } | undefined)?.constraint_name
  return code === FK_VIOLATION && (constraint === 'application_stage_fk' || constraint === 'application_rule_stage_fk')
}
