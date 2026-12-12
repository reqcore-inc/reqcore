import { activityLog } from '../database/schema'

type ActivityAction = typeof activityLog.$inferInsert.action

/**
 * Record an activity in the immutable audit log.
 *
 * This is a fire-and-forget helper — it never throws to avoid
 * disrupting the primary operation.  Failures are logged to stderr
 * so they surface in monitoring without breaking user flows.
 */
export interface ActivityEntry {
  organizationId: string
  /** Null for system-generated activity (e.g. application-rule auto changes). */
  actorId: string | null
  action: ActivityAction
  resourceType: string
  resourceId: string
  metadata?: Record<string, unknown>
}

export async function recordActivity(params: ActivityEntry): Promise<void> {
  return recordActivities([params])
}

/**
 * Record several activities in one insert.
 *
 * A bulk action produces one audit entry per application it touched — the
 * timeline is per candidate, so they cannot be collapsed into a single row —
 * and issuing them one statement at a time would put a few hundred round trips
 * behind one click. Same fire-and-forget contract as {@link recordActivity}:
 * the audit write never breaks the operation it describes.
 */
export async function recordActivities(entries: ActivityEntry[]): Promise<void> {
  if (entries.length === 0) return
  try {
    await db.insert(activityLog).values(entries.map(entry => ({
      organizationId: entry.organizationId,
      actorId: entry.actorId ?? null,
      action: entry.action,
      resourceType: entry.resourceType,
      resourceId: entry.resourceId,
      metadata: entry.metadata ?? null,
    })))
  }
  catch (err) {
    // Activity logging must never break the primary operation.
    logWarn('activity.record_failed', {
      org_id: entries[0]!.organizationId,
      resource_type: entries[0]!.resourceType,
      resource_id: entries.length === 1 ? entries[0]!.resourceId : `${entries.length} resources`,
      error_message: err instanceof Error ? err.message : String(err),
    })
  }
}
