/**
 * ─────────────────────────────────────────────
 * Candidate erasure service — the single source of truth for deletion
 * ─────────────────────────────────────────────
 *
 * Both manual deletion ([server/api/candidates/[id].delete.ts]) and the
 * automated retention cron ([server/api/admin/retention-cleanup.post.ts])
 * route through `eraseCandidates` so they produce identical results.
 *
 * Why this exists: a plain `DELETE FROM candidate` relies on FK cascades and
 * therefore LEAKS data — it orphans S3 objects and leaves behind the
 * polymorphic `property_value`, `comment`, and `activity_log` rows (which link
 * to candidates by id, with no FK). This service erases all of it.
 *
 * Ordering & safety:
 *   1. Delete S3 objects FIRST. If any fail, we DO NOT delete the DB rows —
 *      the `document.storageKey` is the only handle for a retry, so losing it
 *      would orphan the object forever. The candidate is left in place and the
 *      next cron run retries (idempotent).
 *   2. Then, in one transaction, delete the polymorphic rows and the candidate.
 *      The candidate delete cascades application → responses / interviews /
 *      criterion_score / analysis_run / application_source, and document rows.
 *
 * `db`, `deleteFromS3`, `logWarn`, `logInfo`, `logError` are Nitro auto-imports (globals).
 */
import { and, eq, inArray, isNotNull, isNull, lte, or, sql } from 'drizzle-orm'
import {
  candidate,
  application,
  candidateConversation,
  candidateMessage,
  candidateMessageAttachment,
  chatbotConversation,
  chatbotMessage,
  chatbotMessageEntityReference,
  document,
  interview,
  propertyValue,
  comment,
  activityLog,
  retentionAudit,
  notificationOutbox,
  importRow,
  referral,
  award,
  awardReport,
  awardReportFile,
} from '../database/schema'
import { isPurgeEligible } from './retention'
import { deleteDraftsForEmail } from './application-drafts'
import { recordActivity } from './recordActivity'

// The two lookups below belong to Enterprise Edition modules (referrals, award
// management) but live here on purpose: erasure must find and delete that data
// in every edition, including a Community Edition instance whose database was
// once run with the Enterprise layer. They read core tables only.

/** Referral rows belonging to one person — by candidate id *or* by the address
 *  they were referred under, since an unconverted referral has no candidate. */
export function referralScopeForCandidate(candidateId: string, email: string) {
  return or(
    eq(referral.candidateId, candidateId),
    eq(referral.candidateEmail, email.trim().toLowerCase()),
  )!
}

/** Award ids and stored report-file keys for a set of applications. */
export async function awardStorageKeysForApplications(
  organizationId: string,
  applicationIds: readonly string[],
): Promise<{ awardIds: string[], storageKeys: string[] }> {
  if (applicationIds.length === 0) return { awardIds: [], storageKeys: [] }
  const awards = await db.query.award.findMany({
    where: and(eq(award.organizationId, organizationId), inArray(award.applicationId, [...applicationIds])),
    columns: { id: true },
  })
  const awardIds = awards.map(a => a.id)
  if (awardIds.length === 0) return { awardIds, storageKeys: [] }
  const reports = await db.query.awardReport.findMany({
    where: inArray(awardReport.awardId, awardIds),
    columns: { id: true },
  })
  if (reports.length === 0) return { awardIds, storageKeys: [] }
  const files = await db.query.awardReportFile.findMany({
    where: and(eq(awardReportFile.organizationId, organizationId), inArray(awardReportFile.reportId, reports.map(r => r.id))),
    columns: { storageKey: true },
  })
  return { awardIds, storageKeys: files.map(f => f.storageKey) }
}

export interface ErasureOptions {
  /** When true, compute and report what would be deleted but mutate nothing. */
  dryRun?: boolean
  /** Triggering user id, or null/undefined for scheduled cron runs. */
  actorId?: string | null
  /** Additional privacy-safe context persisted with the erasure audit row. */
  auditMetadata?: Record<string, number | string>
  /**
   * Automated retention only. When true, erasure proceeds ONLY if the candidate
   * is still quarantined and purge-eligible (past purge, not exempt) — re-checked
   * in JS before any destructive work AND enforced atomically inside the delete
   * transaction. This closes the reapplication race: a data subject who reapplies
   * (which restores them out of quarantine and attaches a fresh application) after
   * the sweep selected them must NOT be erased. Manual deletion leaves this off and
   * erases unconditionally. See [server/utils/candidate-retention.ts].
   */
  requirePurgeEligible?: boolean
  /** Reference time for eligibility checks; defaults to now. Pass the sweep's `now`. */
  now?: Date
}

export type ErasureStatus =
  | 'erased'
  | 'skipped_s3_failure'
  | 'skipped_not_eligible'
  | 'not_found'
  | 'would_erase'

/** Internal sentinel: thrown to roll back the delete transaction when the atomic
 *  purge guard finds the candidate is no longer eligible (e.g. just reapplied). */
class PurgeNoLongerEligibleError extends Error {}

export interface ErasureResult {
  candidateId: string
  status: ErasureStatus
  documents: number
  comments: number
  properties: number
  activityLogs: number
  chatbotMessages: number
  /** Queued recruiter emails carrying the candidate's name / message preview. */
  notifications: number
  /** Import staging rows holding the raw source record. */
  importRows: number
  /** Referral rows naming this person — including invites that never converted. */
  referrals: number
  s3Failures: number
  /** True when the candidate was erased but its audit row could not be written. */
  auditFailed?: boolean
  error?: string
}

export interface ErasureReport {
  dryRun: boolean
  processed: number
  erased: number
  skipped: number
  results: ErasureResult[]
}

/**
 * Permanently erase one or more candidates and their entire data graph + S3 objects.
 * Org-scoped: only candidates belonging to `orgId` are touched. Idempotent and
 * safe to retry — already-gone candidates report `not_found` and missing S3
 * objects delete silently.
 */
export async function eraseCandidates(
  orgId: string,
  candidateIds: string[],
  opts: ErasureOptions = {},
): Promise<ErasureReport> {
  const dryRun = opts.dryRun ?? false
  const actorId = opts.actorId ?? null
  const requirePurgeEligible = opts.requirePurgeEligible ?? false
  const now = opts.now ?? new Date()
  const results: ErasureResult[] = []

  for (const candidateId of candidateIds) {
    results.push(await eraseOne(
      orgId,
      candidateId,
      dryRun,
      actorId,
      opts.auditMetadata ?? {},
      requirePurgeEligible,
      now,
    ))
  }

  return {
    dryRun,
    processed: results.length,
    erased: results.filter(r => r.status === 'erased' || r.status === 'would_erase').length,
    skipped: results.filter(r =>
      r.status === 'skipped_s3_failure'
      || r.status === 'skipped_not_eligible'
      || r.status === 'not_found',
    ).length,
    results,
  }
}

async function eraseOne(
  orgId: string,
  candidateId: string,
  dryRun: boolean,
  actorId: string | null,
  auditMetadata: Record<string, number | string>,
  requirePurgeEligible: boolean,
  now: Date,
): Promise<ErasureResult> {
  // Confirm the candidate exists in THIS org (tenant isolation + idempotency).
  const existing = await db.query.candidate.findFirst({
    where: and(eq(candidate.id, candidateId), eq(candidate.organizationId, orgId)),
    columns: {
      id: true,
      // Needed to reach referral rows for this person that never became a
      // candidate record and so have nothing to cascade from.
      email: true,
      quarantinedAt: true,
      scheduledPurgeAt: true,
      retentionExemptUntil: true,
    },
  })

  if (!existing) {
    return blank(candidateId, 'not_found')
  }

  // Reapplication race, first line of defence: re-confirm eligibility in JS before
  // doing any destructive work. The atomic guard inside the transaction below is the
  // hard guarantee; this just shrinks the window in which S3 objects could be deleted
  // for a candidate that reapplied mid-sweep.
  if (requirePurgeEligible) {
    const stillEligible = existing.quarantinedAt !== null && isPurgeEligible({
      scheduledPurgeAt: existing.scheduledPurgeAt,
      exemptUntil: existing.retentionExemptUntil,
      now,
    })
    if (!stillEligible) {
      logInfo('retention.purge_skipped_not_eligible', { org_id: orgId, phase: 'pre_delete' })
      return blank(candidateId, 'skipped_not_eligible')
    }
  }

  // Gather everything tied to the candidate (org-scoped on every query).
  const docs = await db.query.document.findMany({
    where: and(eq(document.candidateId, candidateId), eq(document.organizationId, orgId)),
    columns: { id: true, storageKey: true },
  })
  const documentIds = docs.map(row => row.id)
  const applications = await db.query.application.findMany({
    where: and(eq(application.candidateId, candidateId), eq(application.organizationId, orgId)),
    columns: { id: true },
  })
  const applicationIds = applications.map(row => row.id)
  const conversationIds = applicationIds.length > 0
    ? (await db.query.candidateConversation.findMany({
        where: and(
          eq(candidateConversation.organizationId, orgId),
          inArray(candidateConversation.applicationId, applicationIds),
        ),
        columns: { id: true },
      })).map(row => row.id)
    : []
  const messageIds = conversationIds.length > 0
    ? (await db.query.candidateMessage.findMany({
        where: and(
          eq(candidateMessage.organizationId, orgId),
          inArray(candidateMessage.conversationId, conversationIds),
        ),
        columns: { id: true },
      })).map(row => row.id)
    : []
  const messageAttachments = messageIds.length > 0
    ? await db.query.candidateMessageAttachment.findMany({
        where: and(
          eq(candidateMessageAttachment.organizationId, orgId),
          inArray(candidateMessageAttachment.messageId, messageIds),
        ),
        columns: { storageKey: true },
      })
    : []
  const interviews = applicationIds.length > 0
    ? await db.query.interview.findMany({
        where: and(
          eq(interview.organizationId, orgId),
          inArray(interview.applicationId, applicationIds),
        ),
        columns: { id: true },
      })
    : []
  const interviewIds = interviews.map(row => row.id)
  // Award report files live under the candidate's prefix but are tracked by
  // their own rows; the award rows cascade with the application.
  const awardFiles = await awardStorageKeysForApplications(orgId, applicationIds)

  const chatbotReferenceScopes = [
    and(
      eq(chatbotMessageEntityReference.entityType, 'candidate'),
      eq(chatbotMessageEntityReference.entityId, candidateId),
    ),
    ...(applicationIds.length > 0
      ? [and(
          eq(chatbotMessageEntityReference.entityType, 'application'),
          inArray(chatbotMessageEntityReference.entityId, applicationIds),
        )]
      : []),
    ...(documentIds.length > 0
      ? [and(
          eq(chatbotMessageEntityReference.entityType, 'document'),
          inArray(chatbotMessageEntityReference.entityId, documentIds),
        )]
      : []),
  ]
  const chatbotReferences = await db.query.chatbotMessageEntityReference.findMany({
    where: and(
      eq(chatbotMessageEntityReference.organizationId, orgId),
      chatbotReferenceScopes.length === 1 ? chatbotReferenceScopes[0]! : or(...chatbotReferenceScopes),
    ),
    columns: { messageId: true },
  })
  let chatbotMessageIds = [...new Set(chatbotReferences.map(row => row.messageId))]
  let chatbotRows = chatbotMessageIds.length > 0
    ? await db.query.chatbotMessage.findMany({
        where: and(
          eq(chatbotMessage.organizationId, orgId),
          inArray(chatbotMessage.id, chatbotMessageIds),
        ),
        columns: { id: true, conversationId: true },
      })
    : []
  let chatbotConversationIds = [...new Set(chatbotRows.map(row => row.conversationId))]

  const commentScope = applicationIds.length > 0
    ? or(
        and(eq(comment.targetType, 'candidate'), eq(comment.targetId, candidateId)),
        and(eq(comment.targetType, 'application'), inArray(comment.targetId, applicationIds)),
      )
    : and(eq(comment.targetType, 'candidate'), eq(comment.targetId, candidateId))
  const propertyScope = applicationIds.length > 0
    ? or(
        and(eq(propertyValue.entityType, 'candidate'), eq(propertyValue.entityId, candidateId)),
        and(eq(propertyValue.entityType, 'application'), inArray(propertyValue.entityId, applicationIds)),
      )
    : and(eq(propertyValue.entityType, 'candidate'), eq(propertyValue.entityId, candidateId))
  const activityScopes = [
    and(eq(activityLog.resourceType, 'candidate'), eq(activityLog.resourceId, candidateId)),
    ...(applicationIds.length > 0
      ? [and(eq(activityLog.resourceType, 'application'), inArray(activityLog.resourceId, applicationIds))]
      : []),
    ...(interviewIds.length > 0
      ? [and(eq(activityLog.resourceType, 'interview'), inArray(activityLog.resourceId, interviewIds))]
      : []),
    ...(documentIds.length > 0
      ? [and(eq(activityLog.resourceType, 'document'), inArray(activityLog.resourceId, documentIds))]
      : []),
    ...(awardFiles.awardIds.length > 0
      ? [and(eq(activityLog.resourceType, 'award'), inArray(activityLog.resourceId, awardFiles.awardIds))]
      : []),
  ]
  const activityScope = activityScopes.length === 1 ? activityScopes[0]! : or(...activityScopes)

  // Queued recruiter emails embed the candidate's name and, for replies, a
  // preview of their message. Import staging rows hold the untouched source CSV
  // record (name, email, phone). Both outlive a plain candidate delete unless
  // erasure takes them explicitly — see C4 in the GDPR gap analysis.
  const outboxScope = eq(notificationOutbox.candidateId, candidateId)
  const importRowScope = or(
    eq(importRow.createdCandidateId, candidateId),
    eq(importRow.matchedCandidateId, candidateId),
  )

  // A referral holds the referred person's name and email in its own right —
  // an invite that never converted has no candidate row behind it, so a plain
  // cascade would leave it standing after erasure. See C4 in the GDPR gap
  // analysis: the same reasoning as the outbox and import staging rows.
  const referralScope = referralScopeForCandidate(candidateId, existing.email)

  const [commentRows, propertyRows, activityRows, outboxRows, importRows, referralRows] = await Promise.all([
    db.select({ id: comment.id }).from(comment).where(
      and(eq(comment.organizationId, orgId), commentScope),
    ),
    db.select({ id: propertyValue.id }).from(propertyValue).where(
      and(eq(propertyValue.organizationId, orgId), propertyScope),
    ),
    db.select({ id: activityLog.id }).from(activityLog).where(
      and(eq(activityLog.organizationId, orgId), activityScope),
    ),
    db.select({ id: notificationOutbox.id }).from(notificationOutbox).where(
      and(eq(notificationOutbox.organizationId, orgId), outboxScope),
    ),
    db.select({ id: importRow.id }).from(importRow).where(
      and(eq(importRow.organizationId, orgId), importRowScope),
    ),
    db.select({ id: referral.id }).from(referral).where(
      and(eq(referral.organizationId, orgId), referralScope),
    ),
  ])

  const counts = {
    documents: docs.length,
    comments: commentRows.length,
    properties: propertyRows.length,
    activityLogs: activityRows.length,
    chatbotMessages: chatbotRows.length,
    notifications: outboxRows.length,
    importRows: importRows.length,
    referrals: referralRows.length,
  }

  if (dryRun) {
    return { candidateId, status: 'would_erase', s3Failures: 0, ...counts }
  }

  // An unsent "save and continue later" draft under the same address holds
  // the same person's answers and files, without a candidate row behind it.
  await deleteDraftsForEmail(orgId, existing.email).catch((err) => {
    logWarn('retention.draft_delete_failed', {
      org_id: orgId,
      error_message: err instanceof Error ? err.message : String(err),
    })
  })

  // ── Step 1: delete S3 objects first ──
  let s3Failures = 0
  for (const storedFile of [...docs, ...messageAttachments, ...awardFiles.storageKeys.map(storageKey => ({ storageKey }))]) {
    try {
      await deleteFromS3(storedFile.storageKey)
    }
    catch (err) {
      s3Failures++
      logWarn('retention.s3_delete_failed', {
        org_id: orgId,
        error_message: err instanceof Error ? err.message : String(err),
      })
    }
  }

  // Abort DB deletion if any object failed — keep the storageKeys for a retry.
  if (s3Failures > 0) {
    const audited = await writeAudit(orgId, candidateId, 'erased', 'partial', actorId, {
      ...counts,
      s3Failures,
      ...auditMetadata,
    })
    return {
      candidateId,
      status: 'skipped_s3_failure',
      s3Failures,
      ...counts,
      auditFailed: !audited,
    }
  }

  // ── Step 2: delete the DB graph in one transaction ──
  // For automated retention, the candidate delete carries an atomic purge guard:
  // it only matches a row that is STILL quarantined, past purge, and not exempt.
  // If a reapplication restored the candidate after our pre-check, the delete
  // matches nothing and we throw to roll back the entire transaction — the
  // polymorphic deletes above are undone with it, so the restored candidate and
  // their new application survive intact.
  const purgeGuard = requirePurgeEligible
    ? and(
        isNotNull(candidate.quarantinedAt),
        lte(candidate.scheduledPurgeAt, now),
        or(isNull(candidate.retentionExemptUntil), lte(candidate.retentionExemptUntil, now)),
      )
    : undefined

  try {
    await db.transaction(async (tx) => {
      const lockTargets = [
        `candidate:${candidateId}`,
        ...applicationIds.map(id => `application:${id}`),
        ...documentIds.map(id => `document:${id}`),
      ].sort()
      for (const target of lockTargets) {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`chatbot-entity:${target}`}))`)
      }

      // Re-scan after taking the same locks used by chatbot persistence. A
      // response that finished while S3 cleanup was running is now included;
      // a later response waits, observes the deleted entity, and self-redacts.
      const currentReferences = await tx.query.chatbotMessageEntityReference.findMany({
        where: and(
          eq(chatbotMessageEntityReference.organizationId, orgId),
          chatbotReferenceScopes.length === 1 ? chatbotReferenceScopes[0]! : or(...chatbotReferenceScopes),
        ),
        columns: { messageId: true },
      })
      chatbotMessageIds = [...new Set(currentReferences.map(row => row.messageId))]
      chatbotRows = chatbotMessageIds.length > 0
        ? await tx.query.chatbotMessage.findMany({
            where: and(
              eq(chatbotMessage.organizationId, orgId),
              inArray(chatbotMessage.id, chatbotMessageIds),
            ),
            columns: { id: true, conversationId: true },
          })
        : []
      chatbotConversationIds = [...new Set(chatbotRows.map(row => row.conversationId))]
      counts.chatbotMessages = chatbotRows.length

      await tx.delete(comment).where(
        and(eq(comment.organizationId, orgId), commentScope),
      )
      await tx.delete(propertyValue).where(
        and(eq(propertyValue.organizationId, orgId), propertyScope),
      )
      await tx.delete(activityLog).where(
        and(eq(activityLog.organizationId, orgId), activityScope),
      )
      // Deleted explicitly rather than left to the FK cascade so the rows are
      // counted and visible in dry runs.
      await tx.delete(notificationOutbox).where(
        and(eq(notificationOutbox.organizationId, orgId), outboxScope),
      )
      await tx.delete(importRow).where(
        and(eq(importRow.organizationId, orgId), importRowScope),
      )
      await tx.delete(referral).where(
        and(eq(referral.organizationId, orgId), referralScope),
      )
      if (chatbotMessageIds.length > 0) {
        await tx.update(chatbotMessage)
          .set({
            content: '[Redacted because this message referenced erased candidate data.]',
            reasoning: null,
            toolCalls: null,
            sources: null,
            attachments: null,
          })
          .where(and(
            eq(chatbotMessage.organizationId, orgId),
            inArray(chatbotMessage.id, chatbotMessageIds),
          ))
        await tx.delete(chatbotMessageEntityReference).where(and(
          eq(chatbotMessageEntityReference.organizationId, orgId),
          inArray(chatbotMessageEntityReference.messageId, chatbotMessageIds),
        ))
      }
      if (chatbotConversationIds.length > 0) {
        // A cached preview can duplicate the redacted assistant content.
        await tx.update(chatbotConversation)
          .set({ lastMessagePreview: null, updatedAt: new Date() })
          .where(and(
            eq(chatbotConversation.organizationId, orgId),
            inArray(chatbotConversation.id, chatbotConversationIds),
          ))
      }
      // Cascades application → responses / interviews / scores / analysis / source, and documents.
      const deleted = await tx.delete(candidate).where(
        and(eq(candidate.id, candidateId), eq(candidate.organizationId, orgId), purgeGuard),
      ).returning({ id: candidate.id })

      if (requirePurgeEligible && deleted.length === 0) {
        throw new PurgeNoLongerEligibleError()
      }
    })
  }
  catch (err) {
    if (err instanceof PurgeNoLongerEligibleError) {
      // Lost the race to a reapplication between the pre-check and the transaction.
      // DB is intact (rolled back). NOTE: S3 objects for the candidate's prior
      // documents were already deleted in Step 1; this residual window is tiny but
      // non-zero. The candidate record and any new application are preserved.
      logWarn('retention.purge_skipped_reapplied', { org_id: orgId, candidate_id: candidateId })
      return blank(candidateId, 'skipped_not_eligible')
    }
    throw err
  }

  const audited = await writeAudit(orgId, candidateId, 'erased', 'success', actorId, {
    ...counts,
    ...auditMetadata,
  })
  logInfo('retention.candidate_erased', { org_id: orgId, ...counts })

  // The erasure itself stays on the activity timeline: who did it (or that the
  // retention sweep did) and when. Written after the candidate's own entries
  // were deleted, and it carries no personal data — only the opaque id, which
  // no longer resolves to anyone.
  await recordActivity({
    organizationId: orgId,
    actorId: actorId ?? null,
    action: 'deleted',
    resourceType: 'candidate',
    resourceId: candidateId,
    metadata: { erased: true, automatic: !actorId },
  })

  return { candidateId, status: 'erased', s3Failures: 0, ...counts, auditFailed: !audited }
}

async function writeAudit(
  orgId: string,
  candidateId: string,
  action: 'erased' | 'quarantined' | 'restored' | 'exempted' | 'unexempted' | 'exported',
  result: string,
  actorId: string | null,
  metadata: Record<string, number | string>,
): Promise<boolean> {
  try {
    await db.insert(retentionAudit).values({
      organizationId: orgId,
      candidateId,
      action,
      result,
      actorId,
      metadata,
    })
    return true
  }
  catch (err) {
    // A missing audit trail for an irreversible erasure is a compliance problem,
    // not a warning — escalate to error so it is alerted on, and report back to
    // the caller (the result carries `auditFailed`) rather than swallowing it.
    logError('retention.audit_write_failed', {
      org_id: orgId,
      candidate_id: candidateId,
      action,
      error_message: err instanceof Error ? err.message : String(err),
    })
    return false
  }
}

/** Re-exported so endpoints can record quarantine/restore/exempt without duplicating the helper. */
export { writeAudit as recordRetentionAudit }

function blank(candidateId: string, status: ErasureStatus): ErasureResult {
  return {
    candidateId,
    status,
    documents: 0,
    comments: 0,
    properties: 0,
    activityLogs: 0,
    chatbotMessages: 0,
    notifications: 0,
    importRows: 0,
    referrals: 0,
    s3Failures: 0,
  }
}

// ─────────────────────────────────────────────
// Application-scoped erasure
// ─────────────────────────────────────────────

export interface ApplicationErasureResult {
  applicationId: string
  comments: number
  properties: number
  activityLogs: number
  chatbotMessages: number
  /** Attachment objects removed from S3. */
  attachments: number
  s3Failures: number
}

/**
 * Permanently erase ONE application and everything scoped to it, leaving the
 * candidate record and candidate documents in place.
 *
 * This exists so `DELETE /api/applications/:id` cannot drift from candidate
 * erasure again. The route used to re-implement the delete and, in doing so,
 * missed two things this handles: the `activity_log` rows for the application
 * and its interviews (which link by id with no FK, so nothing cascades them),
 * and the chatbot messages that quote the application — a deleted application
 * otherwise stayed readable in the assistant's memory and on the timeline.
 *
 * Ordering matches `eraseCandidates`: S3 objects go first, because
 * `candidateMessageAttachment.storageKey` is the only handle on the object and
 * losing the row would orphan it permanently. If any object fails to delete,
 * the DB rows are left alone so the caller can retry.
 *
 * The caller keeps responsibility for authorization, the scheduled-interview
 * guard, calendar cancellation, and the activity record of the deletion itself.
 */
export async function eraseApplication(
  orgId: string,
  applicationId: string,
): Promise<ApplicationErasureResult> {
  const conversationIds = (await db.query.candidateConversation.findMany({
    where: and(
      eq(candidateConversation.organizationId, orgId),
      eq(candidateConversation.applicationId, applicationId),
    ),
    columns: { id: true },
  })).map(row => row.id)

  const messageIds = conversationIds.length > 0
    ? (await db.query.candidateMessage.findMany({
        where: and(
          eq(candidateMessage.organizationId, orgId),
          inArray(candidateMessage.conversationId, conversationIds),
        ),
        columns: { id: true },
      })).map(row => row.id)
    : []

  const messageAttachments = messageIds.length > 0
    ? await db.query.candidateMessageAttachment.findMany({
        where: and(
          eq(candidateMessageAttachment.organizationId, orgId),
          inArray(candidateMessageAttachment.messageId, messageIds),
        ),
        columns: { storageKey: true },
      })
    : []

  const interviewIds = (await db.query.interview.findMany({
    where: and(
      eq(interview.organizationId, orgId),
      eq(interview.applicationId, applicationId),
    ),
    columns: { id: true },
  })).map(row => row.id)

  const chatbotReferenceScopes = [
    and(
      eq(chatbotMessageEntityReference.entityType, 'application'),
      eq(chatbotMessageEntityReference.entityId, applicationId),
    ),
  ]

  const awardFiles = await awardStorageKeysForApplications(orgId, [applicationId])

  const commentScope = and(
    eq(comment.targetType, 'application'),
    eq(comment.targetId, applicationId),
  )
  const propertyScope = and(
    eq(propertyValue.entityType, 'application'),
    eq(propertyValue.entityId, applicationId),
  )
  const activityScopes = [
    and(eq(activityLog.resourceType, 'application'), eq(activityLog.resourceId, applicationId)),
    ...(interviewIds.length > 0
      ? [and(eq(activityLog.resourceType, 'interview'), inArray(activityLog.resourceId, interviewIds))]
      : []),
    ...(awardFiles.awardIds.length > 0
      ? [and(eq(activityLog.resourceType, 'award'), inArray(activityLog.resourceId, awardFiles.awardIds))]
      : []),
  ]
  const activityScope = activityScopes.length === 1 ? activityScopes[0]! : or(...activityScopes)

  const [commentRows, propertyRows, activityRows] = await Promise.all([
    db.select({ id: comment.id }).from(comment).where(
      and(eq(comment.organizationId, orgId), commentScope),
    ),
    db.select({ id: propertyValue.id }).from(propertyValue).where(
      and(eq(propertyValue.organizationId, orgId), propertyScope),
    ),
    db.select({ id: activityLog.id }).from(activityLog).where(
      and(eq(activityLog.organizationId, orgId), activityScope),
    ),
  ])

  // ── Step 1: S3 objects first ──
  let s3Failures = 0
  for (const attachment of [...messageAttachments, ...awardFiles.storageKeys.map(storageKey => ({ storageKey }))]) {
    try {
      await deleteFromS3(attachment.storageKey)
    }
    catch (err) {
      s3Failures++
      logWarn('application.attachment_delete_failed', {
        organization_id: orgId,
        application_id: applicationId,
        error_message: err instanceof Error ? err.message : String(err),
      })
    }
  }

  if (s3Failures > 0) {
    throw createError({
      statusCode: 502,
      statusMessage: 'Could not delete all attachments from storage; nothing was deleted. Try again.',
    })
  }

  // ── Step 2: the DB graph in one transaction ──
  let chatbotMessageCount = 0

  await db.transaction(async (tx) => {
    // Same advisory locks the chatbot's own persistence takes, so a response
    // still being written is either included here or self-redacts afterwards.
    for (const target of [`application:${applicationId}`]) {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`chatbot-entity:${target}`}))`)
    }

    const references = await tx.query.chatbotMessageEntityReference.findMany({
      where: and(
        eq(chatbotMessageEntityReference.organizationId, orgId),
        chatbotReferenceScopes[0]!,
      ),
      columns: { messageId: true },
    })
    const chatbotMessageIds = [...new Set(references.map(row => row.messageId))]
    const chatbotRows = chatbotMessageIds.length > 0
      ? await tx.query.chatbotMessage.findMany({
          where: and(
            eq(chatbotMessage.organizationId, orgId),
            inArray(chatbotMessage.id, chatbotMessageIds),
          ),
          columns: { id: true, conversationId: true },
        })
      : []
    const chatbotConversationIds = [...new Set(chatbotRows.map(row => row.conversationId))]
    chatbotMessageCount = chatbotRows.length

    await tx.delete(comment).where(
      and(eq(comment.organizationId, orgId), commentScope),
    )
    await tx.delete(propertyValue).where(
      and(eq(propertyValue.organizationId, orgId), propertyScope),
    )
    await tx.delete(activityLog).where(
      and(eq(activityLog.organizationId, orgId), activityScope),
    )

    if (chatbotMessageIds.length > 0) {
      await tx.update(chatbotMessage)
        .set({
          content: '[Redacted because this message referenced erased candidate data.]',
          reasoning: null,
          toolCalls: null,
          sources: null,
          attachments: null,
        })
        .where(and(
          eq(chatbotMessage.organizationId, orgId),
          inArray(chatbotMessage.id, chatbotMessageIds),
        ))
      await tx.delete(chatbotMessageEntityReference).where(and(
        eq(chatbotMessageEntityReference.organizationId, orgId),
        inArray(chatbotMessageEntityReference.messageId, chatbotMessageIds),
      ))
    }
    if (chatbotConversationIds.length > 0) {
      await tx.update(chatbotConversation)
        .set({ lastMessagePreview: null, updatedAt: new Date() })
        .where(and(
          eq(chatbotConversation.organizationId, orgId),
          inArray(chatbotConversation.id, chatbotConversationIds),
        ))
    }

    // Cascades responses, interviews, criterion scores, analysis runs, source,
    // conversations and their messages / attachment rows.
    const deleted = await tx.delete(application)
      .where(and(eq(application.id, applicationId), eq(application.organizationId, orgId)))
      .returning({ id: application.id })
    if (deleted.length === 0) {
      throw createError({ statusCode: 404, statusMessage: 'Application not found' })
    }
  })

  return {
    applicationId,
    comments: commentRows.length,
    properties: propertyRows.length,
    activityLogs: activityRows.length,
    chatbotMessages: chatbotMessageCount,
    attachments: messageAttachments.length,
    s3Failures: 0,
  }
}
