import { and, asc, eq, inArray, like, or } from 'drizzle-orm'
import { department, departmentMember, jobMember, user } from '../../../database/schema'
import { idParamSchema } from '../../../utils/schemas/job'

/**
 * GET /api/jobs/:id/members
 * The hiring team: direct grants on the job, plus everyone who reaches it
 * through the job's department or one above it (`inherited: true`), so the
 * page shows who can actually see the role.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { job: ['read'] })
  const { id } = await getValidatedRouterParams(event, idParamSchema.parse)
  const { job, actions } = await requireJobAccess(event, session, id, 'view')

  const direct = await db
    .select({
      id: jobMember.id,
      userId: jobMember.userId,
      invitedEmail: jobMember.invitedEmail,
      role: jobMember.role,
      createdAt: jobMember.createdAt,
      name: user.name,
      email: user.email,
      image: user.image,
    })
    .from(jobMember)
    .leftJoin(user, eq(user.id, jobMember.userId))
    .where(eq(jobMember.jobId, job.id))
    .orderBy(asc(jobMember.createdAt))

  let inherited: Array<{
    id: string
    userId: string | null
    invitedEmail: string | null
    role: 'head' | 'recruiter' | 'viewer'
    departmentId: string
    departmentName: string
    name: string | null
    email: string | null
    image: string | null
  }> = []

  if (job.departmentId) {
    const dept = await db.query.department.findFirst({
      where: eq(department.id, job.departmentId),
      columns: { path: true },
    })
    if (dept) {
      // Ancestors are exactly the prefixes of this path.
      const ids = dept.path.split('/').filter(Boolean)
      inherited = await db
        .select({
          id: departmentMember.id,
          userId: departmentMember.userId,
          invitedEmail: departmentMember.invitedEmail,
          role: departmentMember.role,
          departmentId: department.id,
          departmentName: department.name,
          name: user.name,
          email: user.email,
          image: user.image,
        })
        .from(departmentMember)
        .innerJoin(department, eq(department.id, departmentMember.departmentId))
        .leftJoin(user, eq(user.id, departmentMember.userId))
        .where(and(eq(departmentMember.organizationId, job.organizationId), inArray(department.id, ids)))
        .orderBy(asc(department.path))
    }
  }

  return {
    canManage: actions.has('manage'),
    members: direct.map(r => ({
      id: r.id,
      userId: r.userId,
      role: r.role,
      name: r.name ?? null,
      email: r.email ?? r.invitedEmail ?? '',
      image: r.image ?? null,
      pending: r.userId === null,
      createdAt: r.createdAt,
    })),
    inherited: inherited.map(r => ({
      id: r.id,
      userId: r.userId,
      role: r.role,
      departmentId: r.departmentId,
      departmentName: r.departmentName,
      name: r.name ?? null,
      email: r.email ?? r.invitedEmail ?? '',
      image: r.image ?? null,
      pending: r.userId === null,
    })),
  }
})
