import { desc } from 'drizzle-orm'
import { founderAuditLog } from '../../database/schema'

/**
 * GET /api/founder/audit
 * The 100 most recent founder console actions.
 */
export default defineEventHandler(async (event) => {
  await requireFounder(event)
  const rows = await db
    .select({
      id: founderAuditLog.id,
      actorEmail: founderAuditLog.actorEmail,
      action: founderAuditLog.action,
      organizationName: founderAuditLog.organizationName,
      targetEmail: founderAuditLog.targetEmail,
      metadata: founderAuditLog.metadata,
      ipAddress: founderAuditLog.ipAddress,
      createdAt: founderAuditLog.createdAt,
    })
    .from(founderAuditLog)
    .orderBy(desc(founderAuditLog.createdAt))
    .limit(100)
  return rows.map(r => ({ ...r, createdAt: r.createdAt.toISOString() }))
})
