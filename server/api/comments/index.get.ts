import { eq, and, desc } from 'drizzle-orm'
import { comment, memberProfile, user } from '../../database/schema'
import { commentQuerySchema } from '../../utils/schemas/comment'
import { commentVisibleTo } from '../../utils/commentVisibility'
import { resolveMemberImage } from '../../utils/memberProfile'

/**
 * GET /api/comments
 * List comments for a specific target (candidate, application, or job).
 * Requires comment:read permission.
 * Other people's private notes are never returned, whatever the caller's role.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { comment: ['read'] })
  const orgId = session.session.activeOrganizationId

  const query = await getValidatedQuery(event, commentQuerySchema.parse)
  const offset = (query.page - 1) * query.limit

  // Row-level gate on the target itself: reading comments is reading the record.
  if (query.targetType === 'job') {
    await requireJobAccess(event, session, query.targetId, 'view')
  } else if (query.targetType === 'application') {
    await requireApplicationAccess(event, session, query.targetId, 'view')
  } else {
    await requireCandidateAccess(event, session, query.targetId, 'view')
  }

  const where = and(
    eq(comment.organizationId, orgId),
    eq(comment.targetType, query.targetType),
    eq(comment.targetId, query.targetId),
    commentVisibleTo(session.user.id),
  )

  const [data, total] = await Promise.all([
    db
      .select({
        id: comment.id,
        targetType: comment.targetType,
        targetId: comment.targetId,
        body: comment.body,
        isPrivate: comment.isPrivate,
        createdAt: comment.createdAt,
        updatedAt: comment.updatedAt,
        authorId: comment.authorId,
        authorName: user.name,
        authorEmail: user.email,
        accountImage: user.image,
        avatarStorageKey: memberProfile.avatarStorageKey,
        profileUpdatedAt: memberProfile.updatedAt,
      })
      .from(comment)
      .innerJoin(user, eq(user.id, comment.authorId))
      // The org portrait is what teammates recognise; user.image is usually empty.
      .leftJoin(memberProfile, and(
        eq(memberProfile.userId, comment.authorId),
        eq(memberProfile.organizationId, orgId),
      ))
      .where(where)
      .orderBy(desc(comment.createdAt))
      .limit(query.limit)
      .offset(offset),
    db.$count(comment, where),
  ])

  return {
    data: data.map(({ accountImage, avatarStorageKey, profileUpdatedAt, ...row }) => ({
      ...row,
      authorImage: resolveMemberImage(
        row.authorId,
        { avatarStorageKey, updatedAt: profileUpdatedAt },
        accountImage,
      ),
    })),
    total,
    page: query.page,
    limit: query.limit,
  }
})
