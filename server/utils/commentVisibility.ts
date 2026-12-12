import { eq, ne, or, sql, type SQL } from 'drizzle-orm'
import { activityLog, comment } from '../database/schema'

/**
 * Private notes are visible to their author and nobody else — not teammates,
 * not admins or owners. Every path that reads `comment` rows for display or
 * for the assistant goes through these helpers, so the rule lives in one place.
 *
 * Deliberate exceptions:
 * - The GDPR export (candidates/[id]/export) returns every note, private or
 *   not: a data-subject access request covers all data about the person.
 * - Erasure deletes every note regardless of who wrote it.
 * - The EE org-wide audit log keeps the `comment_added` row (never the body).
 */

/** Pure check, for code that already holds the row. */
export function canSeeComment(
  note: { isPrivate: boolean, authorId: string },
  userId: string,
): boolean {
  return !note.isPrivate || note.authorId === userId
}

/** SQL condition: comments `userId` is allowed to see. */
export function commentVisibleTo(userId: string): SQL {
  return or(eq(comment.isPrivate, false), eq(comment.authorId, userId))!
}

/**
 * Metadata key on the `comment_added` activity row that marks a private note.
 * The timeline hides such rows from everyone but the author, so a teammate
 * does not even learn that a private note was written.
 */
export const PRIVATE_NOTE_ACTIVITY_FLAG = 'private'

/** SQL condition for timelines: drop other people's private-note activity. */
export function activityHidesPrivateNotesFrom(userId: string): SQL {
  return or(
    ne(activityLog.action, 'comment_added'),
    // Text comparison, not a ::boolean cast, so an odd value can never error.
    sql`(${activityLog.metadata} ->> ${PRIVATE_NOTE_ACTIVITY_FLAG}) is distinct from 'true'`,
    eq(activityLog.actorId, userId),
  )!
}
