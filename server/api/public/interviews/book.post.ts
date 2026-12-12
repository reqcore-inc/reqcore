import { publicBookingActionSchema } from '../../../utils/schemas/interview'
import { verifyBookingToken } from '../../../utils/interview-token'
import { createRateLimiter } from '../../../utils/rateLimit'
import { isValidTimeZone } from '~~/shared/interview-booking'
import {
  BookingRequestClosedError,
  BookingSlotUnavailableError,
  bookInterviewSlot,
  declineBookingRequest,
  loadBookingRequest,
} from '../../../utils/interview-booking'

const limiter = createRateLimiter({ windowMs: 60_000, maxRequests: 15 })

/**
 * POST /api/public/interviews/book
 *   { token, action: 'book', slot, timezone? }  — book one of the offered times
 *   { token, action: 'none', note? }            — none of the times work
 *
 * No authentication — the signed token is the credential. Both actions land
 * in the candidate conversation; booking also creates the interview, syncs the
 * hiring team's calendar and sends the ICS confirmation.
 */
export default defineEventHandler(async (event) => {
  await limiter(event)
  const body = await readValidatedBody(event, publicBookingActionSchema.parse)

  const payload = verifyBookingToken(body.token, env.BETTER_AUTH_SECRET)
  if (!payload) throw createError({ statusCode: 400, statusMessage: 'Invalid or expired link' })

  const request = await loadBookingRequest(payload.id)
  if (!request) throw createError({ statusCode: 404, statusMessage: 'Booking request not found' })
  if (request.application.candidate.quarantinedAt) {
    throw createError({ statusCode: 409, statusMessage: 'This booking link is no longer active.', data: { code: 'BOOKING_CLOSED', status: 'cancelled' } })
  }

  try {
    if (body.action === 'none') {
      await declineBookingRequest({ request, note: body.note })
      return { success: true, outcome: 'declined' as const }
    }

    const outcome = await bookInterviewSlot({
      request,
      slot: body.slot,
      candidateTimezone: body.timezone && isValidTimeZone(body.timezone) ? body.timezone : null,
    })
    return {
      success: true,
      outcome: 'booked' as const,
      interview: {
        scheduledAt: outcome.scheduledAt,
        duration: request.duration,
        title: request.title,
        type: request.type,
        location: request.location,
      },
      confirmationSent: outcome.confirmation?.messageStatus === 'sent',
    }
  }
  catch (error) {
    if (error instanceof BookingRequestClosedError) {
      throw createError({
        statusCode: 409,
        statusMessage: error.status === 'booked'
          ? 'A time has already been booked for this interview.'
          : 'This booking link is no longer active.',
        data: { code: 'BOOKING_CLOSED', status: error.status },
      })
    }
    if (error instanceof BookingSlotUnavailableError) {
      throw createError({
        statusCode: 409,
        statusMessage: 'That time was just taken. Please pick another.',
        data: { code: 'SLOT_UNAVAILABLE', slots: error.remainingSlots },
      })
    }
    throw error
  }
})
