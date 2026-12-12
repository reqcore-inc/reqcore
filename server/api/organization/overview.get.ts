import { and, asc, count, eq, gt } from 'drizzle-orm'
import {
  department, departmentMember, invitation, job, jobMember, member, memberProfile, organization, user,
} from '../../database/schema'
import { listDepartmentsWithCounts } from '../../utils/departments'
import { resolveMemberImage } from '../../utils/memberProfile'
import { fallbackAccountImage } from '../../../shared/member-profile'

/**
 * GET /api/organization/overview
 *
 * Everything the Organization page draws in one round trip: the org itself
 * with a few headline counts, every member with their org role and public
 * title, the department tree with who holds a role in each node, and the
 * signed-in member's own standing (role, reach, departments, hiring teams).
 *
 * Readable by every role (`organization: ['read']`): the member list is the
 * same one /api/members already hands to every people picker, and department
 * membership is what the org chart is. Nothing here grants anything — the
 * page only *describes* access; the server enforces it on every other route.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { organization: ['read'] })
  const orgId = session.session.activeOrganizationId
  const userId = session.user.id
  const ctx = await getAccessContext(event, session)

  const [org, members, departments, deptMembers, pendingInvites, openJobs, myJobs] = await Promise.all([
    db.query.organization.findFirst({
      where: eq(organization.id, orgId),
      columns: { id: true, name: true, slug: true, logo: true, createdAt: true },
    }),
    db
      .select({
        memberId: member.id,
        userId: member.userId,
        role: member.role,
        joinedAt: member.createdAt,
        name: user.name,
        email: user.email,
        image: user.image,
        title: memberProfile.title,
        avatarStorageKey: memberProfile.avatarStorageKey,
        profileUpdatedAt: memberProfile.updatedAt,
      })
      .from(member)
      .innerJoin(user, eq(user.id, member.userId))
      .leftJoin(memberProfile, and(eq(memberProfile.userId, member.userId), eq(memberProfile.organizationId, orgId)))
      .where(eq(member.organizationId, orgId))
      .orderBy(asc(user.name)),
    listDepartmentsWithCounts(orgId),
    db
      .select({
        id: departmentMember.id,
        departmentId: departmentMember.departmentId,
        userId: departmentMember.userId,
        invitedEmail: departmentMember.invitedEmail,
        role: departmentMember.role,
        name: user.name,
        email: user.email,
        image: user.image,
      })
      .from(departmentMember)
      .leftJoin(user, eq(user.id, departmentMember.userId))
      .where(eq(departmentMember.organizationId, orgId))
      .orderBy(asc(departmentMember.createdAt)),
    db
      .select({ value: count() })
      .from(invitation)
      .where(and(
        eq(invitation.organizationId, orgId),
        eq(invitation.status, 'pending'),
        gt(invitation.expiresAt, new Date()),
      )),
    db
      .select({ value: count() })
      .from(job)
      .where(and(eq(job.organizationId, orgId), eq(job.status, 'open'))),
    db
      .select({ jobId: job.id, title: job.title, status: job.status, role: jobMember.role })
      .from(jobMember)
      .innerJoin(job, eq(job.id, jobMember.jobId))
      .where(and(eq(jobMember.userId, userId), eq(jobMember.organizationId, orgId)))
      .orderBy(asc(job.title)),
  ])

  if (!org) throw createError({ statusCode: 404, statusMessage: 'Organization not found' })

  const me = members.find(m => m.userId === userId)
  if (!me) throw createError({ statusCode: 403, statusMessage: 'Not a member of this organization' })

  // One face per member, portrait before account image, so the people list,
  // the org chart and its drawer never draw the same person differently.
  const people = members.map(m => ({
    memberId: m.memberId,
    userId: m.userId,
    role: m.role,
    joinedAt: m.joinedAt,
    name: m.name,
    email: m.email,
    title: m.title,
    image: resolveMemberImage(m.userId, { avatarStorageKey: m.avatarStorageKey, updatedAt: m.profileUpdatedAt }, m.image),
  }))
  const imageByUser = new Map(people.map(p => [p.userId, p.image]))

  const departmentNames = new Map(departments.map(d => [d.id, d.name]))
  const myDepartments = deptMembers
    .filter(dm => dm.userId === userId)
    .map(dm => ({ id: dm.departmentId, name: departmentNames.get(dm.departmentId) ?? '', role: dm.role }))

  return {
    org: {
      id: org.id,
      name: org.name,
      slug: org.slug,
      logo: org.logo,
      createdAt: org.createdAt,
      memberCount: members.length,
      pendingInvitations: pendingInvites[0]?.value ?? 0,
      departmentCount: departments.length,
      openJobCount: openJobs[0]?.value ?? 0,
    },
    me: {
      userId,
      memberId: me.memberId,
      role: me.role,
      joinedAt: me.joinedAt,
      jobVisibility: ctx.jobVisibility,
      orgWide: ctx.orgWide,
      talentBank: ctx.talentBank,
      departments: myDepartments,
      jobs: myJobs,
    },
    members: people,
    departments,
    departmentMembers: deptMembers.map(dm => ({
      id: dm.id,
      departmentId: dm.departmentId,
      userId: dm.userId,
      role: dm.role,
      name: dm.name ?? null,
      email: dm.email ?? dm.invitedEmail ?? '',
      image: (dm.userId ? imageByUser.get(dm.userId) : null) ?? fallbackAccountImage(dm.image),
      pending: dm.userId === null,
    })),
  }
})
