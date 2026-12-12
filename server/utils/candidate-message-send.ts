import { and, desc, eq, isNull, sql } from 'drizzle-orm'
import {
  application,
  candidateConversation,
  candidateMessage,
  candidateMessageAttachment,
} from '~~/server/database/schema'
import { sendCandidateMessageEmail } from '~~/server/utils/email'
import { candidateMessageSenderName } from '~~/server/utils/workspace'
import { assertOutboundMessageLimit } from '~~/server/utils/candidate-message-rate-limit'
import { reportUpsellSignal } from '~~/server/utils/billing/upsell-signal'
import { deleteFromS3, downloadFromS3, uploadToS3 } from '~~/server/utils/s3'
import {
  conversationCapStartFor,
  FREE_PLAN_CANDIDATE_CONVERSATION_LIMIT,
  type BillingTier,
} from '~~/shared/billing'
import {
  canSendIntoConversation,
  countStartedConversations,
} from './candidate-message-allowance'
import {
  appendReference,
  candidateReplyAddress,
  normalizeEmailAddress,
  replySubject,
} from './candidate-messaging'
import type { ValidatedCandidateMessageAttachment } from './candidate-message-attachments'

/**
 * Sending one outbound message to a candidate: the conversation it belongs to,
 * the Free-plan allowance, the abuse cap, the provider call and the delivery
 * state written back onto the row.
 *
 * Lives here rather than in the endpoint because two callers need all of it —
 * `POST /api/candidate-messages/send` (one recruiter-written message, possibly
 * with attachments) and `POST /api/candidate-messages/bulk-send` (the same
 * message rendered for each of a selection of applicants). Bulk sending that
 * skipped any of these steps would be a second, quieter path around the caps.
 */
export interface SendCandidateMessageParams {
  organizationId: string
  /** The signed-in recruiter — named as the sender and recorded on the row. */
  sender: { id: string, name?: string | null, email: string }
  /** Resolved by the caller once per request via `assertPlanFeature`. */
  tier: BillingTier
  /** Reply domain from `requireCandidateMessagingConfig`. */
  replyDomain: string
  applicationId: string
  /** Client-supplied id that makes a retry of the same send idempotent. */
  requestId: string
  subject: string
  body: string
  attachments?: ValidatedCandidateMessageAttachment[]
}

export async function sendCandidateMessage(
  params: SendCandidateMessageParams,
): Promise<typeof candidateMessage.$inferSelect> {
  const orgId = params.organizationId
  const files = params.attachments ?? []

  const applicationRecord = await db.query.application.findFirst({
    where: and(eq(application.id, params.applicationId), eq(application.organizationId, orgId)),
    columns: { id: true },
    with: {
      candidate: { columns: { email: true, quarantinedAt: true } },
      job: { columns: { title: true } },
    },
  })
  if (!applicationRecord) throw createError({ statusCode: 404, statusMessage: 'Application not found' })
  if (applicationRecord.candidate.quarantinedAt) {
    throw createError({ statusCode: 409, statusMessage: 'Restore this candidate before sending a message' })
  }

  let conversation = await db.query.candidateConversation.findFirst({
    where: and(
      eq(candidateConversation.applicationId, params.applicationId),
      eq(candidateConversation.organizationId, orgId),
    ),
  })
  if (!conversation) {
    await db.insert(candidateConversation).values({
      organizationId: orgId,
      applicationId: params.applicationId,
    }).onConflictDoNothing({ target: candidateConversation.applicationId })
    conversation = await db.query.candidateConversation.findFirst({
      where: and(
        eq(candidateConversation.applicationId, params.applicationId),
        eq(candidateConversation.organizationId, orgId),
      ),
    })
  }
  if (!conversation) throw createError({ statusCode: 500, statusMessage: 'Could not create conversation' })

  const existing = await db.query.candidateMessage.findFirst({
    where: and(eq(candidateMessage.id, params.requestId), eq(candidateMessage.organizationId, orgId)),
  })
  if (existing && existing.conversationId !== conversation.id) {
    throw createError({ statusCode: 409, statusMessage: 'Request ID has already been used' })
  }
  if (existing?.providerMessageId) return existing

  // Abuse guard: cap outbound candidate emails per organization per rolling
  // hour. Independent of the Free-tier conversation cap (which meters product
  // usage) — this bounds how much mail one org can relay if a paid account is
  // hijacked. Shared with interview invitations via the same counter. Runs
  // after the idempotency check so retries don't consume budget.
  await assertOutboundMessageLimit(orgId)

  const latestMessage = await db.query.candidateMessage.findFirst({
    where: eq(candidateMessage.conversationId, conversation.id),
    orderBy: [desc(candidateMessage.createdAt)],
  })
  const latestInbound = await db.query.candidateMessage.findFirst({
    where: and(
      eq(candidateMessage.conversationId, conversation.id),
      eq(candidateMessage.direction, 'inbound'),
    ),
    orderBy: [desc(candidateMessage.createdAt)],
  })
  const subject = latestMessage ? replySubject(latestMessage.subject) : params.subject
  const references = appendReference(latestInbound?.references, latestInbound?.internetMessageId)
  const now = new Date()

  const alreadySent = await db.transaction(async (tx) => {
    // Serialize Free allowance reservations per organization so overlapping
    // sends cannot both claim the fifth and final conversation slot.
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`candidate-message:${orgId}`}))`,
    )

    const [current] = await tx.select().from(candidateMessage).where(and(
      eq(candidateMessage.id, params.requestId),
      eq(candidateMessage.organizationId, orgId),
    )).limit(1)

    if (current && current.conversationId !== conversation.id) {
      throw createError({ statusCode: 409, statusMessage: 'Request ID has already been used' })
    }
    if (current?.providerMessageId) return current

    // Replies into a started conversation are unlimited; only opening a new
    // conversation consumes one of the Free slots.
    if (!(await canSendIntoConversation(orgId, conversation.id, params.tier, tx))) {
      const used = await countStartedConversations(orgId, tx, conversationCapStartFor(params.tier))
      reportUpsellSignal({
        signal: 'free_allowance_exhausted',
        orgId,
        tier: params.tier,
        properties: {
          allowance_name: 'candidate_conversations',
          used,
          limit: FREE_PLAN_CANDIDATE_CONVERSATION_LIMIT,
        },
      })
      throw createError({
        statusCode: 402,
        statusMessage: `You've started all ${FREE_PLAN_CANDIDATE_CONVERSATION_LIMIT} free candidate conversations. Upgrade to Start to open more.`,
        data: {
          code: 'CANDIDATE_MESSAGE_LIMIT',
          tier: params.tier,
          used,
          limit: FREE_PLAN_CANDIDATE_CONVERSATION_LIMIT,
        },
      })
    }

    if (!current) {
      await tx.insert(candidateMessage).values({
        id: params.requestId,
        organizationId: orgId,
        conversationId: conversation.id,
        direction: 'outbound',
        status: 'queued',
        fromEmail: normalizeEmailAddress(env.RESEND_CANDIDATE_FROM_EMAIL),
        toEmail: normalizeEmailAddress(applicationRecord.candidate.email),
        subject,
        bodyText: params.body,
        inReplyTo: latestInbound?.internetMessageId,
        references,
        sentById: params.sender.id,
      })
      await tx.update(candidateConversation).set({ lastMessageAt: now, updatedAt: now })
        .where(eq(candidateConversation.id, conversation.id))
    } else {
      await tx.update(candidateMessage).set({
        status: 'queued',
        errorCode: null,
        errorMessage: null,
        failedAt: null,
        updatedAt: now,
      }).where(eq(candidateMessage.id, current.id))
    }

    return null
  })

  if (alreadySent) return alreadySent

  try {
    let attachments = await db.query.candidateMessageAttachment.findMany({
      where: and(
        eq(candidateMessageAttachment.messageId, params.requestId),
        eq(candidateMessageAttachment.organizationId, orgId),
      ),
    })
    if (attachments.length === 0 && files.length > 0) {
      attachments = await persistOutboundAttachments(orgId, params.requestId, files)
    }

    const emailAttachments = await Promise.all(attachments.map(async attachment => ({
      filename: attachment.filename,
      content: (await downloadFromS3(attachment.storageKey)).toString('base64'),
      contentType: attachment.mimeType,
    })))

    const result = await sendCandidateMessageEmail({
      to: applicationRecord.candidate.email,
      subject,
      text: params.body,
      replyTo: candidateReplyAddress(conversation.replyToken, params.replyDomain),
      senderName: await candidateMessageSenderName(orgId, params.sender),
      idempotencyKey: `candidate-message/${params.requestId}`,
      inReplyTo: latestInbound?.internetMessageId,
      references,
      organizationId: orgId,
      conversationId: conversation.id,
      messageId: params.requestId,
      attachments: emailAttachments,
    })
    const sentAt = new Date()
    // Only advance to "sent" if no provider status webhook has landed yet. A
    // delivered/bounced/failed event can match this row by its `message` tag and
    // write `providerStatusAt` before this post-send update runs; clobbering it
    // with "sent" would leave the recruiter seeing a false status forever.
    const [sent] = await db.update(candidateMessage).set({
      status: 'sent',
      fromEmail: normalizeEmailAddress(result.from),
      providerMessageId: result.id,
      sentAt,
      updatedAt: sentAt,
    }).where(and(
      eq(candidateMessage.id, params.requestId),
      eq(candidateMessage.organizationId, orgId),
      isNull(candidateMessage.providerStatusAt),
    )).returning()
    if (sent) return sent

    // A status webhook already advanced this row; return the authoritative state.
    const [current] = await db.select().from(candidateMessage).where(and(
      eq(candidateMessage.id, params.requestId),
      eq(candidateMessage.organizationId, orgId),
    )).limit(1)
    return current!
  }
  catch (error) {
    const failedAt = new Date()
    await db.update(candidateMessage).set({
      status: 'failed',
      failedAt,
      errorCode: 'send_failed',
      errorMessage: error instanceof Error ? error.message.slice(0, 1000) : 'Unknown send error',
      updatedAt: failedAt,
    }).where(and(eq(candidateMessage.id, params.requestId), eq(candidateMessage.organizationId, orgId)))
    logError('candidate_message.send_failed', {
      organization_id: orgId,
      conversation_id: conversation.id,
      error_message: error instanceof Error ? error.message : String(error),
    })
    throw createError({ statusCode: 502, statusMessage: 'Message could not be sent. It is safe to retry.' })
  }
}

async function persistOutboundAttachments(
  orgId: string,
  messageId: string,
  files: ValidatedCandidateMessageAttachment[],
) {
  const attemptedKeys: string[] = []
  try {
    return await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`candidate-message-attachments:${messageId}`}))`)
      const current = await tx.select().from(candidateMessageAttachment).where(and(
        eq(candidateMessageAttachment.messageId, messageId),
        eq(candidateMessageAttachment.organizationId, orgId),
      ))
      if (current.length > 0) return current

      const values = files.map((file) => {
        const id = crypto.randomUUID()
        return {
          id,
          organizationId: orgId,
          messageId,
          storageKey: `${orgId}/candidate-messages/${messageId}/${id}.${file.extension}`,
          filename: file.filename,
          mimeType: file.mimeType,
          sizeBytes: file.sizeBytes,
          data: file.data,
        }
      })
      for (const value of values) {
        attemptedKeys.push(value.storageKey)
        await uploadToS3(value.storageKey, value.data, value.mimeType)
      }
      return tx.insert(candidateMessageAttachment).values(values.map(({ data: _, ...value }) => value)).returning()
    })
  }
  catch (error) {
    await Promise.allSettled(attemptedKeys.map(key => deleteFromS3(key)))
    throw error
  }
}
