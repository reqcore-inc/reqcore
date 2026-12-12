import { eq, and } from 'drizzle-orm'
import { comment, candidate, application, job } from '../../database/schema'
import { createCommentSchema } from '../../utils/schemas/comment'
import { PRIVATE_NOTE_ACTIVITY_FLAG } from '../../utils/commentVisibility'

/**
 * POST /api/comments
 * Create a comment on a candidate, application, or job.
 * Requires comment:create permission.
 * The target must belong to the same organization (prevents IDOR).
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { comment: ['create'] })
  const orgId = session.session.activeOrganizationId

  const body = await readValidatedBody(event, createCommentSchema.parse)

  // Row-level gate: commenting is `evaluate` on the job behind the target.
  if (body.targetType === 'job') {
    await requireJobAccess(event, session, body.targetId, 'evaluate')
  } else if (body.targetType === 'application') {
    await requireApplicationAccess(event, session, body.targetId, 'evaluate')
  } else {
    await requireCandidateAccess(event, session, body.targetId, 'view')
  }

  // ── Verify the target belongs to this org ──
  let targetExists: { id: string } | undefined

  if (body.targetType === 'candidate') {
    targetExists = await db.query.candidate.findFirst({
      where: and(eq(candidate.id, body.targetId), eq(candidate.organizationId, orgId)),
      columns: { id: true },
    })
  } else if (body.targetType === 'application') {
    targetExists = await db.query.application.findFirst({
      where: and(eq(application.id, body.targetId), eq(application.organizationId, orgId)),
      columns: { id: true },
    })
  } else {
    targetExists = await db.query.job.findFirst({
      where: and(eq(job.id, body.targetId), eq(job.organizationId, orgId)),
      columns: { id: true },
    })
  }

  if (!targetExists) {
    throw createError({
      statusCode: 404,
      statusMessage: `${body.targetType} not found`,
    })
  }

  const [created] = await db.insert(comment).values({
    organizationId: orgId,
    authorId: session.user.id,
    targetType: body.targetType,
    targetId: body.targetId,
    body: body.body,
    isPrivate: body.isPrivate,
  }).returning({
    id: comment.id,
    targetType: comment.targetType,
    targetId: comment.targetId,
    body: comment.body,
    isPrivate: comment.isPrivate,
    authorId: comment.authorId,
    createdAt: comment.createdAt,
    updatedAt: comment.updatedAt,
  })

  if (!created) {
    throw createError({ statusCode: 500, statusMessage: 'Failed to create comment' })
  }

  // Record activity (fire-and-forget)
  recordActivity({
    organizationId: orgId,
    actorId: session.user.id,
    action: 'comment_added',
    resourceType: body.targetType,
    resourceId: body.targetId,
    // The flag lets timelines hide the row from everyone but the author.
    metadata: created.isPrivate
      ? { commentId: created.id, [PRIVATE_NOTE_ACTIVITY_FLAG]: true }
      : { commentId: created.id },
  })

  setResponseStatus(event, 201)
  return created
})
