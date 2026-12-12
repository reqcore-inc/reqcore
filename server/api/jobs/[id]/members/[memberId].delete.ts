import { and, eq } from 'drizzle-orm'
import { jobMember } from '../../../../database/schema'
import { idParamSchema } from '../../../../utils/schemas/job'
import { grantIdParamSchema } from '../../../../utils/schemas/access'

/** DELETE /api/jobs/:id/members/:memberId — take someone off the hiring team. */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { job: ['update'] })
  const { id } = await getValidatedRouterParams(event, idParamSchema.parse)
  const { memberId } = await getValidatedRouterParams(event, grantIdParamSchema.parse)
  const { job } = await requireJobAccess(event, session, id, 'manage')

  const [removed] = await db
    .delete(jobMember)
    .where(and(eq(jobMember.id, memberId), eq(jobMember.jobId, job.id)))
    .returning({ id: jobMember.id, userId: jobMember.userId, role: jobMember.role })
  if (!removed) throw createError({ statusCode: 404, statusMessage: 'Hiring team member not found' })

  recordActivity({
    organizationId: job.organizationId,
    actorId: session.user.id,
    action: 'member_removed',
    resourceType: 'job',
    resourceId: job.id,
    metadata: { grantId: removed.id, userId: removed.userId, role: removed.role },
  })

  return { success: true }
})
