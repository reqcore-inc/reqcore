import { and, eq, isNull, or, sql } from 'drizzle-orm'
import { departmentMember, jobMember, member, user } from '../database/schema'
import type { JobRole } from '~~/shared/access'
import type { AssignableOrgRole } from '~~/shared/permissions'
import { assertEmailVerified } from './email-verification'

/**
 * ─────────────────────────────────────────────────────────────────────
 * Grants — putting people on hiring teams and in departments
 * ─────────────────────────────────────────────────────────────────────
 *
 * Hiring managers and panellists are often not in the ATS yet when a role
 * opens. Both grant tables therefore accept an `invitedEmail` in place of a
 * `userId`; the org invitation is sent in the same step, and the row is
 * bound to the user when they accept (Better Auth `afterAddMember` hook and
 * the invite-link path both call `bindPendingGrants`).
 */

export type Grantee =
  | { kind: 'user', userId: string, email: string, name: string | null }
  | { kind: 'invitee', email: string, invitationId: string | null }

/**
 * Resolve who is being granted access: an existing org member (by user id or
 * email) or someone to invite. Inviting goes through Better Auth so its own
 * checks (inviter permission, duplicate invitations, member limits) apply.
 */
export async function resolveGrantee(input: {
  organizationId: string
  userId?: string | null
  email?: string | null
  orgRole: AssignableOrgRole
  headers: Headers
  /**
   * When given, sending an invitation requires the inviter's own address to
   * be verified — the same gate the /organization/invite-member route
   * applies (server/api/auth/[...all].ts), which a server-side create call
   * would otherwise slip past. Adding an existing member never needs it.
   */
  inviter?: { email: string, emailVerified: boolean }
}): Promise<Grantee> {
  const email = input.email?.trim().toLowerCase() || null

  if (input.userId) {
    const row = await db
      .select({ userId: member.userId, email: user.email, name: user.name })
      .from(member)
      .innerJoin(user, eq(user.id, member.userId))
      .where(and(eq(member.organizationId, input.organizationId), eq(member.userId, input.userId)))
      .limit(1)
    if (!row[0]) throw createError({ statusCode: 404, statusMessage: 'That person is not a member of this organization' })
    return { kind: 'user', userId: row[0].userId, email: row[0].email, name: row[0].name }
  }

  if (!email) throw createError({ statusCode: 400, statusMessage: 'A member or an email address is required' })

  const existing = await db
    .select({ userId: member.userId, email: user.email, name: user.name })
    .from(member)
    .innerJoin(user, eq(user.id, member.userId))
    .where(and(eq(member.organizationId, input.organizationId), eq(sql`lower(${user.email})`, email)))
    .limit(1)
  if (existing[0]) return { kind: 'user', userId: existing[0].userId, email: existing[0].email, name: existing[0].name }

  // Not a member: send the org invitation through Better Auth. It rejects a
  // duplicate pending invitation, which is the right answer here too.
  if (input.inviter) assertEmailVerified(input.inviter)
  const created = await (auth.api as any).createInvitation({
    headers: input.headers,
    body: { email, role: input.orgRole, organizationId: input.organizationId },
  }) as { id?: string } | null | undefined
  return { kind: 'invitee', email, invitationId: created?.id ?? null }
}

/**
 * Put a grantee on a job's hiring team. Re-adding someone changes their role;
 * an invitee's row is keyed by email until `bindPendingGrants` attaches it.
 */
export async function grantJobRole(input: {
  organizationId: string
  jobId: string
  grantee: Grantee
  role: JobRole
  createdById: string
}) {
  const { grantee } = input
  const values = {
    organizationId: input.organizationId,
    jobId: input.jobId,
    userId: grantee.kind === 'user' ? grantee.userId : null,
    invitedEmail: grantee.kind === 'invitee' ? grantee.email : null,
    role: input.role,
    createdById: input.createdById,
  }

  const [row] = grantee.kind === 'user'
    ? await db.insert(jobMember).values(values)
      .onConflictDoUpdate({
        target: [jobMember.jobId, jobMember.userId],
        targetWhere: sql`user_id is not null`,
        set: { role: input.role },
      })
      .returning()
    : await db.insert(jobMember).values(values)
      .onConflictDoUpdate({
        target: [jobMember.jobId, jobMember.invitedEmail],
        targetWhere: sql`invited_email is not null`,
        set: { role: input.role },
      })
      .returning()

  return row!
}

/**
 * Attach every grant left for this email to the user who just joined. Rows
 * that would collide with an existing bound row are dropped instead.
 */
export async function bindPendingGrants(input: {
  organizationId: string
  userId: string
  email: string
}): Promise<void> {
  const email = input.email.trim().toLowerCase()
  const { organizationId, userId } = input

  await db.transaction(async (tx) => {
    await tx.execute(sql`
      delete from ${jobMember} p
      using ${jobMember} b
      where p.organization_id = ${organizationId}
        and p.user_id is null
        and lower(p.invited_email) = ${email}
        and b.job_id = p.job_id
        and b.user_id = ${userId}
    `)
    await tx
      .update(jobMember)
      .set({ userId, invitedEmail: null })
      .where(and(
        eq(jobMember.organizationId, organizationId),
        isNull(jobMember.userId),
        eq(sql`lower(${jobMember.invitedEmail})`, email),
      ))

    await tx.execute(sql`
      delete from ${departmentMember} p
      using ${departmentMember} b
      where p.organization_id = ${organizationId}
        and p.user_id is null
        and lower(p.invited_email) = ${email}
        and b.department_id = p.department_id
        and b.user_id = ${userId}
    `)
    await tx
      .update(departmentMember)
      .set({ userId, invitedEmail: null })
      .where(and(
        eq(departmentMember.organizationId, organizationId),
        isNull(departmentMember.userId),
        eq(sql`lower(${departmentMember.invitedEmail})`, email),
      ))
  })
}

/**
 * Drop every row-level grant this person holds in an organization.
 *
 * Leaving an org has to take the department and hiring-team rows with it. Both
 * tables cascade on `user` and `organization` delete but not on member removal
 * (server/database/migrations/0099_departments_and_hiring_teams.sql), so
 * without this a removed member's grants sit there and come back to life the
 * moment they are re-invited: buildAccessContext() reads them by (user_id,
 * organization_id) and never asks when the membership was made, so someone
 * re-added as an `interviewer` would silently keep the read access of whatever
 * department role they held before. The rows are also personal data
 * (`user_id`, `invited_email`) for someone no longer in the workspace.
 *
 * Rows still staged against the address go too: bindPendingGrants() is
 * best-effort at join time — a failure is logged, not raised — so a member can
 * carry an unbound row keyed by email that would bind on their next join.
 */
export async function revokeOrganizationGrants(input: {
  organizationId: string
  userId: string
  email?: string | null
}): Promise<void> {
  const { organizationId, userId } = input
  const email = input.email?.trim().toLowerCase() || null

  const isThisPerson = (table: typeof jobMember | typeof departmentMember) => email
    ? or(eq(table.userId, userId), eq(sql`lower(${table.invitedEmail})`, email))
    : eq(table.userId, userId)

  await db.transaction(async (tx) => {
    await tx.delete(jobMember).where(and(
      eq(jobMember.organizationId, organizationId),
      isThisPerson(jobMember),
    ))
    await tx.delete(departmentMember).where(and(
      eq(departmentMember.organizationId, organizationId),
      isThisPerson(departmentMember),
    ))
  })
}

/** Default org role for someone invited straight onto a hiring team. */
export function orgRoleForJobRole(role: 'hiring_manager' | 'recruiter' | 'coordinator' | 'interviewer'): AssignableOrgRole {
  switch (role) {
    case 'hiring_manager': return 'hiringManager'
    case 'recruiter': return 'member'
    case 'coordinator': return 'member'
    case 'interviewer': return 'interviewer'
  }
}

/** Default org role for someone invited straight into a department. */
export function orgRoleForDepartmentRole(role: 'head' | 'recruiter' | 'viewer'): AssignableOrgRole {
  switch (role) {
    case 'head': return 'hiringManager'
    case 'recruiter': return 'member'
    case 'viewer': return 'interviewer'
  }
}
