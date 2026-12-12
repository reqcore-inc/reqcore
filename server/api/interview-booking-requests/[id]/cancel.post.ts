import { and, eq } from 'drizzle-orm'
import { interviewBookingRequest } from '../../../database/schema'
import { bookingRequestIdParamSchema, cancelBookingRequestSchema } from '../../../utils/schemas/interview'
import { bookingRequestEffectiveStatus } from '~~/shared/interview-booking'
import { deliverConversationMessage } from '../../../utils/conversation-delivery'
import { claimOpenBookingRequest, lockBookingRequest, serializeBookingRequest } from '../../../utils/interview-booking'

/**
 * POST /api/interview-booking-requests/:id/cancel
 *
 * Withdraw a booking link. The link stops working immediately. The candidate
 * is only emailed when `notifyCandidate` is set — the UI states which it is
 * before the recruiter confirms.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { interview: ['update'] })
  const orgId = session.session.activeOrganizationId
  const { id } = await getValidatedRouterParams(event, bookingRequestIdParamSchema.parse)
  const body = await readValidatedBody(event, cancelBookingRequestSchema.parse)

  const request = await db.query.interviewBookingRequest.findFirst({
    where: and(eq(interviewBookingRequest.id, id), eq(interviewBookingRequest.organizationId, orgId)),
    with: {
      application: {
        with: { candidate: { columns: { firstName: true, email: true, quarantinedAt: true } } },
      },
    },
  })
  if (!request) throw createError({ statusCode: 404, statusMessage: 'Booking request not found' })
  await requireApplicationAccess(event, session, request.applicationId, 'schedule')
  if (request.status === 'booked') {
    throw createError({ statusCode: 409, statusMessage: 'This request has already been booked. Cancel the interview instead.' })
  }
  if (request.status === 'cancelled') {
    return { ...serializeBookingRequest(request), delivery: null }
  }

  const notify = body.notifyCandidate === true && bookingRequestEffectiveStatus(request) === 'open'
  if (notify) assertEmailVerified(session.user)
  const tier = notify ? await assertPlanFeature(orgId, 'candidateMessaging') : null
  if (notify && request.application.candidate.quarantinedAt) {
    throw createError({ statusCode: 409, statusMessage: 'Restore this candidate before sending a message' })
  }

  // The checks above ran against a read taken before the dialog was confirmed.
  // The candidate may have booked or declined in that window, so the actual
  // withdrawal is a guarded transition under the shared booking-request lock —
  // losing the race must leave their choice, and their interview, intact.
  const now = new Date()
  const { row: updated, withdrawn } = await db.transaction(async (tx) => {
    await lockBookingRequest(tx, id)
    const claimed = await claimOpenBookingRequest(tx, id, { status: 'cancelled', cancelledAt: now, updatedAt: now }, orgId)
    if (claimed) return { row: claimed, withdrawn: true }

    const [current] = await tx.select()
      .from(interviewBookingRequest)
      .where(and(eq(interviewBookingRequest.id, id), eq(interviewBookingRequest.organizationId, orgId)))
      .limit(1)
    if (!current) throw createError({ statusCode: 404, statusMessage: 'Booking request not found' })
    // Withdrawing an already-withdrawn link is a no-op, not an error.
    if (current.status === 'cancelled') return { row: current, withdrawn: false }
    throw createError({
      statusCode: 409,
      statusMessage: current.status === 'booked'
        ? 'This request has already been booked. Cancel the interview instead.'
        : 'The candidate has already replied that none of these times work.',
    })
  })
  // Lost the race to a concurrent withdrawal: no second message, no second entry.
  if (!withdrawn) return { ...serializeBookingRequest(updated, now), delivery: null }

  const delivery = notify
    ? await deliverConversationMessage({
        organizationId: orgId,
        applicationId: request.applicationId,
        candidateEmail: request.application.candidate.email,
        sender: session.user,
        tier: tier!,
        // The booking link already opened this conversation.
        bypassAllowance: true,
        kind: 'message',
        bookingRequestId: request.id,
        initialSubject: `Interview times: ${request.title}`,
        body: [
          `Hi ${request.application.candidate.firstName},`,
          '',
          `We've withdrawn the times we offered for ${request.title}. The booking link no longer works — we'll be in touch with new times shortly.`,
        ].join('\n'),
      })
    : null

  recordActivity({
    organizationId: orgId,
    actorId: session.user.id,
    action: 'status_changed',
    resourceType: 'interview_booking_request',
    resourceId: id,
    metadata: {
      from: request.status,
      to: 'cancelled',
      candidateNotified: !!delivery,
      messageStatus: delivery?.messageStatus ?? 'not_required',
    },
  })

  return { ...serializeBookingRequest(updated, now), delivery }
})
