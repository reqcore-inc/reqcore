import { eq } from 'drizzle-orm'
import { invitation, invitationContext } from '../../database/schema'
import { invitationIdParamSchema } from '../../utils/schemas/invite-context'
import { inviteContextLandingPath } from '~~/shared/invite-context'

/**
 * GET /api/invite-context/:invitationId
 * Where a contextual invitation wanted its invitee to land — the job,
 * candidate or interview it was sent about (shared/invite-context.ts). The
 * accept page asks right after accepting and goes there instead of the
 * dashboard.
 *
 * Only the invitee may ask: an invitation is a claim about one mailbox, so
 * the session's address has to match. A plain invitation, or someone else's,
 * answers 404, which the accept page reads as "no preference".
 */
export default defineEventHandler(async (event) => {
  const session = await getCachedSession(event)
  if (!session) throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })

  const { invitationId } = await getValidatedRouterParams(event, invitationIdParamSchema.parse)

  const [row] = await db
    .select({
      email: invitation.email,
      resourceType: invitationContext.resourceType,
      resourceId: invitationContext.resourceId,
    })
    .from(invitationContext)
    .innerJoin(invitation, eq(invitation.id, invitationContext.invitationId))
    .where(eq(invitationContext.invitationId, invitationId))
    .limit(1)

  if (!row || row.email.toLowerCase() !== session.user.email.toLowerCase()) {
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  }

  return {
    landingPath: inviteContextLandingPath(row),
    resourceType: row.resourceType,
  }
})
