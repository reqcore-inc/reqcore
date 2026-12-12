import { and, eq, gte, lte, or, sql } from 'drizzle-orm'
import {
  application,
  candidateMessage,
  interview,
  interviewBookingRequest,
  organization,
  user,
} from '../database/schema'
import { type BillingTier, tierHasFeature } from '../../shared/billing'
import {
  type BookingRequestStatus,
  type BusyInterval,
  bookingRequestEffectiveStatus,
  filterAvailableSlots,
} from '../../shared/interview-booking'
import { appBaseUrl } from './appUrl'
import { buildBookingUrl } from './interview-token'
import { isBillingDisabled, resolveOrgPlanId } from './billing/plan'
import { calendarBridge } from './calendar-bridge'
import {
  type ConversationDelivery,
  appendInboundSystemMessage,
  deliverConversationMessage,
  ensureCandidateConversation,
} from './conversation-delivery'
import { formatInterviewSchedule, sendInterviewConversationMessage } from './interview-conversation'
import { advanceApplicationToInterviewStage, type InterviewStageAdvance } from './interview-stage'
import { enqueueInterviewResponseNotification } from './notifications/interview-response'

/**
 * Self-service interview booking.
 *
 * A recruiter offers times; the candidate books one from a signed link. The
 * pieces here are shared by the recruiter API (create, list, cancel, resend)
 * and the public booking endpoints (view slots, book, decline), and they keep
 * every candidate-facing step inside the application's conversation.
 */

export type BookingRequestRecord = typeof interviewBookingRequest.$inferSelect

const TYPE_LABELS: Record<string, string> = {
  video: 'Video interview',
  phone: 'Phone interview',
  in_person: 'In-person interview',
  technical: 'Technical interview',
  panel: 'Panel interview',
  take_home: 'Take-home interview',
}

export function interviewTypeLabel(type: string): string {
  return TYPE_LABELS[type] ?? type
}

/** Resolve the org's tier without throwing; used on candidate-triggered paths. */
export async function resolveOrgTier(orgId: string): Promise<BillingTier> {
  if (isBillingDisabled()) return 'scale'
  return resolveOrgPlanId(orgId)
}

// ─────────────────────────────────────────────
// Availability
// ─────────────────────────────────────────────

/**
 * The notice window as milliseconds. Slots closer than this are not bookable,
 * even though they were offered when the request was created.
 */
export function bookingMinNoticeMs(request: Pick<BookingRequestRecord, 'minNoticeHours'>): number {
  return Math.max(0, request.minNoticeHours ?? 0) * 3_600_000
}

export interface BookingAvailability {
  /** Slots the candidate can still pick. */
  available: string[]
  /** Slots removed because the hiring team is busy or already interviewing. */
  removed: string[]
  /** Whether connected calendars were consulted successfully. */
  calendarChecked: boolean
}

/** Interviewer addresses as the busy query and its locks both compare them. */
function normalizeInterviewerEmails(emails: readonly string[]): string[] {
  return [...new Set(emails.map(email => email.trim().toLowerCase()).filter(Boolean))]
}

/**
 * Serialize everyone whose calendar {@link scheduledInterviewBusyIntervals}
 * consults for this interview.
 *
 * The busy query matches an interview when the creator is the same *or* one of
 * the listed interviewers is, so locking the creator alone leaves the shared
 * interviewer unguarded: two recruiters offering the same colleague the same
 * hour would take different keys, miss each other's uncommitted row and both
 * book them. Taking one key per participant closes that; the keys are sorted so
 * two overlapping sets can never take them in opposite orders and deadlock.
 */
async function lockInterviewParticipants(
  tx: BookingRequestTx,
  params: { createdById: string, interviewerEmails: readonly string[] },
): Promise<void> {
  const keys = [
    `interview-booking:${params.createdById}`,
    ...normalizeInterviewerEmails(params.interviewerEmails).map(email => `interview-booking:${email}`),
  ].sort()
  for (const key of keys) {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${key}))`)
  }
}

/**
 * Other interviews the same people are already holding in the offered range.
 * Runs on every path (create, view, book) regardless of calendar integration:
 * a team that never connects a calendar still should not double-book a slot
 * they already gave to another candidate through Reqcore.
 */
async function scheduledInterviewBusyIntervals(
  params: {
    organizationId: string
    createdById: string
    interviewerEmails: readonly string[]
    from: Date
    to: Date
    excludeInterviewId?: string | null
  },
  executor: Pick<typeof db, 'select'> = db,
): Promise<BusyInterval[]> {
  const emails = normalizeInterviewerEmails(params.interviewerEmails)
  const sameTeam = emails.length
    ? or(
        eq(interview.createdById, params.createdById),
        // jsonb `?|` — any of the listed addresses appears in `interviewers`.
        sql`lower(${interview.interviewers}::text)::jsonb ?| ARRAY[${sql.join(emails.map(email => sql`${email}`), sql`, `)}]::text[]`,
      )
    : eq(interview.createdById, params.createdById)

  const rows = await executor
    .select({ scheduledAt: interview.scheduledAt, duration: interview.duration, id: interview.id })
    .from(interview)
    .where(and(
      eq(interview.organizationId, params.organizationId),
      eq(interview.status, 'scheduled'),
      // Interviews are at most 8h, so anything starting earlier cannot overlap.
      gte(interview.scheduledAt, new Date(params.from.getTime() - 8 * 3_600_000)),
      lte(interview.scheduledAt, params.to),
      sameTeam,
    ))

  return rows
    .filter(row => row.id !== params.excludeInterviewId)
    .map(row => ({
      start: new Date(row.scheduledAt),
      end: new Date(new Date(row.scheduledAt).getTime() + row.duration * 60_000),
    }))
}

/**
 * Filter offered slots against what the hiring team already has on. Existing
 * Reqcore interviews always count. Connected calendars (Google or Microsoft) are consulted
 * when the request asks for it and the plan allows it, for the creator and any
 * listed interviewer who is a member with a connected calendar. Calendar
 * lookups fail open: a Google outage must not hide every slot, so the booking
 * step re-checks under lock anyway.
 */
export async function resolveBookingAvailability(params: {
  organizationId: string
  createdById: string
  interviewerEmails: readonly string[]
  slots: readonly string[]
  durationMinutes: number
  excludeBusy: boolean
  tier: BillingTier
  now?: Date
  minNoticeMs?: number
}): Promise<BookingAvailability> {
  const now = params.now ?? new Date()
  const future = filterAvailableSlots(params.slots, params.durationMinutes, [], { now, minNoticeMs: params.minNoticeMs })
  if (future.length === 0) return { available: [], removed: [...params.slots], calendarChecked: false }

  const from = new Date(future[0]!)
  const to = new Date(new Date(future[future.length - 1]!).getTime() + params.durationMinutes * 60_000)

  const busy = await scheduledInterviewBusyIntervals({
    organizationId: params.organizationId,
    createdById: params.createdById,
    interviewerEmails: params.interviewerEmails,
    from,
    to,
  })

  let calendarChecked = false
  if (params.excludeBusy && tierHasFeature(params.tier, 'calendar')) {
    try {
      const memberIds = new Set<string>([
        params.createdById,
        ...(await calendarBridge.connectedMemberIdsByEmail(params.organizationId, params.interviewerEmails)),
      ])
      const results = await Promise.all([...memberIds].map(userId => calendarBridge.busyIntervals(userId, from, to)))
      for (const intervals of results) busy.push(...intervals)
      calendarChecked = true
    }
    catch (err) {
      logWarn('interview_booking.calendar_busy_lookup_failed', {
        org_id: params.organizationId,
        error_message: err instanceof Error ? err.message : String(err),
      })
    }
  }

  const available = filterAvailableSlots(future, params.durationMinutes, busy, { now, minNoticeMs: params.minNoticeMs })
  const availableSet = new Set(available)
  return {
    available,
    removed: params.slots.filter(slot => !availableSet.has(slot)),
    calendarChecked,
  }
}

// ─────────────────────────────────────────────
// Candidate-facing booking link
// ─────────────────────────────────────────────

export function bookingRequestUrl(request: Pick<BookingRequestRecord, 'id' | 'expiresAt'>): string {
  return buildBookingUrl(appBaseUrl(), request.id, env.BETTER_AUTH_SECRET, new Date(request.expiresAt))
}

export function buildBookingRequestBody(params: {
  candidateFirstName: string
  title: string
  type: string
  duration: number
  location: string | null
  interviewers: string[] | null
  personalNote: string | null
  slotCount: number
  firstSlot: string
  lastSlot: string
  timezone: string
  expiresAt: string
}): string {
  const lines = [
    `Hi ${params.candidateFirstName},`,
    '',
    `We'd like to invite you to ${params.title}. Pick the time that suits you best — ${params.slotCount === 1 ? 'one time is' : `${params.slotCount} times are`} available between ${params.firstSlot} and ${params.lastSlot} (${params.timezone}).`,
    '',
    `Duration: ${params.duration} minutes`,
    `Format: ${interviewTypeLabel(params.type)}`,
    ...(params.location ? [`Location: ${params.location}`] : []),
    ...(params.interviewers?.length ? [`Interviewers: ${params.interviewers.join(', ')}`] : []),
    ...(params.personalNote ? ['', params.personalNote] : []),
    '',
    `Use the button in this email to choose a time. The link is valid until ${params.expiresAt}. You'll get a confirmation with a calendar invitation right after booking. If none of the times work, you can say so on the same page or simply reply to this email.`,
  ]
  return lines.join('\n')
}

function formatDayInZone(value: string | Date, timezone: string): string {
  return new Date(value).toLocaleDateString('en-US', {
    weekday: 'long', month: 'long', day: 'numeric', timeZone: timezone,
  })
}

/** Deliver (or re-deliver) the booking link through the candidate conversation. */
export async function sendBookingRequestMessage(params: {
  requestId: string
  organizationId: string
  sender: { id: string, name?: string | null, email: string, emailVerified: boolean }
  tier: BillingTier
  bypassAllowance?: boolean
  retry?: boolean
}): Promise<ConversationDelivery> {
  assertEmailVerified(params.sender)

  const request = await db.query.interviewBookingRequest.findFirst({
    where: and(eq(interviewBookingRequest.id, params.requestId), eq(interviewBookingRequest.organizationId, params.organizationId)),
    with: {
      application: {
        with: {
          candidate: { columns: { firstName: true, lastName: true, email: true, quarantinedAt: true } },
          job: { columns: { title: true } },
        },
      },
    },
  })
  if (!request) throw createError({ statusCode: 404, statusMessage: 'Booking request not found' })
  if (request.application.candidate.quarantinedAt) {
    throw createError({ statusCode: 409, statusMessage: 'Restore this candidate before sending a booking link' })
  }

  const latestRequestMessage = await db.query.candidateMessage.findFirst({
    where: eq(candidateMessage.bookingRequestId, request.id),
    orderBy: (message, { desc }) => [desc(message.createdAt)],
  })
  const retryMessage = params.retry && latestRequestMessage?.status === 'failed' ? latestRequestMessage : null

  const slots = request.slots
  const body = buildBookingRequestBody({
    candidateFirstName: request.application.candidate.firstName,
    title: request.title,
    type: request.type,
    duration: request.duration,
    location: request.location,
    interviewers: request.interviewers,
    personalNote: request.personalNote,
    slotCount: slots.length,
    firstSlot: formatDayInZone(slots[0]!, request.timezone),
    lastSlot: formatDayInZone(slots[slots.length - 1]!, request.timezone),
    timezone: request.timezone,
    expiresAt: formatDayInZone(request.expiresAt, request.timezone),
  })

  return deliverConversationMessage({
    organizationId: params.organizationId,
    applicationId: request.applicationId,
    candidateEmail: request.application.candidate.email,
    sender: params.sender,
    tier: params.tier,
    bypassAllowance: params.bypassAllowance,
    kind: 'interview_booking_request',
    bookingRequestId: request.id,
    initialSubject: `Interview invitation: ${request.application.job.title}`,
    body,
    actionLinks: [{ label: 'Choose a time', url: bookingRequestUrl(request), emphasis: true }],
    retryMessageId: retryMessage?.id ?? null,
    onSent: async (sentAt) => {
      await db.update(interviewBookingRequest)
        .set({ sentAt, updatedAt: sentAt })
        .where(eq(interviewBookingRequest.id, request.id))
    },
  })
}

// ─────────────────────────────────────────────
// Status transitions
// ─────────────────────────────────────────────

export type BookingRequestTx = Parameters<Parameters<typeof db.transaction>[0]>[0]

/**
 * The single serialization point for `interview_booking_request.status`.
 *
 * Three transactions race for it — the candidate booking a slot, the candidate
 * declining, and the recruiter withdrawing — and each of them moves the request
 * out of `open` into a different terminal status. They must contend on the same
 * key or two can pass their status checks and both write, leaving the recruiter
 * told the offer was withdrawn while the candidate holds a confirmed interview.
 *
 * Every writer also guards its `UPDATE` with `status = 'open'` (see
 * {@link claimOpenBookingRequest}) so a missed lock still cannot overwrite a
 * terminal status.
 */
export async function lockBookingRequest(tx: BookingRequestTx, requestId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`interview-booking-request:${requestId}`}))`)
}

/**
 * Read the request for a status transition while holding {@link lockBookingRequest}.
 * Throws if it is no longer open — expiry included, which is derived from
 * `expiresAt` rather than stored.
 */
export async function assertBookingRequestOpen(
  tx: BookingRequestTx,
  request: Pick<BookingRequestRecord, 'id' | 'slots'>,
  now: Date,
): Promise<void> {
  const [current] = await tx.select({ status: interviewBookingRequest.status, expiresAt: interviewBookingRequest.expiresAt })
    .from(interviewBookingRequest)
    .where(eq(interviewBookingRequest.id, request.id))
    .limit(1)
  if (!current) throw createError({ statusCode: 404, statusMessage: 'Booking request not found' })
  const effective = bookingRequestEffectiveStatus({ status: current.status, expiresAt: current.expiresAt, slots: request.slots }, now)
  if (effective !== 'open') throw new BookingRequestClosedError(effective)
}

/**
 * Move the request out of `open` in one guarded statement. Returns the updated
 * row, or `null` when another writer got there first — the caller decides
 * whether that is a 409 or a no-op.
 */
export async function claimOpenBookingRequest(
  tx: BookingRequestTx,
  requestId: string,
  values: Partial<BookingRequestRecord>,
  organizationId?: string,
): Promise<BookingRequestRecord | null> {
  const [row] = await tx.update(interviewBookingRequest)
    .set(values)
    .where(and(
      eq(interviewBookingRequest.id, requestId),
      eq(interviewBookingRequest.status, 'open'),
      ...(organizationId ? [eq(interviewBookingRequest.organizationId, organizationId)] : []),
    ))
    .returning()
  return row ?? null
}

// ─────────────────────────────────────────────
// Candidate actions
// ─────────────────────────────────────────────

export class BookingRequestClosedError extends Error {
  constructor(public readonly status: BookingRequestStatus) {
    super(`Booking request is ${status}`)
  }
}

export class BookingSlotUnavailableError extends Error {
  constructor(public readonly remainingSlots: string[]) {
    super('That time is no longer available')
  }
}

export interface BookingOutcome {
  interviewId: string
  scheduledAt: Date
  stageAdvance: InterviewStageAdvance | null
  confirmation: ConversationDelivery | null
  calendarEventLink: string | null
}

type LoadedBookingRequest = BookingRequestRecord & {
  application: {
    id: string
    jobId: string
    status: string
    candidate: { id: string, firstName: string, lastName: string, email: string, quarantinedAt: Date | null }
    job: { title: string }
  }
}

export async function loadBookingRequest(id: string): Promise<LoadedBookingRequest | null> {
  const request = await db.query.interviewBookingRequest.findFirst({
    where: eq(interviewBookingRequest.id, id),
    with: {
      application: {
        columns: { id: true, jobId: true, status: true },
        with: {
          candidate: { columns: { id: true, firstName: true, lastName: true, email: true, quarantinedAt: true } },
          job: { columns: { title: true } },
        },
      },
    },
  })
  return (request as LoadedBookingRequest | undefined) ?? null
}

/**
 * Book one of the offered slots for the candidate.
 *
 * Serialized per hiring-team member (advisory lock on the creator and on every
 * listed interviewer, see {@link lockInterviewParticipants}) so two candidates
 * booking the same person at once cannot both succeed. Creates
 * the interview, links it to the request, records the pick in the conversation,
 * then — outside the transaction — advances the pipeline stage, syncs the
 * creator's connected calendar, sends the confirmation with an ICS and alerts the
 * recruiter. Each follow-up is independent: a failed confirmation email is
 * left visible and retryable, the booking itself stands.
 */
export async function bookInterviewSlot(params: {
  request: LoadedBookingRequest
  slot: string
  candidateTimezone?: string | null
  now?: Date
}): Promise<BookingOutcome> {
  const { request } = params
  const now = params.now ?? new Date()
  const slotDate = new Date(params.slot)
  const slotMs = slotDate.getTime()
  const minNoticeMs = bookingMinNoticeMs(request)
  const earliest = now.getTime() + minNoticeMs
  const stillOfferable = () => request.slots.filter(slot => new Date(slot).getTime() >= earliest)

  // Cheap fast path; the authoritative check repeats under the lock below.
  const currentStatus = bookingRequestEffectiveStatus(request, now)
  if (currentStatus !== 'open') throw new BookingRequestClosedError(currentStatus)

  // The notice window keeps moving after the request was sent, so a slot that
  // was far enough out on day one can be too close by the time it is booked.
  if (!request.slots.some(slot => new Date(slot).getTime() === slotMs) || slotMs < earliest) {
    throw new BookingSlotUnavailableError(stillOfferable())
  }

  const tier = await resolveOrgTier(request.organizationId)
  // Google is consulted here (best effort) so a slot the creator just filled
  // outside Reqcore is refused before the row-level check.
  const availability = await resolveBookingAvailability({
    organizationId: request.organizationId,
    createdById: request.createdById,
    interviewerEmails: request.interviewers ?? [],
    slots: [params.slot],
    durationMinutes: request.duration,
    excludeBusy: request.excludeBusy,
    tier,
    now,
    minNoticeMs,
  })
  if (availability.available.length === 0) {
    const remaining = await resolveBookingAvailability({
      organizationId: request.organizationId,
      createdById: request.createdById,
      interviewerEmails: request.interviewers ?? [],
      slots: request.slots,
      durationMinutes: request.duration,
      excludeBusy: request.excludeBusy,
      tier,
      now,
      minNoticeMs,
    })
    throw new BookingSlotUnavailableError(remaining.available)
  }

  const conversation = await ensureCandidateConversation(request.organizationId, request.applicationId)
  const candidate = request.application.candidate
  const scheduleInRequestZone = formatInterviewSchedule(slotDate, request.timezone || 'UTC')
  const candidateZone = params.candidateTimezone && params.candidateTimezone !== request.timezone
    ? formatInterviewSchedule(slotDate, params.candidateTimezone)
    : null

  const created = await db.transaction(async (tx) => {
    // Locks, always in this order (no other path takes both, so no cycle): the
    // request key excludes the other status writers, the participant keys
    // exclude a different candidate booking the same interviewer's slot.
    await lockBookingRequest(tx, request.id)
    await lockInterviewParticipants(tx, {
      createdById: request.createdById,
      interviewerEmails: request.interviewers ?? [],
    })

    await assertBookingRequestOpen(tx, request, now)

    // Under the lock, a Reqcore interview booked a moment ago is now visible.
    const busy = await scheduledInterviewBusyIntervals({
      organizationId: request.organizationId,
      createdById: request.createdById,
      interviewerEmails: request.interviewers ?? [],
      from: slotDate,
      to: new Date(slotMs + request.duration * 60_000),
    }, tx)
    if (filterAvailableSlots([params.slot], request.duration, busy, { now, minNoticeMs }).length === 0) {
      throw new BookingSlotUnavailableError(stillOfferable().filter(slot => slot !== params.slot))
    }

    const [row] = await tx.insert(interview).values({
      organizationId: request.organizationId,
      applicationId: request.applicationId,
      title: request.title,
      type: request.type,
      status: 'scheduled',
      scheduledAt: slotDate,
      duration: request.duration,
      location: request.location,
      notes: request.notes,
      personalNote: request.personalNote,
      interviewers: request.interviewers,
      timezone: request.timezone,
      createdById: request.createdById,
      candidateResponse: 'accepted',
      candidateRespondedAt: now,
      bookedByCandidateAt: now,
    }).returning({ id: interview.id })
    if (!row) throw createError({ statusCode: 500, statusMessage: 'Failed to create interview' })

    const claimed = await claimOpenBookingRequest(tx, request.id, {
      status: 'booked',
      interviewId: row.id,
      bookedSlot: slotDate,
      bookedAt: now,
      updatedAt: now,
    })
    // Unreachable while the lock holds; if it ever is, the interview insert
    // above rolls back with it rather than orphaning a booked interview.
    if (!claimed) throw new BookingRequestClosedError('booked')

    await appendInboundSystemMessage(tx, {
      organizationId: request.organizationId,
      conversationId: conversation.id,
      candidateEmail: candidate.email,
      fallbackSubject: `Interview booked: ${request.title}`,
      body: [
        `Booked ${request.title}: ${scheduleInRequestZone.date} at ${scheduleInRequestZone.time}.`,
        ...(candidateZone ? [`(${candidateZone.date} at ${candidateZone.time} in the candidate's timezone, ${params.candidateTimezone}.)`] : []),
      ].join('\n'),
      kind: 'interview_booking',
      interviewId: row.id,
      bookingRequestId: request.id,
      at: now,
    })

    return row
  })

  recordActivity({
    organizationId: request.organizationId,
    actorId: null,
    action: 'created',
    resourceType: 'interview',
    resourceId: created.id,
    metadata: {
      applicationId: request.applicationId,
      bookingRequestId: request.id,
      title: request.title,
      scheduledAt: slotDate.toISOString(),
      reason: 'candidate_booked',
    },
  })

  const stageAdvance = await advanceApplicationToInterviewStage({
    organizationId: request.organizationId,
    application: request.application,
    actorId: null,
  })

  // Hiring-team calendar: the creator's connected calendar gets the
  // event, with the listed interviewers as attendees. Candidate delivery stays
  // in the conversation (ICS), so the candidate is not added as a guest.
  let calendarEventLink: string | null = null
  if (request.calendarSync && tierHasFeature(tier, 'calendar')) {
    try {
      const org = await db.query.organization.findFirst({
        where: eq(organization.id, request.organizationId),
        columns: { name: true },
      })
      const candidateName = `${candidate.firstName} ${candidate.lastName}`.trim()
      const result = await calendarBridge.createEvent(request.createdById, {
        title: request.title,
        description: [
          `Interview: ${request.title}`,
          `Position: ${request.application.job.title}`,
          `Candidate: ${candidateName}`,
          `Duration: ${request.duration} minutes`,
          ...(request.location ? [`Location: ${request.location}`] : []),
          ...(request.notes ? [`\nNotes: ${request.notes}`] : []),
          '',
          `Booked by the candidate via ${org?.name || 'Reqcore'}`,
        ].join('\n'),
        startTime: slotDate,
        durationMinutes: request.duration,
        timezone: request.timezone || 'UTC',
        location: request.location,
        candidateEmail: null,
        candidateName,
        interviewerEmails: request.interviewers ?? [],
        sendUpdates: false,
      })
      if (result) {
        calendarEventLink = result.htmlLink
        await db.update(interview)
          .set({ calendarProvider: result.provider, googleCalendarEventId: result.id, googleCalendarEventLink: result.htmlLink })
          .where(eq(interview.id, created.id))
      }
    }
    catch (err) {
      logError('interview_booking.calendar_sync_failed', {
        org_id: request.organizationId,
        interview_id: created.id,
        error_message: err instanceof Error ? err.message : String(err),
      })
    }
  }

  // Confirmation with ICS, sent as the recruiter who offered the times.
  let confirmation: ConversationDelivery | null = null
  const creator = await db.query.user.findFirst({
    where: eq(user.id, request.createdById),
    columns: { id: true, name: true, email: true, emailVerified: true },
  })
  if (creator) {
    try {
      confirmation = await sendInterviewConversationMessage({
        interviewId: created.id,
        organizationId: request.organizationId,
        sender: creator,
        tier,
        // The booking link already opened this conversation.
        bypassAllowance: true,
        kind: 'interview_confirmation',
      })
    }
    catch (err) {
      logError('interview_booking.confirmation_failed', {
        org_id: request.organizationId,
        interview_id: created.id,
        error_message: err instanceof Error ? err.message : String(err),
      })
    }
  }

  try {
    await enqueueInterviewResponseNotification({
      organizationId: request.organizationId,
      interviewId: created.id,
      candidateId: candidate.id,
      candidateName: `${candidate.firstName} ${candidate.lastName}`.trim() || candidate.email,
      jobTitle: request.application.job.title,
      interviewTitle: request.title,
      response: 'booked',
    })
  }
  catch (err) {
    logWarn('interview_booking.notification_failed', {
      org_id: request.organizationId,
      interview_id: created.id,
      error_message: err instanceof Error ? err.message : String(err),
    })
  }

  return { interviewId: created.id, scheduledAt: slotDate, stageAdvance, confirmation, calendarEventLink }
}

/** The candidate says none of the offered times work. Recorded in the thread; the recruiter follows up. */
export async function declineBookingRequest(params: {
  request: LoadedBookingRequest
  note?: string | null
  now?: Date
}): Promise<void> {
  const { request } = params
  const now = params.now ?? new Date()
  const note = params.note?.trim() || null
  const currentStatus = bookingRequestEffectiveStatus(request, now)
  if (currentStatus !== 'open') throw new BookingRequestClosedError(currentStatus)
  const conversation = await ensureCandidateConversation(request.organizationId, request.applicationId)

  await db.transaction(async (tx) => {
    await lockBookingRequest(tx, request.id)
    await assertBookingRequestOpen(tx, request, now)

    const claimed = await claimOpenBookingRequest(tx, request.id, {
      status: 'declined',
      declinedAt: now,
      candidateNote: note,
      updatedAt: now,
    })
    if (!claimed) throw new BookingRequestClosedError('declined')

    await appendInboundSystemMessage(tx, {
      organizationId: request.organizationId,
      conversationId: conversation.id,
      candidateEmail: request.application.candidate.email,
      fallbackSubject: `Interview times: ${request.title}`,
      body: [`None of the offered times for ${request.title} work for me.`, ...(note ? ['', note] : [])].join('\n'),
      kind: 'interview_booking',
      bookingRequestId: request.id,
      at: now,
    })
  })

  try {
    await enqueueInterviewResponseNotification({
      organizationId: request.organizationId,
      interviewId: null,
      bookingRequestId: request.id,
      conversationId: conversation.id,
      candidateId: request.application.candidate.id,
      candidateName: `${request.application.candidate.firstName} ${request.application.candidate.lastName}`.trim() || request.application.candidate.email,
      jobTitle: request.application.job.title,
      interviewTitle: request.title,
      response: 'no_times',
    })
  }
  catch (err) {
    logWarn('interview_booking.notification_failed', {
      org_id: request.organizationId,
      booking_request_id: request.id,
      error_message: err instanceof Error ? err.message : String(err),
    })
  }
}

// ─────────────────────────────────────────────
// Recruiter-facing serialization
// ─────────────────────────────────────────────

export interface BookingRequestLatestDelivery {
  id: string
  kind: string
  status: string
  errorCode: string | null
  errorMessage: string | null
  sentAt: Date | null
  failedAt: Date | null
}

export async function latestBookingRequestDelivery(requestId: string): Promise<BookingRequestLatestDelivery | null> {
  const row = await db.query.candidateMessage.findFirst({
    where: and(eq(candidateMessage.bookingRequestId, requestId), eq(candidateMessage.direction, 'outbound')),
    orderBy: (message, { desc }) => [desc(message.createdAt)],
    columns: { id: true, kind: true, status: true, errorCode: true, errorMessage: true, sentAt: true, failedAt: true },
  })
  return row ?? null
}

export function serializeBookingRequest(request: BookingRequestRecord, now: Date = new Date()) {
  const futureSlots = request.slots.filter(slot => new Date(slot).getTime() > now.getTime())
  return {
    ...request,
    effectiveStatus: bookingRequestEffectiveStatus(request, now),
    slotCount: request.slots.length,
    futureSlotCount: futureSlots.length,
    bookingUrl: bookingRequestUrl(request),
  }
}

/** Ensure an application belongs to the org and its candidate is not quarantined. */
export async function loadApplicationForBooking(organizationId: string, applicationId: string) {
  const app = await db.query.application.findFirst({
    where: and(eq(application.id, applicationId), eq(application.organizationId, organizationId)),
    with: {
      candidate: { columns: { email: true, firstName: true, lastName: true, quarantinedAt: true } },
      job: { columns: { title: true } },
    },
  })
  if (!app) throw createError({ statusCode: 404, statusMessage: 'Application not found' })
  if (app.candidate.quarantinedAt) {
    throw createError({ statusCode: 409, statusMessage: 'Restore this candidate before offering interview times' })
  }
  return app
}
