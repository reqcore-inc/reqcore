import { and, eq, lt } from 'drizzle-orm'
import { defineTask } from 'nitropack/runtime/task'
import { job } from '../database/schema'
import { logInfo } from '../utils/logger'

/**
 * Close open roles whose application deadline has passed.
 *
 * The public endpoints already refuse an expired job (see
 * `openJobCondition`), so nothing is accepted in the gap before this runs.
 * This keeps the dashboard honest: a role past its "apply by" date shows as
 * closed instead of open, and reopening it goes through the same publish
 * checks as any other closed role, which require a deadline in the future.
 */
export default defineTask({
  meta: {
    name: 'job-deadline-close',
    description: 'Close open roles whose application deadline has passed',
  },
  async run() {
    const now = new Date()
    const closed = await db.update(job)
      .set({ status: 'closed', updatedAt: now })
      .where(and(eq(job.status, 'open'), lt(job.validThrough, now)))
      .returning({ id: job.id, organizationId: job.organizationId })

    if (closed.length > 0) {
      logInfo('job.deadline_closed', { count: closed.length, job_ids: closed.map((j) => j.id).join(',') })
    }
    return { result: { closed: closed.length } }
  },
})
