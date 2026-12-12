/**
 * ─────────────────────────────────────────────
 * Row-level access — which jobs a member can reach
 * ─────────────────────────────────────────────
 *
 * `shared/permissions.ts` answers "may this role ever do X?". This file
 * answers "on which jobs?" and "what may they do on *that* job?". The two
 * checks are independent and both deny by default; a request must pass both.
 *
 * Sources of access to a job, all additive:
 *   1. an org-wide role (owner, admin, and — while the org's `jobVisibility`
 *      setting is `everyone` — recruiters, i.e. the `member` role);
 *   2. membership of the job's department or any department above it
 *      (`department_member`);
 *   3. direct membership of the job's hiring team (`job_member`).
 *
 * Nothing removes access below what the org role allows, so there is no
 * precedence logic: the actions a person may take on a job are the union of
 * the actions of every job-level role they hold there.
 *
 * Hiring managers and interviewers are always scoped, whatever the org
 * setting says. Small businesses never touch any of this: with no
 * departments and `everyone` visibility, every recruiter sees every job,
 * exactly as before.
 */

// ─── Job-level roles (hiring team) ─────────────────────────────────

/** Roles a person can hold on one job via its hiring team. */
export const JOB_ROLES = ['hiring_manager', 'recruiter', 'coordinator', 'interviewer'] as const
export type JobRole = (typeof JOB_ROLES)[number]

/** Roles a person can hold on a department, applied to every job in its subtree. */
export const DEPARTMENT_ROLES = ['head', 'recruiter', 'viewer'] as const
export type DepartmentRole = (typeof DEPARTMENT_ROLES)[number]

/**
 * Every job-level role a person can effectively hold, from either source.
 * Department `recruiter` resolves to job `recruiter`; `head` and `viewer`
 * exist only at department level but act per job.
 */
export type EffectiveJobRole = JobRole | 'head' | 'viewer'

// ─── Job-level actions ─────────────────────────────────────────────

/**
 * What can be done on a job. Kept deliberately coarse: a route picks one.
 *
 *   view      open the job and its applications, read documents and comments
 *   evaluate  write scorecards, comments, scores, notes
 *   schedule  interviews, booking links, candidate messaging
 *   decide    move stages, reject, hire, bulk actions, add candidates
 *   manage    edit the job, its form, rules, page, pipeline; close or delete it;
 *             shape the hiring team
 *   approve   sign off a requisition (reserved for the approval flow)
 */
export const JOB_ACTIONS = ['view', 'evaluate', 'schedule', 'decide', 'manage', 'approve'] as const
export type JobAction = (typeof JOB_ACTIONS)[number]

export const JOB_ROLE_ACTIONS: Record<EffectiveJobRole, readonly JobAction[]> = {
  recruiter: ['view', 'evaluate', 'schedule', 'decide', 'manage'],
  hiring_manager: ['view', 'evaluate', 'schedule', 'decide', 'manage'],
  coordinator: ['view', 'schedule'],
  interviewer: ['view', 'evaluate'],
  head: ['view', 'approve'],
  viewer: ['view'],
}

/** What a department role grants on each job in its subtree. */
export const DEPARTMENT_ROLE_TO_JOB_ROLE: Record<DepartmentRole, EffectiveJobRole> = {
  head: 'head',
  recruiter: 'recruiter',
  viewer: 'viewer',
}

/** Union of the actions of every role held. */
export function actionsForRoles(roles: Iterable<EffectiveJobRole>): Set<JobAction> {
  const out = new Set<JobAction>()
  for (const role of roles) {
    for (const action of JOB_ROLE_ACTIONS[role] ?? []) out.add(action)
  }
  return out
}

// ─── Org-wide reach ────────────────────────────────────────────────

/** The org-level setting: do recruiters (`member`) see every job or only assigned ones? */
export const JOB_VISIBILITY_MODES = ['everyone', 'assigned'] as const
export type JobVisibilityMode = (typeof JOB_VISIBILITY_MODES)[number]

/** Org roles that reach every job whatever the setting says. */
export const ALWAYS_ORG_WIDE_ROLES = new Set(['owner', 'admin'])

/** Org roles that are scoped whatever the setting says. */
export const ALWAYS_SCOPED_ROLES = new Set(['hiringManager', 'interviewer'])

/**
 * Whether an org role sees every job in the organisation.
 * Better Auth stores roles as a comma-separated list, so `orgRole` may hold
 * more than one; the widest wins, which is the additive rule again.
 */
export function isOrgWide(orgRole: string, jobVisibility: JobVisibilityMode): boolean {
  const held = orgRole.split(',').map(r => r.trim()).filter(Boolean)
  if (held.some(r => ALWAYS_ORG_WIDE_ROLES.has(r))) return true
  if (jobVisibility === 'everyone' && held.includes('member')) return true
  return false
}

/**
 * Actions an org-wide member holds on every job. Owners and admins get all of
 * them, including `approve`; a recruiter seeing all jobs under `everyone`
 * works them as a recruiter, which is what they did before this layer existed.
 */
export function orgWideActions(orgRole: string): Set<JobAction> {
  const held = orgRole.split(',').map(r => r.trim())
  if (held.some(r => ALWAYS_ORG_WIDE_ROLES.has(r))) return new Set(JOB_ACTIONS)
  return actionsForRoles(['recruiter'])
}

/**
 * Whether a person may browse the talent bank (candidates across every job
 * they can see, not just through an application). Anyone who recruits for the
 * org, a department, or a job qualifies; hiring managers and panellists reach
 * a candidate only through an application on one of their jobs.
 */
export function canBrowseTalentBank(input: {
  orgWide: boolean
  orgRole: string
  departmentRoles: Iterable<DepartmentRole>
  jobRoles: Iterable<JobRole>
}): boolean {
  if (input.orgWide) return true
  const held = input.orgRole.split(',').map(r => r.trim())
  if (held.some(r => ALWAYS_ORG_WIDE_ROLES.has(r)) || held.includes('member')) {
    for (const r of input.departmentRoles) if (r === 'recruiter') return true
    for (const r of input.jobRoles) if (r === 'recruiter') return true
  }
  return false
}

// ─── Department tree helpers ───────────────────────────────────────

/** Materialised path of a department: `/{ancestorId}/.../{id}/`. */
export function departmentPath(parentPath: string | null | undefined, id: string): string {
  return `${parentPath ?? '/'}${id}/`
}

/** Whether `path` is `ancestorPath` itself or lies beneath it. */
export function isWithinPath(path: string, ancestorPath: string): boolean {
  return path.startsWith(ancestorPath)
}

export const DEPARTMENT_NAME_MAX_LENGTH = 120
/** Depth cap keeps the path column and the UI tree sane. Six levels covers
 *  group → company → division → department → team → sub-team. */
export const DEPARTMENT_MAX_DEPTH = 6
