import type { H3Event } from 'h3'
import { and, eq } from 'drizzle-orm'
import { application, candidate, job } from '../database/schema'
import type { JobAction } from '~~/shared/access'
import { getAccessContext, jobActionsFor, panelMembershipCondition, applicationScopeCondition, type AccessContext } from './access'

/**
 * ─────────────────────────────────────────────────────────────────────
 * Row-level gates — the second check on every job-scoped route
 * ─────────────────────────────────────────────────────────────────────
 *
 * `requirePermission()` decides whether the role may ever perform an action;
 * these decide whether the member reaches *this* job, application or
 * candidate, and what they may do on it (shared/access.ts). Call both:
 *
 * ```ts
 * const session = await requirePermission(event, { application: ['update'] })
 * const { job } = await requireApplicationAccess(event, session, applicationId, 'decide')
 * ```
 *
 * A job the member cannot see answers 404, not 403, so ids do not leak.
 * A visible job without the action answers 403.
 *
 * tests/unit/route-access-guard.test.ts fails the build when a route that
 * takes a job or application id skips these.
 */

type SessionLike = {
  user: { id: string, email: string }
  session: { activeOrganizationId: string }
}

export interface JobAccess {
  ctx: AccessContext
  job: { id: string, organizationId: string, departmentId: string | null, title: string, status: string }
  actions: Set<JobAction>
}

function notFound(what: string): never {
  throw createError({ statusCode: 404, statusMessage: `${what} not found` })
}

function forbidden(): never {
  throw createError({ statusCode: 403, statusMessage: 'Forbidden: no access to this job' })
}

export async function requireJobAccess(
  event: H3Event,
  session: SessionLike,
  jobId: string,
  action: JobAction,
): Promise<JobAccess> {
  const ctx = await getAccessContext(event, session)
  const row = await db.query.job.findFirst({
    where: and(eq(job.id, jobId), eq(job.organizationId, ctx.organizationId)),
    columns: { id: true, organizationId: true, departmentId: true, title: true, status: true },
  })
  if (!row) notFound('Job')

  const { actions } = await jobActionsFor(ctx, row)
  if (!actions.has('view')) notFound('Job')
  if (!actions.has(action)) forbidden()

  return { ctx, job: row, actions }
}

export interface ApplicationAccess extends JobAccess {
  application: { id: string, jobId: string, candidateId: string, status: string }
}

export async function requireApplicationAccess(
  event: H3Event,
  session: SessionLike,
  applicationId: string,
  action: JobAction,
): Promise<ApplicationAccess> {
  const ctx = await getAccessContext(event, session)
  const row = await db.query.application.findFirst({
    where: and(eq(application.id, applicationId), eq(application.organizationId, ctx.organizationId)),
    columns: { id: true, jobId: true, candidateId: true, status: true },
  })
  if (!row) notFound('Application')

  const jobRow = await db.query.job.findFirst({
    where: eq(job.id, row.jobId),
    columns: { id: true, organizationId: true, departmentId: true, title: true, status: true },
  })
  if (!jobRow) notFound('Application')

  const { actions, roles } = await jobActionsFor(ctx, jobRow)
  if (!actions.has('view')) notFound('Application')

  // A panellist reaches only the applications they interview for. Anyone who
  // also holds a wider role on the job has already earned the whole pipeline.
  const panelOnly = !ctx.orgWide && roles.length > 0 && roles.every(r => r === 'interviewer')
  if (panelOnly) {
    const onPanel = await db.query.application.findFirst({
      where: and(eq(application.id, row.id), panelMembershipCondition(ctx)),
      columns: { id: true },
    })
    if (!onPanel) notFound('Application')
  }

  if (!actions.has(action)) forbidden()

  return { ctx, job: jobRow, application: row, actions }
}

export interface CandidateAccess {
  ctx: AccessContext
  candidate: { id: string }
}

/**
 * A candidate is reachable by anyone who may browse the talent bank, or
 * through at least one visible application. `update` additionally needs
 * `decide` on one of those applications' jobs.
 */
export async function requireCandidateAccess(
  event: H3Event,
  session: SessionLike,
  candidateId: string,
  action: 'view' | 'update',
): Promise<CandidateAccess> {
  const ctx = await getAccessContext(event, session)
  const row = await db.query.candidate.findFirst({
    where: and(eq(candidate.id, candidateId), eq(candidate.organizationId, ctx.organizationId)),
    columns: { id: true },
  })
  if (!row) notFound('Candidate')

  if (ctx.orgWide || ctx.talentBank) return { ctx, candidate: row }

  const scope = applicationScopeCondition(ctx)
  const visibleApps = await db
    .select({ id: application.id, jobId: application.jobId })
    .from(application)
    .where(and(
      eq(application.organizationId, ctx.organizationId),
      eq(application.candidateId, row.id),
      scope,
    ))
  if (!visibleApps.length) notFound('Candidate')

  if (action === 'update') {
    let allowed = false
    for (const app of visibleApps) {
      const jobRow = await db.query.job.findFirst({
        where: eq(job.id, app.jobId),
        columns: { id: true, departmentId: true },
      })
      if (!jobRow) continue
      const { actions } = await jobActionsFor(ctx, jobRow)
      if (actions.has('decide')) { allowed = true; break }
    }
    if (!allowed) forbidden()
  }

  return { ctx, candidate: row }
}
