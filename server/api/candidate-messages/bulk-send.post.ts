import { and, eq, inArray } from 'drizzle-orm'
import { application, candidate, job, organization } from '~~/server/database/schema'
import {
  bulkEmailVariablesFor,
  isBatchStoppingReason,
  renderBulkEmailTemplate,
  type BulkActionResult,
  type BulkSkip,
  type BulkSkipReason,
} from '~~/shared/bulk-actions'
import { requireCandidateMessagingConfig } from '../../utils/candidate-messaging-config'
import { sendCandidateMessage } from '../../utils/candidate-message-send'
import { bulkSendCandidateMessageSchema } from '../../utils/schemas/candidate-message'

/**
 * POST /api/candidate-messages/bulk-send
 * Send one message to a selection of applicants — the "Email" bulk action on
 * the applications table.
 *
 * Each recipient gets a real message in their own conversation, rendered from
 * the recruiter's template with that candidate's name and job, so replies come
 * back into the normal inbox thread and nothing about the result differs from
 * having written them one at a time. There is no BCC blast: a shared thread
 * would leak the rest of the shortlist to every applicant on it.
 *
 * Sends run in sequence through the same path as a single send, so the Free
 * conversation cap and the hourly abuse cap apply per message. Hitting either
 * stops the batch — every remaining recipient would fail for the same reason —
 * and the unsent ones come back in `skipped` so the recruiter knows exactly who
 * still needs writing to.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { candidateMessage: ['create'] })
  assertEmailVerified(session.user)
  const orgId = session.session.activeOrganizationId
  const tier = await assertPlanFeature(orgId, 'candidateMessaging')
  const { replyDomain } = requireCandidateMessagingConfig()

  const body = await readValidatedBody(event, bulkSendCandidateMessageSchema.parse)
  const requestedIds = [...new Set(body.applicationIds)]
  const ctx = await getAccessContext(event, session)

  const [org] = await db
    .select({ name: organization.name })
    .from(organization)
    .where(eq(organization.id, orgId))
    .limit(1)

  const rows = await db
    .select({
      id: application.id,
      jobId: application.jobId,
      candidateFirstName: candidate.firstName,
      candidateLastName: candidate.lastName,
      candidateEmail: candidate.email,
      quarantinedAt: candidate.quarantinedAt,
      jobTitle: job.title,
    })
    .from(application)
    .innerJoin(candidate, eq(candidate.id, application.candidateId))
    .innerJoin(job, eq(job.id, application.jobId))
    .where(and(
      eq(application.organizationId, orgId),
      inArray(application.id, requestedIds),
      // An application out of the sender's reach is reported like an unknown id.
      applicationScopeCondition(ctx),
    ))

  // Seeing an application is not enough to write to its candidate: every job
  // in the selection needs `schedule`.
  for (const jobId of new Set(rows.map(row => row.jobId))) {
    await requireJobAccess(event, session, jobId, 'schedule')
  }

  const byId = new Map(rows.map(row => [row.id, row]))
  const skipped: BulkSkip[] = []
  let sent = 0

  // Iterate the requested order, not the query's: the recruiter sees the
  // selection in list order, and a partial send should have covered the top of
  // that list rather than an arbitrary slice of it.
  for (const [index, applicationId] of requestedIds.entries()) {
    const row = byId.get(applicationId)
    if (!row || row.quarantinedAt) {
      skipped.push({ applicationId, reason: 'not_found' })
      continue
    }
    if (!row.candidateEmail) {
      skipped.push({ applicationId, reason: 'no_email' })
      continue
    }

    const variables = bulkEmailVariablesFor({
      candidateFirstName: row.candidateFirstName,
      candidateLastName: row.candidateLastName,
      jobTitle: row.jobTitle,
      organizationName: org?.name ?? '',
    })

    try {
      await sendCandidateMessage({
        organizationId: orgId,
        sender: session.user,
        tier,
        replyDomain,
        applicationId,
        requestId: crypto.randomUUID(),
        subject: renderBulkEmailTemplate(body.subject, variables),
        body: renderBulkEmailTemplate(body.body, variables),
      })
      sent++
    }
    catch (err) {
      const reason = sendFailureReason(err)
      skipped.push({ applicationId, reason })
      if (isBatchStoppingReason(reason)) {
        // The cap is per organization, so everyone left would hit the same wall.
        for (const remaining of requestedIds.slice(index + 1)) {
          skipped.push({ applicationId: remaining, reason })
        }
        break
      }
    }
  }

  trackEvent(event, session, 'applications bulk_email_sent', {
    count: sent,
    skipped: skipped.length,
  })

  logApiRequest(event, session, 'candidate_message.bulk_sent', {
    count: sent,
    skipped: skipped.length,
  })

  return { succeeded: sent, skipped } satisfies BulkActionResult
})

/** Map a single send's failure onto the reason the recruiter is shown. */
function sendFailureReason(err: unknown): BulkSkipReason {
  const statusCode = (err as { statusCode?: number })?.statusCode
  if (statusCode === 402) return 'plan_limit'
  if (statusCode === 429) return 'rate_limited'
  if (statusCode === 404 || statusCode === 409) return 'not_found'
  return 'send_failed'
}
