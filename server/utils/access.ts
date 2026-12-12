import type { H3Event } from 'h3'
import { and, eq, exists, inArray, like, or, sql, type SQL } from 'drizzle-orm'
import {
  application,
  candidate,
  department,
  departmentMember,
  interview,
  interviewScorecard,
  applicationReview,
  job,
  jobMember,
  member,
  orgSettings,
} from '../database/schema'
import {
  DEPARTMENT_ROLE_TO_JOB_ROLE,
  actionsForRoles,
  canBrowseTalentBank,
  isOrgWide,
  orgWideActions,
  type DepartmentRole,
  type EffectiveJobRole,
  type JobAction,
  type JobRole,
  type JobVisibilityMode,
} from '~~/shared/access'

/**
 * ─────────────────────────────────────────────────────────────────────
 * Access context — everything needed to decide which rows a member reaches
 * ─────────────────────────────────────────────────────────────────────
 *
 * Built once per request (cached on the event) from the member's org role,
 * the org's `jobVisibility` setting, and the member's department and
 * hiring-team grants. Grants are few per person, so they are loaded into
 * memory and turned into SQL conditions from there rather than joined on
 * every query.
 *
 * Consumers:
 *   - list routes compose `jobScopeCondition()` / `applicationScopeCondition()`
 *     / `candidateScopeCondition()` into their WHERE clause;
 *   - detail routes call `requireJobAccess()` and friends
 *     (server/utils/requireJobAccess.ts), which use `jobActionsFor()`.
 */

export interface DepartmentGrant {
  departmentId: string
  path: string
  role: DepartmentRole
}

export interface JobGrant {
  jobId: string
  role: JobRole
}

export interface AccessContext {
  userId: string
  email: string
  organizationId: string
  /** Better Auth role string; may be comma-separated. */
  orgRole: string
  jobVisibility: JobVisibilityMode
  /** True when every job in the org is reachable; grants are then irrelevant. */
  orgWide: boolean
  departmentGrants: DepartmentGrant[]
  jobGrants: JobGrant[]
  /** Whether candidates are reachable outside an application on a visible job. */
  talentBank: boolean
}

type SessionLike = {
  user: { id: string, email: string }
  session: { activeOrganizationId: string }
}

/**
 * Resolve (and cache on the event) the access context for the session's
 * member in the active organization.
 */
export async function getAccessContext(event: H3Event, session: SessionLike): Promise<AccessContext> {
  const ctxStore = event.context as { accessContext?: AccessContext }
  if (ctxStore.accessContext && ctxStore.accessContext.userId === session.user.id) {
    return ctxStore.accessContext
  }
  const built = await buildAccessContext({
    userId: session.user.id,
    email: session.user.email,
    organizationId: session.session.activeOrganizationId,
  })
  ctxStore.accessContext = built
  return built
}

/** Same as getAccessContext() without the event cache — for cron and tests. */
export async function buildAccessContext(input: {
  userId: string
  email: string
  organizationId: string
}): Promise<AccessContext> {
  const { userId, email, organizationId } = input

  const [membership, settings] = await Promise.all([
    db.query.member.findFirst({
      where: and(eq(member.userId, userId), eq(member.organizationId, organizationId)),
      columns: { role: true },
    }),
    db.query.orgSettings.findFirst({
      where: eq(orgSettings.organizationId, organizationId),
      columns: { jobVisibility: true },
    }),
  ])

  if (!membership) {
    throw createError({ statusCode: 403, statusMessage: 'Not a member of this organization' })
  }

  const orgRole = membership.role
  const jobVisibility: JobVisibilityMode = settings?.jobVisibility ?? 'everyone'
  const orgWide = isOrgWide(orgRole, jobVisibility)

  let departmentGrants: DepartmentGrant[] = []
  let jobGrants: JobGrant[] = []

  if (!orgWide) {
    const [deptRows, jobRows] = await Promise.all([
      db
        .select({ departmentId: departmentMember.departmentId, path: department.path, role: departmentMember.role })
        .from(departmentMember)
        .innerJoin(department, eq(department.id, departmentMember.departmentId))
        .where(and(eq(departmentMember.userId, userId), eq(departmentMember.organizationId, organizationId))),
      db
        .select({ jobId: jobMember.jobId, role: jobMember.role })
        .from(jobMember)
        .where(and(eq(jobMember.userId, userId), eq(jobMember.organizationId, organizationId))),
    ])
    departmentGrants = deptRows
    jobGrants = jobRows
  }

  return {
    userId,
    email,
    organizationId,
    orgRole,
    jobVisibility,
    orgWide,
    departmentGrants,
    jobGrants,
    talentBank: canBrowseTalentBank({
      orgWide,
      orgRole,
      departmentRoles: departmentGrants.map(g => g.role),
      jobRoles: jobGrants.map(g => g.role),
    }),
  }
}

// ─── Subqueries ────────────────────────────────────────────────────

/** Always-false condition for a member with no grants at all. */
const NOTHING: SQL = sql`false`

/**
 * Jobs the member reaches in full (every application), i.e. through a
 * department grant or a hiring-team role other than `interviewer`.
 * Returns null when there are no such grants.
 */
function fullJobsSubquery(ctx: AccessContext) {
  const conds: SQL[] = []
  const jobIds = ctx.jobGrants.filter(g => g.role !== 'interviewer').map(g => g.jobId)
  if (jobIds.length) conds.push(inArray(job.id, jobIds))
  const paths = ctx.departmentGrants.map(g => g.path)
  if (paths.length) {
    conds.push(inArray(
      job.departmentId,
      db.select({ id: department.id }).from(department).where(and(
        eq(department.organizationId, ctx.organizationId),
        or(...paths.map(p => like(department.path, `${p}%`))),
      )),
    ))
  }
  if (!conds.length) return null
  return db.select({ id: job.id }).from(job).where(and(
    eq(job.organizationId, ctx.organizationId),
    or(...conds),
  ))
}

/** Job ids where the member's only standing is `interviewer`. */
function interviewerJobIds(ctx: AccessContext): string[] {
  return ctx.jobGrants.filter(g => g.role === 'interviewer').map(g => g.jobId)
}

/**
 * "Sits on a panel for this application": created the interview, is listed
 * among its interviewer emails, or holds a scorecard row on it.
 */
export function panelMembershipCondition(ctx: AccessContext, applicationIdColumn: SQL | typeof application.id = application.id): SQL {
  const emailJson = JSON.stringify([ctx.email.toLowerCase()])
  // A grants reviewer sits on the application's review panel instead: no
  // interview exists, the application itself is what they score.
  const onReviewPanel = exists(
    db.select({ one: sql`1` }).from(applicationReview).where(and(
      eq(applicationReview.organizationId, ctx.organizationId),
      eq(applicationReview.applicationId, applicationIdColumn as typeof application.id),
      eq(applicationReview.userId, ctx.userId),
    )),
  )
  return or(onReviewPanel, exists(
    db.select({ one: sql`1` }).from(interview).where(and(
      eq(interview.organizationId, ctx.organizationId),
      eq(interview.applicationId, applicationIdColumn as typeof application.id),
      or(
        eq(interview.createdById, ctx.userId),
        sql`lower(${interview.interviewers}::text)::jsonb @> ${emailJson}::jsonb`,
        exists(
          db.select({ one: sql`1` }).from(interviewScorecard).where(and(
            eq(interviewScorecard.interviewId, interview.id),
            eq(interviewScorecard.userId, ctx.userId),
          )),
        ),
      ),
    )),
  ))!
}

/**
 * Condition on `job.id` restricting rows to jobs the member can open at all.
 * `undefined` means unrestricted (org-wide). Compose with `and(...)`.
 */
export function jobScopeCondition(ctx: AccessContext): SQL | undefined {
  if (ctx.orgWide) return undefined
  const conds: SQL[] = []
  const full = fullJobsSubquery(ctx)
  if (full) conds.push(inArray(job.id, full))
  const panelJobs = interviewerJobIds(ctx)
  if (panelJobs.length) conds.push(inArray(job.id, panelJobs))
  if (!conds.length) return NOTHING
  return or(...conds)
}

/**
 * Condition on `application` rows: every application on a fully visible job,
 * plus — on jobs where the member is only an interviewer — the applications
 * they actually sit on a panel for.
 */
export function applicationScopeCondition(ctx: AccessContext): SQL | undefined {
  if (ctx.orgWide) return undefined
  const conds: SQL[] = []
  const full = fullJobsSubquery(ctx)
  if (full) conds.push(inArray(application.jobId, full))
  const panelJobs = interviewerJobIds(ctx)
  if (panelJobs.length) {
    conds.push(and(inArray(application.jobId, panelJobs), panelMembershipCondition(ctx))!)
  }
  if (!conds.length) return NOTHING
  return or(...conds)
}

/**
 * Condition on `candidate` rows. Recruiters browse the talent bank; everyone
 * else reaches a candidate only through a visible application.
 */
export function candidateScopeCondition(ctx: AccessContext): SQL | undefined {
  if (ctx.orgWide || ctx.talentBank) return undefined
  const appScope = applicationScopeCondition(ctx)
  if (appScope === NOTHING) return NOTHING
  return inArray(
    candidate.id,
    db.select({ id: application.candidateId }).from(application).where(and(
      eq(application.organizationId, ctx.organizationId),
      appScope,
    )),
  )
}

/** Subquery of visible job ids, for routes that filter other tables by job. */
export function visibleJobIdsSubquery(ctx: AccessContext) {
  return db.select({ id: job.id }).from(job).where(and(
    eq(job.organizationId, ctx.organizationId),
    jobScopeCondition(ctx),
  ))
}

/** Subquery of visible application ids, for routes keyed on application. */
export function visibleApplicationIdsSubquery(ctx: AccessContext) {
  return db.select({ id: application.id }).from(application).where(and(
    eq(application.organizationId, ctx.organizationId),
    applicationScopeCondition(ctx),
  ))
}

// ─── Per-job resolution ────────────────────────────────────────────

/**
 * Every job-level role the member holds on one job, from both grant tables.
 * Empty when the job is out of reach. Org-wide members are not routed here.
 */
export async function jobRolesFor(
  ctx: AccessContext,
  jobRow: { id: string, departmentId: string | null },
): Promise<EffectiveJobRole[]> {
  const roles: EffectiveJobRole[] = ctx.jobGrants.filter(g => g.jobId === jobRow.id).map(g => g.role)
  if (jobRow.departmentId && ctx.departmentGrants.length) {
    const dept = await db.query.department.findFirst({
      where: eq(department.id, jobRow.departmentId),
      columns: { path: true },
    })
    if (dept) {
      for (const grant of ctx.departmentGrants) {
        if (dept.path.startsWith(grant.path)) roles.push(DEPARTMENT_ROLE_TO_JOB_ROLE[grant.role])
      }
    }
  }
  return roles
}

/** The actions the member may take on one job. Empty set = cannot see it. */
export async function jobActionsFor(
  ctx: AccessContext,
  jobRow: { id: string, departmentId: string | null },
): Promise<{ actions: Set<JobAction>, roles: EffectiveJobRole[] }> {
  if (ctx.orgWide) return { actions: orgWideActions(ctx.orgRole), roles: [] }
  const roles = await jobRolesFor(ctx, jobRow)
  return { actions: actionsForRoles(roles), roles }
}
