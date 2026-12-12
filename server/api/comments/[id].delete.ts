import { eq, and } from 'drizzle-orm'
import { comment, member } from '../../database/schema'
import { commentIdParamSchema } from '../../utils/schemas/comment'
import { canSeeComment } from '../../utils/commentVisibility'

/**
 * DELETE /api/comments/:id
 * Remove a comment.
 * Requires comment:delete permission.
 * Authors can delete their own comments; admin/owner roles
 * already have comment:delete granted so they can remove any shared comment.
 * A private note can only be deleted by its author: to everyone else it does
 * not exist, admins included.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { comment: ['delete'] })
  const orgId = session.session.activeOrganizationId

  const { id } = await getValidatedRouterParams(event, commentIdParamSchema.parse)

  // ── Fetch comment & verify org scope ──
  const existing = await db.query.comment.findFirst({
    where: and(
      eq(comment.id, id),
      eq(comment.organizationId, orgId),
    ),
    columns: { id: true, authorId: true, targetType: true, targetId: true, isPrivate: true },
  })

  if (!existing || !canSeeComment(existing, session.user.id)) {
    throw createError({ statusCode: 404, statusMessage: 'Comment not found' })
  }

  // Row-level gate on the comment's target, before the author/admin check.
  if (existing.targetType === 'job') {
    await requireJobAccess(event, session, existing.targetId, 'evaluate')
  } else if (existing.targetType === 'application') {
    await requireApplicationAccess(event, session, existing.targetId, 'evaluate')
  } else {
    await requireCandidateAccess(event, session, existing.targetId, 'view')
  }

  // Admins/owners can delete any comment; members can only delete their own
  if (existing.authorId !== session.user.id) {
    const mem = await db.query.member.findFirst({
      where: and(
        eq(member.userId, session.user.id),
        eq(member.organizationId, orgId),
      ),
      columns: { role: true },
    })
    const isAdminOrOwner = mem?.role === 'admin' || mem?.role === 'owner'
    if (!isAdminOrOwner) {
      throw createError({ statusCode: 403, statusMessage: 'You can only delete your own comments' })
    }
  }

  await db.delete(comment).where(eq(comment.id, id))

  // Record activity (fire-and-forget)
  recordActivity({
    organizationId: orgId,
    actorId: session.user.id,
    action: 'deleted',
    resourceType: 'comment',
    resourceId: id,
    metadata: {
      targetType: existing.targetType,
      targetId: existing.targetId,
    },
  })

  setResponseStatus(event, 204)
  return null
})
