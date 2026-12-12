import { interviewBookingRequest } from '../../database/schema'
import { createBookingRequestSchema } from '../../utils/schemas/interview'
import {
  INTERVIEW_BOOKING_DEFAULT_MIN_NOTICE_HOURS,
  INTERVIEW_BOOKING_MAX_SLOTS,
  generateBookingSlots,
  validateAvailabilityRules,
} from '~~/shared/interview-booking'
import { tierHasFeature } from '~~/shared/billing'
import {
  interviewTypeLabel,
  loadApplicationForBooking,
  resolveBookingAvailability,
  sendBookingRequestMessage,
  serializeBookingRequest,
} from '../../utils/interview-booking'

/**
 * POST /api/interview-booking-requests
 *
 * Offer a candidate a set of interview times to book from. Expands the
 * recruiter's availability rules into slots, drops the ones the hiring team is
 * already busy for, stores the request and sends the booking link through the
 * candidate conversation.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { interview: ['create'] })
  assertEmailVerified(session.user)
  const orgId = session.session.activeOrganizationId

  // Booking links open a candidate conversation, so they share its allowance.
  const tier = await assertPlanFeature(orgId, 'candidateMessaging')
  const body = await readValidatedBody(event, createBookingRequestSchema.parse)
  await requireApplicationAccess(event, session, body.applicationId, 'schedule')

  // Consulting a connected calendar is a Team+ feature. An explicit opt-in from a
  // tier that can't use it is a hard 402; Reqcore's own interviews are always
  // checked regardless of plan.
  const canUseCalendar = tierHasFeature(tier, 'calendar')
  if (body.excludeBusy === true) assertTierFeature(tier, 'calendar')
  const excludeBusy = body.excludeBusy === true && canUseCalendar

  const app = await loadApplicationForBooking(orgId, body.applicationId)

  const minNoticeHours = body.availability.minNoticeHours ?? INTERVIEW_BOOKING_DEFAULT_MIN_NOTICE_HOURS
  const rules = {
    ...body.availability,
    minNoticeHours,
    durationMinutes: body.duration,
    timezone: body.timezone,
  }
  const ruleErrors = validateAvailabilityRules(rules)
  if (ruleErrors.length) {
    throw createError({
      statusCode: 422,
      statusMessage: ruleErrors[0]!.message,
      data: { code: 'INVALID_AVAILABILITY', errors: ruleErrors },
    })
  }

  const now = new Date()
  const slots = generateBookingSlots(rules, now)
  if (slots.length === 0) {
    throw createError({
      statusCode: 422,
      statusMessage: 'Your availability produces no bookable times. Widen the date range or time windows.',
      data: { code: 'NO_SLOTS' },
    })
  }
  if (slots.length > INTERVIEW_BOOKING_MAX_SLOTS) {
    throw createError({
      statusCode: 422,
      statusMessage: `Offer at most ${INTERVIEW_BOOKING_MAX_SLOTS} times per request (you have ${slots.length}). Narrow the range or space the slots further apart.`,
      data: { code: 'TOO_MANY_SLOTS', count: slots.length, max: INTERVIEW_BOOKING_MAX_SLOTS },
    })
  }

  const interviewers = (body.interviewers ?? []).map(value => value.trim()).filter(Boolean)
  const availability = await resolveBookingAvailability({
    organizationId: orgId,
    createdById: session.user.id,
    interviewerEmails: interviewers,
    slots,
    durationMinutes: body.duration,
    excludeBusy,
    tier,
    now,
    minNoticeMs: minNoticeHours * 3_600_000,
  })
  if (availability.available.length === 0) {
    throw createError({
      statusCode: 422,
      statusMessage: 'Every offered time collides with an existing interview or calendar event. Offer other times.',
      data: { code: 'ALL_SLOTS_BUSY', removed: availability.removed },
    })
  }

  const title = body.title?.trim() || `${interviewTypeLabel(body.type)} - ${app.job.title}`
  const expiresAt = new Date(now.getTime() + body.expiresInDays * 86_400_000)

  const [created] = await db.insert(interviewBookingRequest).values({
    organizationId: orgId,
    applicationId: body.applicationId,
    createdById: session.user.id,
    title,
    type: body.type,
    duration: body.duration,
    location: body.location?.trim() || null,
    notes: body.notes?.trim() || null,
    personalNote: body.personalNote?.trim() || null,
    interviewers: interviewers.length ? interviewers : null,
    timezone: body.timezone,
    slots: availability.available,
    minNoticeHours,
    excludeBusy,
    calendarSync: body.calendarSync !== false && canUseCalendar,
    expiresAt,
  }).returning()
  if (!created) throw createError({ statusCode: 500, statusMessage: 'Failed to create booking request' })

  const delivery = await sendBookingRequestMessage({
    requestId: created.id,
    organizationId: orgId,
    sender: session.user,
    tier,
  })

  recordActivity({
    organizationId: orgId,
    actorId: session.user.id,
    action: 'created',
    resourceType: 'interview_booking_request',
    resourceId: created.id,
    metadata: {
      applicationId: body.applicationId,
      title,
      slotCount: availability.available.length,
      removedSlotCount: availability.removed.length,
      expiresAt: expiresAt.toISOString(),
      messageStatus: delivery.messageStatus,
    },
  })

  trackEvent(event, session, 'interview booking_request_sent', {
    booking_request_id: created.id,
    application_id: body.applicationId,
    interview_type: body.type,
    duration_minutes: body.duration,
    slot_count: availability.available.length,
    removed_slot_count: availability.removed.length,
    calendar_checked: availability.calendarChecked,
    message_status: delivery.messageStatus,
  })

  setResponseStatus(event, 201)
  return {
    ...serializeBookingRequest(created, now),
    removedSlots: availability.removed,
    calendarChecked: availability.calendarChecked,
    delivery,
  }
})
