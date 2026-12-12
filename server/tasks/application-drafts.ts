import { and, eq, isNull } from 'drizzle-orm'
import { defineTask } from 'nitropack/runtime/task'
import { applicationDraft, job, organization } from '../database/schema'
import { isDraftExpired, isDraftReminderDue } from '../../shared/application-drafts'
import { isJobPubliclyReachable } from '../../shared/job-types'
import { applicationDraftUrl, deleteDraft } from '../utils/application-drafts'
import { sendApplicationDraftEmail } from '../utils/email'
import { orgContentLanguage } from '../utils/emails/org-language'
import { jobAcceptsApplications } from '../utils/jobAvailability'
import { logInfo, logWarn } from '../utils/logger'
import { sweepStaleApplicantUploads } from '../utils/applicant-uploads'

/**
 * Daily care of saved application drafts.
 *
 * 1. **Reminders.** A draft whose programme closes within three days and has
 *    not been reminded gets one email with its link: a saved draft is never
 *    sent automatically, and the applicant who saved it a week ago may have
 *    forgotten it is not in. Claimed (`reminderSentAt`) before sending, so an
 *    overlapping run never mails twice.
 * 2. **Sweep.** A draft untouched for 90 days, or whose programme stopped
 *    taking applications two weeks ago, is deleted with its files. It holds
 *    personal data nobody is going to submit.
 * 3. **Uploads.** A file uploaded in chunks but never submitted is removed
 *    after two days.
 */
export default defineTask({
  meta: {
    name: 'application-drafts',
    description: 'Remind applicants about unsent drafts before the deadline and delete stale drafts',
  },
  async run() {
    const now = new Date()
    const rows = await db.select({
      id: applicationDraft.id,
      organizationId: applicationDraft.organizationId,
      email: applicationDraft.email,
      updatedAt: applicationDraft.updatedAt,
      reminderSentAt: applicationDraft.reminderSentAt,
      jobSlug: job.slug,
      jobTitle: job.title,
      jobStatus: job.status,
      jobValidThrough: job.validThrough,
      jobVisibility: job.visibility,
      jobUpdatedAt: job.updatedAt,
      orgName: organization.name,
    })
      .from(applicationDraft)
      .innerJoin(job, eq(job.id, applicationDraft.jobId))
      .innerJoin(organization, eq(organization.id, applicationDraft.organizationId))

    let reminded = 0
    let deleted = 0
    for (const row of rows) {
      const jobRow = { status: row.jobStatus, validThrough: row.jobValidThrough, visibility: row.jobVisibility }
      const accepting = jobAcceptsApplications(jobRow, now) && isJobPubliclyReachable(jobRow)

      if (isDraftExpired({
        updatedAt: row.updatedAt,
        jobAccepting: accepting,
        // Best signal for "closed since": the deadline when there is one, else
        // the last change to the job (closing it is a change).
        jobClosedAt: row.jobValidThrough && row.jobValidThrough < now ? row.jobValidThrough : row.jobUpdatedAt,
        now,
      })) {
        await deleteDraft(row)
        deleted++
        continue
      }

      if (!accepting || !isDraftReminderDue({ deadline: row.jobValidThrough, reminderSentAt: row.reminderSentAt, now })) continue

      const [claimed] = await db.update(applicationDraft)
        .set({ reminderSentAt: now })
        .where(and(eq(applicationDraft.id, row.id), isNull(applicationDraft.reminderSentAt)))
        .returning({ id: applicationDraft.id })
      if (!claimed) continue

      try {
        await sendApplicationDraftEmail({
          to: row.email,
          organizationName: row.orgName,
          jobTitle: row.jobTitle,
          resumeUrl: applicationDraftUrl(row.jobSlug, row.id),
          language: await orgContentLanguage(row.organizationId),
          reminderDeadline: row.jobValidThrough,
        })
        reminded++
      }
      catch (err) {
        logWarn('application_draft.reminder_failed', {
          draft_id: row.id,
          error_message: err instanceof Error ? err.message : String(err),
        })
      }
    }

    // 3. Chunked uploads (see applicant-uploads.ts) nobody submitted.
    const staleUploads = await sweepStaleApplicantUploads(now)

    if (reminded || deleted || staleUploads) logInfo('application_draft.daily', { reminded, deleted, stale_uploads: staleUploads })
    return { result: { reminded, deleted, staleUploads } }
  },
})
