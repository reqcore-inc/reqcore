import { and, desc, eq } from 'drizzle-orm'
import { candidateMessage, interview, organization } from '../database/schema'
import type { BillingTier } from '../../shared/billing'
import { buildICalendarAttachment, generateCancellationICS, generateInterviewICS } from './ical'
import { buildResponseUrl } from './interview-token'
import { appBaseUrl } from './appUrl'
import { normalizeEmailAddress } from '~~/server/utils/candidate-messaging'
import { type ConversationDelivery, deliverConversationMessage } from './conversation-delivery'

type InterviewMessageKind = 'interview_proposal' | 'interview_update' | 'interview_cancellation' | 'interview_confirmation'

export type InterviewConversationDelivery = ConversationDelivery

const TYPE_LABELS: Record<string, string> = {
  video: 'Video interview',
  phone: 'Phone interview',
  in_person: 'In-person interview',
  technical: 'Technical interview',
  panel: 'Panel interview',
  take_home: 'Take-home interview',
}

/**
 * Candidate-facing links. Delegates to the shared resolver rather than
 * repeating the chain: this used to fall back to `https://reqcore.com`, which
 * on a customer's own instance would send their candidates to our domain.
 */
function publicBaseUrl(): string {
  return appBaseUrl()
}

export function formatInterviewSchedule(date: Date, timezone: string): { date: string, time: string } {
  return {
    date: date.toLocaleDateString('en-US', {
      weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: timezone,
    }),
    time: date.toLocaleTimeString('en-US', {
      hour: 'numeric', minute: '2-digit', timeZoneName: 'short', timeZone: timezone,
    }),
  }
}

export function buildInterviewConversationBody(params: {
  kind: InterviewMessageKind
  candidateFirstName: string
  title: string
  type: string
  date: string
  time: string
  duration: number
  location: string | null
  interviewers: string[] | null
  personalNote: string | null
}): string {
  const heading = params.kind === 'interview_cancellation'
    ? `The ${params.title} has been cancelled.`
    : params.kind === 'interview_update'
      ? `The details for ${params.title} have been updated.`
      : params.kind === 'interview_confirmation'
        ? `Your ${params.title} is confirmed. Thanks for picking a time.`
        : `We'd like to invite you to ${params.title}.`

  const lines = [
    `Hi ${params.candidateFirstName},`,
    '',
    heading,
  ]

  if (params.kind !== 'interview_cancellation') {
    lines.push(
      '',
      `Date: ${params.date}`,
      `Time: ${params.time}`,
      `Duration: ${params.duration} minutes`,
      `Format: ${TYPE_LABELS[params.type] ?? params.type}`,
      ...(params.location ? [`Location: ${params.location}`] : []),
      ...(params.interviewers?.length ? [`Interviewers: ${params.interviewers.join(', ')}`] : []),
      ...(params.personalNote ? ['', params.personalNote] : []),
      '',
      params.kind === 'interview_confirmation'
        ? 'The calendar invitation is attached. If something changes, use the button in this email or simply reply.'
        : 'Use the response button in this email. The calendar event is for scheduling.',
    )
  }

  return lines.join('\n')
}

/**
 * Send an interview lifecycle message (proposal, update, cancellation or, for
 * self-service bookings, confirmation) through the candidate conversation
 * with an ICS attachment. Which kind goes out is derived from the interview's
 * state unless the caller pins it.
 */
export async function sendInterviewConversationMessage(params: {
  interviewId: string
  organizationId: string
  sender: { id: string, name?: string | null, email: string, emailVerified: boolean }
  tier: BillingTier
  bypassAllowance?: boolean
  retry?: boolean
  kind?: 'interview_confirmation'
}): Promise<InterviewConversationDelivery> {
  assertEmailVerified(params.sender)

  const record = await db.query.interview.findFirst({
    where: and(eq(interview.id, params.interviewId), eq(interview.organizationId, params.organizationId)),
    with: {
      application: {
        with: {
          candidate: { columns: { firstName: true, lastName: true, email: true, quarantinedAt: true } },
          job: { columns: { title: true } },
        },
      },
    },
  })
  if (!record) throw createError({ statusCode: 404, statusMessage: 'Interview not found' })
  if (record.application.candidate.quarantinedAt) {
    throw createError({ statusCode: 409, statusMessage: 'Restore this candidate before sending an interview proposal' })
  }

  const org = await db.query.organization.findFirst({
    where: eq(organization.id, params.organizationId),
    columns: { name: true },
  })
  if (!org) throw createError({ statusCode: 404, statusMessage: 'Organization not found' })

  const latestInterviewMessage = await db.query.candidateMessage.findFirst({
    where: eq(candidateMessage.interviewId, record.id),
    orderBy: [desc(candidateMessage.createdAt)],
  })

  const retryMessage = params.retry && latestInterviewMessage?.status === 'failed'
    ? latestInterviewMessage
    : null
  const kind: InterviewMessageKind = params.kind
    ?? (record.status === 'cancelled'
      ? 'interview_cancellation'
      : record.invitationSentAt
        ? 'interview_update'
        : 'interview_proposal')
  const sequence = retryMessage?.calendarSequence
    ?? ((latestInterviewMessage?.calendarSequence ?? -1) + 1)
  const scheduledAt = new Date(record.scheduledAt)
  const schedule = formatInterviewSchedule(scheduledAt, record.timezone || 'UTC')
  const responseUrl = kind === 'interview_cancellation'
    ? null
    : buildResponseUrl(publicBaseUrl(), record.id, env.BETTER_AUTH_SECRET)
  const body = buildInterviewConversationBody({
    kind,
    candidateFirstName: record.application.candidate.firstName,
    title: record.title,
    type: record.type,
    date: schedule.date,
    time: schedule.time,
    duration: record.duration,
    location: record.location,
    interviewers: record.interviewers,
    personalNote: record.personalNote,
  })
  const candidateName = `${record.application.candidate.firstName} ${record.application.candidate.lastName}`
  const organizerEmail = normalizeEmailAddress(env.RESEND_CANDIDATE_FROM_EMAIL)

  return deliverConversationMessage({
    organizationId: params.organizationId,
    applicationId: record.applicationId,
    candidateEmail: record.application.candidate.email,
    sender: params.sender,
    tier: params.tier,
    bypassAllowance: params.bypassAllowance,
    kind,
    interviewId: record.id,
    initialSubject: kind === 'interview_confirmation'
      ? `Interview confirmed: ${record.application.job.title}`
      : `Interview invitation: ${record.application.job.title}`,
    body,
    actionLinks: responseUrl
      ? [{
          label: kind === 'interview_confirmation' ? 'Manage your interview' : 'Respond to invitation',
          url: responseUrl,
          emphasis: true,
        }]
      : undefined,
    calendarSequence: sequence,
    retryMessageId: retryMessage?.id ?? null,
    buildCalendarAttachment: () => {
      const ics = kind === 'interview_cancellation'
        ? generateCancellationICS({
            interviewId: record.id,
            summary: record.title,
            startTime: scheduledAt,
            durationMinutes: record.duration,
            organizerName: params.sender.name || org.name,
            organizerEmail,
            attendeeEmail: record.application.candidate.email,
            attendeeName: candidateName,
            sequence: Math.max(0, sequence - 1),
          })
        : generateInterviewICS({
            interviewId: record.id,
            summary: record.title,
            description: `${record.title}\n${record.application.job.title}\n${body}`,
            startTime: scheduledAt,
            durationMinutes: record.duration,
            location: record.location,
            organizerName: params.sender.name || org.name,
            organizerEmail,
            attendeeEmail: record.application.candidate.email,
            attendeeName: candidateName,
            sequence,
          })
      return buildICalendarAttachment(ics, kind === 'interview_cancellation' ? 'CANCEL' : 'REQUEST')
    },
    onSent: async (sentAt) => {
      if (kind === 'interview_cancellation') return
      await db.update(interview).set({ invitationSentAt: sentAt, updatedAt: sentAt }).where(eq(interview.id, record.id))
    },
  })
}
