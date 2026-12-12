import { and, eq } from 'drizzle-orm'
import { interviewBookingRequest } from '../../../database/schema'
import { bookingRequestIdParamSchema } from '../../../utils/schemas/interview'
import { bookingRequestEffectiveStatus } from '~~/shared/interview-booking'
import { sendBookingRequestMessage } from '../../../utils/interview-booking'

/** Retry a failed booking-link delivery (or re-send it as a reminder). */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { interview: ['update'] })
  assertEmailVerified(session.user)
  const orgId = session.session.activeOrganizationId
  const { id } = await getValidatedRouterParams(event, bookingRequestIdParamSchema.parse)

  const request = await db.query.interviewBookingRequest.findFirst({
    where: and(eq(interviewBookingRequest.id, id), eq(interviewBookingRequest.organizationId, orgId)),
    columns: { id: true, applicationId: true, status: true, expiresAt: true, slots: true, sentAt: true },
  })
  if (!request) throw createError({ statusCode: 404, statusMessage: 'Booking request not found' })
  await requireApplicationAccess(event, session, request.applicationId, 'schedule')
  if (bookingRequestEffectiveStatus(request) !== 'open') {
    throw createError({ statusCode: 409, statusMessage: 'Only an open booking request can be sent.' })
  }

  const tier = await assertPlanFeature(orgId, 'candidateMessaging')
  const delivery = await sendBookingRequestMessage({
    requestId: id,
    organizationId: orgId,
    sender: session.user,
    tier,
    retry: true,
    bypassAllowance: !!request.sentAt,
  })

  recordActivity({
    organizationId: orgId,
    actorId: session.user.id,
    action: 'updated',
    resourceType: 'interview_booking_request',
    resourceId: id,
    metadata: {
      action: delivery.messageStatus === 'sent' ? 'booking_link_sent' : 'booking_link_failed',
      messageId: delivery.messageId,
      errorCode: delivery.errorCode,
    },
  })

  return { success: delivery.messageStatus === 'sent', delivery }
})
