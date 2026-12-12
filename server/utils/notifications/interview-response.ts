import { enqueueNotification } from './enqueue'

export type RecruiterInterviewResponse = 'accepted' | 'declined' | 'tentative' | 'booked' | 'no_times'

/** Enqueue one bounded recruiter alert for each distinct candidate RSVP state. */
export async function enqueueInterviewResponseNotification(params: {
  organizationId: string
  /** Null for a booking request the candidate declined — no interview exists yet. */
  interviewId: string | null
  /** Dedupe scope when there is no interview (the booking request id). */
  bookingRequestId?: string | null
  /** Where the alert should link when there is no interview. */
  conversationId?: string | null
  candidateId: string
  candidateName: string
  jobTitle: string
  interviewTitle: string
  response: RecruiterInterviewResponse
}): Promise<void> {
  const scope = params.interviewId ?? params.bookingRequestId
  if (!scope) throw new Error('Interview response notification needs an interview or booking request')
  await enqueueNotification({
    organizationId: params.organizationId,
    type: 'interview_response',
    dedupeKey: `interview_response:${scope}:${params.response}`,
    candidateId: params.candidateId,
    payload: {
      ...(params.interviewId ? { interviewId: params.interviewId } : {}),
      ...(params.bookingRequestId ? { bookingRequestId: params.bookingRequestId } : {}),
      ...(params.conversationId ? { conversationId: params.conversationId } : {}),
      candidateName: params.candidateName,
      jobTitle: params.jobTitle,
      interviewTitle: params.interviewTitle,
      response: params.response,
    },
  })
}
