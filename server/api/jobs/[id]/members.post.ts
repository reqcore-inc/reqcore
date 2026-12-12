import { idParamSchema } from '../../../utils/schemas/job'
import { addJobMemberSchema } from '../../../utils/schemas/access'

/**
 * POST /api/jobs/:id/members
 * Put someone on the hiring team. An email that is not yet a member is
 * invited to the org in the same step and bound to the row on acceptance.
 * Re-adding someone changes their role.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { job: ['update'] })
  const { id } = await getValidatedRouterParams(event, idParamSchema.parse)
  const { job } = await requireJobAccess(event, session, id, 'manage')
  const body = await readValidatedBody(event, addJobMemberSchema.parse)

  const grantee = await resolveGrantee({
    organizationId: job.organizationId,
    userId: body.userId,
    email: body.email,
    orgRole: body.orgRole ?? orgRoleForJobRole(body.role),
    headers: event.headers,
    // Same server-side invitation path as the department route: the
    // /organization/invite-member gate never sees this call, so the
    // inviter's own address is verified here instead.
    inviter: session.user,
  })

  const row = await grantJobRole({
    organizationId: job.organizationId,
    jobId: job.id,
    grantee,
    role: body.role,
    createdById: session.user.id,
  })

  recordActivity({
    organizationId: job.organizationId,
    actorId: session.user.id,
    action: 'member_role_changed',
    resourceType: 'job',
    resourceId: job.id,
    metadata: {
      grantId: row.id,
      userId: row.userId,
      email: grantee.email,
      role: body.role,
      invited: grantee.kind === 'invitee',
    },
  })

  return { ...row, pending: grantee.kind === 'invitee' }
})
