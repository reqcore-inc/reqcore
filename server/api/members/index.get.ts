import { asc, eq } from 'drizzle-orm'
import { member, user } from '../../database/schema'

/**
 * GET /api/members
 * Every member of the active organisation, for the people pickers on hiring
 * teams and departments. Name, email and org role only.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { organization: ['read'] })
  const orgId = session.session.activeOrganizationId

  const rows = await db
    .select({
      memberId: member.id,
      userId: member.userId,
      role: member.role,
      name: user.name,
      email: user.email,
      image: user.image,
    })
    .from(member)
    .innerJoin(user, eq(user.id, member.userId))
    .where(eq(member.organizationId, orgId))
    .orderBy(asc(user.name))

  return { members: rows }
})
