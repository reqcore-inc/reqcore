import { eq } from 'drizzle-orm'
import { interview, organization } from '../../../database/schema'
import { verifyBookingToken } from '../../../utils/interview-token'
import { bookingRequestEffectiveStatus } from '~~/shared/interview-booking'
import { createRateLimiter } from '../../../utils/rateLimit'
import { bookingMinNoticeMs, loadBookingRequest, resolveBookingAvailability, resolveOrgTier } from '../../../utils/interview-booking'

const limiter = createRateLimiter({ windowMs: 60_000, maxRequests: 60 })

/**
 * GET /api/public/interviews/book?token=xxx
 *
 * What a candidate sees when opening a booking link: the interview outline and
 * the times still available. No authentication — the signed token is the
 * credential. Times the hiring team has since filled are dropped here so the
 * page never offers a slot the booking step will refuse.
 */
export default defineEventHandler(async (event) => {
  await limiter(event)
  const query = getQuery(event)
  const token = typeof query.token === 'string' ? query.token : ''
  if (!token) throw createError({ statusCode: 400, statusMessage: 'Missing token' })

  const payload = verifyBookingToken(token, env.BETTER_AUTH_SECRET)
  if (!payload) throw createError({ statusCode: 400, statusMessage: 'Invalid or expired link' })

  const request = await loadBookingRequest(payload.id)
  if (!request) throw createError({ statusCode: 404, statusMessage: 'Booking request not found' })

  const now = new Date()
  const status = bookingRequestEffectiveStatus(request, now)
  const org = await db.query.organization.findFirst({
    where: eq(organization.id, request.organizationId),
    columns: { name: true },
  })

  let slots: string[] = []
  if (status === 'open') {
    const availability = await resolveBookingAvailability({
      organizationId: request.organizationId,
      createdById: request.createdById,
      interviewerEmails: request.interviewers ?? [],
      slots: request.slots,
      durationMinutes: request.duration,
      excludeBusy: request.excludeBusy,
      tier: await resolveOrgTier(request.organizationId),
      now,
      minNoticeMs: bookingMinNoticeMs(request),
    })
    slots = availability.available
  }

  const booked = request.interviewId
    ? await db.query.interview.findFirst({
        where: eq(interview.id, request.interviewId),
        columns: { scheduledAt: true, duration: true, location: true, type: true, status: true, timezone: true },
      })
    : null

  return {
    status: status === 'open' && slots.length === 0 ? 'expired' : status,
    request: {
      title: request.title,
      type: request.type,
      duration: request.duration,
      location: request.location,
      personalNote: request.personalNote,
      timezone: request.timezone,
      expiresAt: request.expiresAt,
    },
    slots,
    booked: booked
      ? {
          scheduledAt: booked.scheduledAt,
          duration: booked.duration,
          location: booked.location,
          type: booked.type,
          status: booked.status,
        }
      : null,
    candidate: { firstName: request.application.candidate.firstName },
    jobTitle: request.application.job.title,
    organizationName: org?.name ?? null,
  }
})
