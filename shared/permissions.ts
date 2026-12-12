/**
 * ─────────────────────────────────────────────
 * Centralized Access Control — single source of truth
 * ─────────────────────────────────────────────
 *
 * This file defines EVERY permission in the system.  It is imported by
 * both the server (auth.ts) and the client (auth-client.ts) so roles
 * and statements are always in sync.
 *
 * Design principles:
 *   • Deny by default — if a permission isn't listed here, it's denied.
 *   • Five built-in roles only (owner / admin / member / hiringManager /
 *     interviewer) — no per-organization custom roles. Which *rows* a role can
 *     reach (jobs, departments) is a separate, additive layer in
 *     `shared/access.ts`; this file only says what a role may ever do.
 *   • Import from `better-auth/plugins/access` to keep bundle small.
 *   • Merge with `defaultStatements` so Better Auth's own org/member/invitation
 *     permissions are preserved alongside our ATS-specific ones.
 */

import { createAccessControl } from 'better-auth/plugins/access'
import {
  defaultStatements,
  adminAc,
  memberAc,
  ownerAc,
} from 'better-auth/plugins/organization/access'

// ─── ATS-specific resource → action map ────────────────────────────
// Every resource the app manages is declared here with its allowed actions.
// `as const` is mandatory for TypeScript inference.

const atsStatements = {
  organization: ['read', 'update', 'delete'],
  job: ['create', 'read', 'update', 'delete'],
  candidate: ['create', 'read', 'update', 'delete'],
  application: ['create', 'read', 'update', 'delete'],
  document: ['create', 'read', 'update', 'delete'],
  comment: ['create', 'read', 'update', 'delete'],
  interview: ['create', 'read', 'update', 'delete'],
  emailTemplate: ['create', 'read', 'update', 'delete'],
  candidateMessage: ['create', 'read', 'update'],
  activityLog: ['read'],
  scoring: ['create', 'read', 'update', 'delete'],
  aiConfig: ['create', 'read', 'update', 'delete'],
  sourceTracking: ['create', 'read', 'update', 'delete'],
  pipelineStage: ['create', 'read', 'update', 'delete'],
  referral: ['create', 'read', 'update', 'delete'],
  // Interview scorecard *templates* — the rubric the org interviews against.
  // Filling one in is not gated here: that is `interview: ['update']` plus the
  // scorecard being your own (see server/utils/scorecards.ts).
  scorecard: ['create', 'read', 'update', 'delete'],
  // Departments — the organisational tree jobs hang off. Reading the tree is
  // universal (every member needs it to filter the job list). Adding one is
  // part of posting a job (the job form's department field creates on type),
  // so recruiters may `create`; nesting, renaming, moving, deleting and
  // membership stay with owners and admins.
  department: ['create', 'read', 'update', 'delete'],
  // Awards — what follows the decision: agreement, payment schedule, reports,
  // closeout (see shared/awards.ts). Which awards a member reaches follows the
  // job, through requireApplicationAccess; this only says what a role may do.
  award: ['create', 'read', 'update', 'delete'],
} as const

// ─── Merged statement (Better Auth defaults + ATS resources) ───────
export const statements = {
  ...defaultStatements,
  ...atsStatements,
} as const

// ─── Access Controller ─────────────────────────────────────────────
export const ac = createAccessControl(statements)

// ─── Role definitions ──────────────────────────────────────────────
//
// owner          — org creator.  EVERYTHING including delete org / billing.
// admin          — people ops / TA leads.  Full CRUD on ATS resources, invites.
// member         — recruiters.  Work the pipeline; org settings stay with admins.
// hiringManager  — owns the decision on the roles they are assigned to. Never
//                  sees the whole org: reach is decided by shared/access.ts.
// interviewer    — sits on a panel. Reads the candidates they interview, writes
//                  their own scorecard. Never sees the whole org either.
//
// The key `member` is kept for the recruiter role because it is Better Auth's
// default for invitations and the column default; the UI labels it "Recruiter".

export const owner = ac.newRole({
  ...ownerAc.statements,
  organization: ['read', 'update', 'delete'],
  job: ['create', 'read', 'update', 'delete'],
  candidate: ['create', 'read', 'update', 'delete'],
  application: ['create', 'read', 'update', 'delete'],
  document: ['create', 'read', 'update', 'delete'],
  comment: ['create', 'read', 'update', 'delete'],
  interview: ['create', 'read', 'update', 'delete'],
  emailTemplate: ['create', 'read', 'update', 'delete'],
  candidateMessage: ['create', 'read', 'update'],
  activityLog: ['read'],
  scoring: ['create', 'read', 'update', 'delete'],
  aiConfig: ['create', 'read', 'update', 'delete'],
  sourceTracking: ['create', 'read', 'update', 'delete'],
  pipelineStage: ['create', 'read', 'update', 'delete'],
  referral: ['create', 'read', 'update', 'delete'],
  scorecard: ['create', 'read', 'update', 'delete'],
  department: ['create', 'read', 'update', 'delete'],
  award: ['create', 'read', 'update', 'delete'],
})

export const admin = ac.newRole({
  ...adminAc.statements,
  organization: ['read', 'update', 'delete'],
  job: ['create', 'read', 'update', 'delete'],
  candidate: ['create', 'read', 'update', 'delete'],
  application: ['create', 'read', 'update', 'delete'],
  document: ['create', 'read', 'update', 'delete'],
  comment: ['create', 'read', 'update', 'delete'],
  interview: ['create', 'read', 'update', 'delete'],
  emailTemplate: ['create', 'read', 'update', 'delete'],
  candidateMessage: ['create', 'read', 'update'],
  activityLog: ['read'],
  scoring: ['create', 'read', 'update', 'delete'],
  aiConfig: ['create', 'read', 'update', 'delete'],
  sourceTracking: ['create', 'read', 'update', 'delete'],
  pipelineStage: ['create', 'read', 'update', 'delete'],
  referral: ['create', 'read', 'update', 'delete'],
  scorecard: ['create', 'read', 'update', 'delete'],
  department: ['create', 'read', 'update', 'delete'],
  award: ['create', 'read', 'update', 'delete'],
})

export const member = ac.newRole({
  ...memberAc.statements,
  organization: ['read'],
  job: ['read'],
  candidate: ['create', 'read', 'update'],
  application: ['create', 'read', 'update'],
  document: ['create', 'read'],
  // update/delete are author-scoped in server/api/comments/[id].{patch,delete}.ts
  comment: ['create', 'read', 'update', 'delete'],
  interview: ['create', 'read', 'update'],
  emailTemplate: ['create', 'read', 'update'],
  candidateMessage: ['create', 'read', 'update'],
  activityLog: ['read'],
  scoring: ['create', 'read'],
  aiConfig: ['read'],
  sourceTracking: ['read'],
  // Every member reads the pipeline; only admins/owners reshape it.
  pipelineStage: ['read'],
  // Recruiters work the referral queue; enrolling employees, editing the
  // programme, and marking a bonus paid stay with admins and owners.
  referral: ['read'],
  // Recruiters interview, so they read the rubric and fill in their own
  // scorecard — that is guarded per-row, not by role. Authoring the rubric the
  // whole company is measured against stays an admin decision.
  scorecard: ['read'],
  // A recruiter adds the department a role belongs to straight from the job
  // form; reshaping the tree under Settings → Departments needs `update`.
  department: ['create', 'read'],
  // Recruiters and programme officers run awards day to day; deleting one (only
  // possible before anything was sent or paid) stays with admins.
  award: ['create', 'read', 'update'],
})

export const hiringManager = ac.newRole({
  organization: ['read'],
  job: ['read', 'update'],
  candidate: ['read'],
  application: ['read', 'update'],
  document: ['create', 'read'],
  // update/delete are author-scoped in server/api/comments/[id].{patch,delete}.ts
  comment: ['create', 'read', 'update', 'delete'],
  interview: ['create', 'read', 'update'],
  emailTemplate: ['read'],
  candidateMessage: ['create', 'read', 'update'],
  activityLog: ['read'],
  scoring: ['create', 'read'],
  aiConfig: ['read'],
  sourceTracking: ['read'],
  pipelineStage: ['read'],
  referral: ['read'],
  scorecard: ['read'],
  department: ['read'],
  // Owns the decision on their roles, so follows the award; setting one up and
  // changing money stays with recruiters and admins.
  award: ['read'],
})

export const interviewer = ac.newRole({
  organization: ['read'],
  job: ['read'],
  candidate: ['read'],
  application: ['read'],
  document: ['read'],
  comment: ['create', 'read', 'update', 'delete'],
  // Filling in their own scorecard is `interview: ['update']` plus the
  // per-row ownership check in server/utils/scorecards.ts.
  interview: ['read', 'update'],
  activityLog: ['read'],
  scoring: ['read'],
  pipelineStage: ['read'],
  scorecard: ['read'],
  department: ['read'],
})

// ─── Role registry ─────────────────────────────────────────────────
// One object handed to both the server plugin and the client plugin so a role
// can never exist on one side only.
export const roles = { owner, admin, member, hiringManager, interviewer }

export type OrgRole = keyof typeof roles

export const ORG_ROLES = Object.keys(roles) as OrgRole[]

/** Roles a member of the org can be invited as or changed to. `owner` is
 *  transferred, never assigned. */
export const ASSIGNABLE_ORG_ROLES = ['admin', 'member', 'hiringManager', 'interviewer'] as const satisfies readonly OrgRole[]

export type AssignableOrgRole = (typeof ASSIGNABLE_ORG_ROLES)[number]

export function isOrgRole(value: unknown): value is OrgRole {
  return typeof value === 'string' && value in roles
}

export function isAssignableOrgRole(value: unknown): value is AssignableOrgRole {
  return typeof value === 'string' && (ASSIGNABLE_ORG_ROLES as readonly string[]).includes(value)
}
