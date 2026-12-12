import { eq, and } from 'drizzle-orm'
import { comment } from '../../database/schema'
import { commentIdParamSchema, updateCommentSchema } from '../../utils/schemas/comment'
import { canSeeComment } from '../../utils/commentVisibility'

/**
 * PATCH /api/comments/:id
 * Update a comment's body, and optionally its private flag.
 * Requires comment:update permission.
 * Only the original author may edit their own comment.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { comment: ['update'] })
  const orgId = session.session.activeOrganizationId

  const { id } = await getValidatedRouterParams(event, commentIdParamSchema.parse)
  const body = await readValidatedBody(event, updateCommentSchema.parse)

  // ── Fetch comment & verify ownership ──
  const existing = await db.query.comment.findFirst({
    where: and(
      eq(comment.id, id),
      eq(comment.organizationId, orgId),
    ),
    columns: { id: true, authorId: true, targetType: true, targetId: true, isPrivate: true, body: true },
  })

  // Someone else's private note answers exactly like a missing one, so its
  // existence does not leak.
  if (!existing || !canSeeComment(existing, session.user.id)) {
    throw createError({ statusCode: 404, statusMessage: 'Comment not found' })
  }

  // Row-level gate on the comment's target, before the author check.
  if (existing.targetType === 'job') {
    await requireJobAccess(event, session, existing.targetId, 'evaluate')
  } else if (existing.targetType === 'application') {
    await requireApplicationAccess(event, session, existing.targetId, 'evaluate')
  } else {
    await requireCandidateAccess(event, session, existing.targetId, 'view')
  }

  // Only the author can edit their own comment
  if (existing.authorId !== session.user.id) {
    throw createError({ statusCode: 403, statusMessage: 'You can only edit your own comments' })
  }

  const [updated] = await db
    .update(comment)
    .set({
      body: body.body,
      ...(body.isPrivate !== undefined && { isPrivate: body.isPrivate }),
      // Sharing or un-sharing is not an edit: only a changed body moves
      // updatedAt, which the UI shows as "edited".
      ...(body.body !== existing.body && { updatedAt: new Date() }),
    })
    .where(eq(comment.id, id))
    .returning({
      id: comment.id,
      targetType: comment.targetType,
      targetId: comment.targetId,
      body: comment.body,
      isPrivate: comment.isPrivate,
      authorId: comment.authorId,
      createdAt: comment.createdAt,
      updatedAt: comment.updatedAt,
    })

  return updated
})
