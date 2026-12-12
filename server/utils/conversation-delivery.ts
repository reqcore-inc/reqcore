import { and, desc, eq, isNull, sql } from 'drizzle-orm'
import { candidateConversation, candidateMessage } from '../database/schema'
import type { CandidateMessageKind } from '../../shared/candidate-messaging'
import { type BillingTier, tierUsesFreeAllowances } from '../../shared/billing'
import { canSendIntoConversation } from '~~/server/utils/candidate-message-allowance'
import { sendCandidateMessageEmail } from './email'
import { candidateMessageSenderName } from './workspace'
import { orgContentLanguage } from './emails/org-language'
import { assertOutboundMessageLimit } from './candidate-message-rate-limit'
import {
  appendReference,
  candidateReplyAddress,
  normalizeEmailAddress,
  replySubject,
} from '~~/server/utils/candidate-messaging'
import { requireCandidateMessagingConfig } from '~~/server/utils/candidate-messaging-config'
import type { ICalendarAttachment } from './ical'

/**
 * System-generated outbound conversation messages.
 *
 * Interview proposals, updates, cancellations, confirmations and booking links
 * all travel through the application's candidate conversation with the
 * recruiter as the visible sender. This module owns the parts they share —
 * finding or opening the conversation, threading, the Free conversation
 * allowance, the outbound cap, provider delivery and failure bookkeeping — so
 * each message kind only has to build its own body and attachments.
 *
 * Message state, delivery and calendar attachment are tracked separately: a
 * row is never reported as sent when only the interview record was created,
 * and a failed row stays visible and retryable in the inbox.
 */

export interface ConversationDelivery {
  messageId: string
  conversationId: string
  messageStatus: 'sent' | 'failed'
  calendarAttachmentStatus: 'attached' | 'failed' | 'not_applicable'
  errorCode: string | null
  errorMessage: string | null
  manualFallback: { to: string, subject: string, body: string } | null
}

export interface ConversationDeliveryInput {
  organizationId: string
  applicationId: string
  candidateEmail: string
  sender: { id: string, name?: string | null, email: string, emailVerified: boolean }
  tier: BillingTier
  /**
   * Skip the Free conversation cap. Updates to an interview already in
   * progress remain deliverable after the limit is reached.
   */
  bypassAllowance?: boolean
  kind: CandidateMessageKind
  interviewId?: string | null
  bookingRequestId?: string | null
  /** Subject used when the conversation has no messages yet. */
  initialSubject: string
  body: string
  actionLinks?: Array<{ label: string, url: string, emphasis?: boolean }>
  /**
   * Builds the calendar attachment. May throw: the message is then persisted
   * as failed with `calendar_attachment_failed` and nothing is sent.
   */
  buildCalendarAttachment?: () => ICalendarAttachment
  calendarSequence?: number | null
  /** Reuse this failed row instead of inserting a new one (retry). */
  retryMessageId?: string | null
  /** Runs after the provider accepted the message. */
  onSent?: (sentAt: Date) => Promise<void>
}

/** Find the application's conversation, opening it when this is the first message. */
export async function ensureCandidateConversation(organizationId: string, applicationId: string) {
  const where = and(
    eq(candidateConversation.applicationId, applicationId),
    eq(candidateConversation.organizationId, organizationId),
  )
  let conversation = await db.query.candidateConversation.findFirst({ where })
  if (!conversation) {
    await db.insert(candidateConversation).values({ organizationId, applicationId })
      .onConflictDoNothing({ target: candidateConversation.applicationId })
    conversation = await db.query.candidateConversation.findFirst({ where })
  }
  if (!conversation) throw createError({ statusCode: 500, statusMessage: 'Could not create candidate conversation' })
  return conversation
}

export async function deliverConversationMessage(input: ConversationDeliveryInput): Promise<ConversationDelivery> {
  assertEmailVerified(input.sender)

  // Abuse guard: every system message shares the outbound candidate-email
  // channel, so it counts against the same per-org rolling-hour cap. Throws
  // 429 when the org has relayed too much mail this hour. Fails safe — the
  // interview or booking request already persists and can be re-sent later.
  await assertOutboundMessageLimit(input.organizationId)

  const conversation = await ensureCandidateConversation(input.organizationId, input.applicationId)

  const [latestMessage, latestInbound] = await Promise.all([
    db.query.candidateMessage.findFirst({
      where: eq(candidateMessage.conversationId, conversation.id),
      orderBy: [desc(candidateMessage.createdAt)],
    }),
    db.query.candidateMessage.findFirst({
      where: and(eq(candidateMessage.conversationId, conversation.id), eq(candidateMessage.direction, 'inbound')),
      orderBy: [desc(candidateMessage.createdAt)],
    }),
  ])

  const subject = latestMessage ? replySubject(latestMessage.subject) : input.initialSubject
  const messageId = input.retryMessageId ?? crypto.randomUUID()
  const organizerEmail = normalizeEmailAddress(env.RESEND_CANDIDATE_FROM_EMAIL)
  const references = appendReference(latestInbound?.references, latestInbound?.internetMessageId)
  const hasCalendar = !!input.buildCalendarAttachment
  const calendarStatus = hasCalendar ? 'attached' : 'not_applicable'

  const failureContext = {
    id: messageId,
    conversationId: conversation.id,
    organizationId: input.organizationId,
    interviewId: input.interviewId ?? null,
    bookingRequestId: input.bookingRequestId ?? null,
    kind: input.kind,
    fromEmail: organizerEmail,
    toEmail: input.candidateEmail,
    subject,
    body: input.body,
    senderId: input.sender.id,
    sequence: input.calendarSequence ?? null,
    retry: !!input.retryMessageId,
  }

  let attachment: ICalendarAttachment | null = null
  if (input.buildCalendarAttachment) {
    try {
      attachment = input.buildCalendarAttachment()
    }
    catch (error) {
      const errorMessage = error instanceof Error ? error.message.slice(0, 1000) : 'Calendar invitation generation failed'
      await persistFailedMessage({ ...failureContext, calendarStatus: 'failed', errorCode: 'calendar_attachment_failed', errorMessage })
      return failedDelivery(messageId, conversation.id, 'failed', 'calendar_attachment_failed', errorMessage, input.candidateEmail, subject, input.body)
    }
  }

  const now = new Date()
  const reserved = await db.transaction(async (tx) => {
    if (!input.bypassAllowance && tierUsesFreeAllowances(input.tier)) {
      // A system message opens (or reuses) a candidate conversation. Sending
      // into an already-started conversation is unlimited; a first message
      // only goes through while the org has a free conversation slot left.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`candidate-message:${input.organizationId}`}))`)
      if (!(await canSendIntoConversation(input.organizationId, conversation.id, input.tier, tx))) return false
    }

    if (input.retryMessageId) {
      await tx.update(candidateMessage).set({
        status: 'queued',
        kind: input.kind,
        subject,
        bodyText: input.body,
        calendarAttachmentStatus: calendarStatus,
        calendarAttachmentError: null,
        errorCode: null,
        errorMessage: null,
        failedAt: null,
        updatedAt: now,
      }).where(eq(candidateMessage.id, messageId))
    }
    else {
      await tx.insert(candidateMessage).values({
        id: messageId,
        organizationId: input.organizationId,
        conversationId: conversation.id,
        direction: 'outbound',
        status: 'queued',
        fromEmail: organizerEmail,
        toEmail: normalizeEmailAddress(input.candidateEmail),
        subject,
        bodyText: input.body,
        kind: input.kind,
        interviewId: input.interviewId ?? null,
        bookingRequestId: input.bookingRequestId ?? null,
        calendarAttachmentStatus: calendarStatus,
        calendarSequence: input.calendarSequence ?? null,
        inReplyTo: latestInbound?.internetMessageId,
        references,
        sentById: input.sender.id,
      })
    }
    await tx.update(candidateConversation).set({ lastMessageAt: now, updatedAt: now })
      .where(eq(candidateConversation.id, conversation.id))
    return true
  })

  if (!reserved) {
    const errorMessage = 'Free candidate conversation limit reached. Upgrade to preserve replies, confirmations, calendar updates, and shared history.'
    await persistFailedMessage({ ...failureContext, calendarStatus, errorCode: 'candidate_message_limit', errorMessage })
    return failedDelivery(messageId, conversation.id, calendarStatus, 'candidate_message_limit', errorMessage, input.candidateEmail, subject, input.body)
  }

  try {
    const { replyDomain } = requireCandidateMessagingConfig()
    const sendResult = await sendCandidateMessageEmail({
      to: input.candidateEmail,
      subject,
      text: input.body,
      replyTo: candidateReplyAddress(conversation.replyToken, replyDomain),
      senderName: await candidateMessageSenderName(input.organizationId, input.sender),
      idempotencyKey: `candidate-message/${messageId}`,
      inReplyTo: latestInbound?.internetMessageId,
      references,
      organizationId: input.organizationId,
      conversationId: conversation.id,
      messageId,
      actionLinks: input.actionLinks,
      attachments: attachment ? [attachment] : undefined,
      // Only reaches the reply hint we append — the recruiter's own body and
      // action labels are sent through as written.
      language: await orgContentLanguage(input.organizationId),
    })
    const sentAt = new Date()
    // Only advance to "sent" if no provider status webhook has landed yet. A
    // delivered/bounced/failed event can match this row by its `message` tag and
    // write `providerStatusAt` before this post-send update runs; clobbering it
    // with "sent" would leave the recruiter seeing a false status forever.
    await Promise.all([
      db.update(candidateMessage).set({
        status: 'sent',
        fromEmail: normalizeEmailAddress(sendResult.from),
        providerMessageId: sendResult.id,
        sentAt,
        updatedAt: sentAt,
      }).where(and(eq(candidateMessage.id, messageId), isNull(candidateMessage.providerStatusAt))),
      input.onSent ? input.onSent(sentAt) : Promise.resolve(),
    ])
    return {
      messageId,
      conversationId: conversation.id,
      messageStatus: 'sent',
      calendarAttachmentStatus: calendarStatus,
      errorCode: null,
      errorMessage: null,
      manualFallback: null,
    }
  }
  catch (error) {
    const failedAt = new Date()
    const errorMessage = error instanceof Error ? error.message.slice(0, 1000) : 'Message could not be sent'
    await db.update(candidateMessage).set({
      status: 'failed',
      failedAt,
      errorCode: 'send_failed',
      errorMessage,
      updatedAt: failedAt,
    }).where(eq(candidateMessage.id, messageId))
    logError('conversation.delivery_failed', {
      organization_id: input.organizationId,
      conversation_id: conversation.id,
      message_kind: input.kind,
      interview_id: input.interviewId ?? null,
      booking_request_id: input.bookingRequestId ?? null,
      error_message: errorMessage,
    })
    return failedDelivery(messageId, conversation.id, calendarStatus, 'send_failed', errorMessage, input.candidateEmail, subject, input.body)
  }
}

async function persistFailedMessage(params: {
  id: string
  conversationId: string
  organizationId: string
  interviewId: string | null
  bookingRequestId: string | null
  kind: CandidateMessageKind
  fromEmail: string
  toEmail: string
  subject: string
  body: string
  senderId: string
  sequence: number | null
  calendarStatus: 'attached' | 'failed' | 'not_applicable'
  errorCode: string
  errorMessage: string
  retry: boolean
}) {
  const now = new Date()
  const values = {
    status: 'failed' as const,
    kind: params.kind,
    subject: params.subject,
    bodyText: params.body,
    calendarAttachmentStatus: params.calendarStatus,
    calendarAttachmentError: params.calendarStatus === 'failed' ? params.errorMessage : null,
    errorCode: params.errorCode,
    errorMessage: params.errorMessage,
    failedAt: now,
    updatedAt: now,
  }
  if (params.retry) {
    await db.update(candidateMessage).set(values).where(eq(candidateMessage.id, params.id))
  }
  else {
    await db.insert(candidateMessage).values({
      id: params.id,
      organizationId: params.organizationId,
      conversationId: params.conversationId,
      direction: 'outbound',
      ...values,
      fromEmail: params.fromEmail,
      toEmail: normalizeEmailAddress(params.toEmail),
      interviewId: params.interviewId,
      bookingRequestId: params.bookingRequestId,
      calendarSequence: params.sequence,
      sentById: params.senderId,
    })
  }
  await db.update(candidateConversation).set({ lastMessageAt: now, updatedAt: now })
    .where(eq(candidateConversation.id, params.conversationId))
}

function failedDelivery(
  messageId: string,
  conversationId: string,
  calendarAttachmentStatus: ConversationDelivery['calendarAttachmentStatus'],
  errorCode: string,
  errorMessage: string,
  to: string,
  subject: string,
  body: string,
): ConversationDelivery {
  return {
    messageId,
    conversationId,
    messageStatus: 'failed',
    calendarAttachmentStatus,
    errorCode,
    errorMessage,
    manualFallback: { to, subject, body },
  }
}

/**
 * Record a candidate-originated event (a booking, a response) as an inbound
 * message so it shows in the same thread as the emails, and bump the unread
 * badge. Must run inside the caller's transaction so it is serialized with
 * the state change it describes.
 */
export async function appendInboundSystemMessage(
  tx: Pick<typeof db, 'insert' | 'update' | 'query' | 'select'>,
  params: {
    organizationId: string
    conversationId: string
    candidateEmail: string
    fallbackSubject: string
    body: string
    kind: CandidateMessageKind
    interviewId?: string | null
    bookingRequestId?: string | null
    at: Date
  },
): Promise<void> {
  const latest = await tx.query.candidateMessage.findFirst({
    where: eq(candidateMessage.conversationId, params.conversationId),
    orderBy: [desc(candidateMessage.createdAt)],
    columns: { subject: true },
  })
  await tx.insert(candidateMessage).values({
    organizationId: params.organizationId,
    conversationId: params.conversationId,
    direction: 'inbound',
    status: 'delivered',
    fromEmail: normalizeEmailAddress(params.candidateEmail),
    toEmail: normalizeEmailAddress(env.RESEND_CANDIDATE_FROM_EMAIL),
    subject: latest ? replySubject(latest.subject) : params.fallbackSubject,
    bodyText: params.body,
    kind: params.kind,
    interviewId: params.interviewId ?? null,
    bookingRequestId: params.bookingRequestId ?? null,
    calendarAttachmentStatus: 'not_applicable',
    deliveredAt: params.at,
    createdAt: params.at,
    updatedAt: params.at,
  })
  await tx.update(candidateConversation).set({
    unreadCount: sql`${candidateConversation.unreadCount} + 1`,
    lastMessageAt: params.at,
    updatedAt: params.at,
  }).where(eq(candidateConversation.id, params.conversationId))
}
