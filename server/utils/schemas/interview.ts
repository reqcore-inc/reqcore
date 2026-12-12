import { z } from 'zod'
// ─────────────────────────────────────────────
// Interview validation schemas — shared across API routes
// ─────────────────────────────────────────────

const interviewTypes = ['phone', 'video', 'in_person', 'panel', 'technical', 'take_home'] as const
const interviewStatuses = ['scheduled', 'completed', 'cancelled', 'no_show'] as const

/** Schema for creating a new interview */
export const createInterviewSchema = z.object({
  applicationId: z.string().uuid('Invalid application ID'),
  title: z.string().min(1).max(200).optional(),
  type: z.enum(interviewTypes).default('video'),
  scheduledAt: z.string().datetime({ message: 'Valid ISO 8601 datetime required' }),
  duration: z.number().int().min(5).max(480).default(60),
  location: z.string().max(500).optional(),
  notes: z.string().max(5000).optional(),
  personalNote: z.string().max(5000).optional(),
  interviewers: z.array(z.string().max(200)).max(20).optional(),
  timezone: z.string().max(100).optional(),
  // Notification preferences
  calendarSync: z.boolean().optional(),
  calendarEventTitle: z.string().max(200).optional(),
  calendarEventDescription: z.string().max(5000).optional(),
  calendarAddCandidateAttendee: z.boolean().optional(),
  calendarSendUpdates: z.boolean().optional(),
}).refine(
  data => new Date(data.scheduledAt) > new Date(),
  { message: 'Scheduled date must be in the future', path: ['scheduledAt'] },
)

/** Schema for updating an existing interview */
export const updateInterviewSchema = z.object({
  title: z.string().min(1).max(200).optional(),
  type: z.enum(interviewTypes).optional(),
  status: z.enum(interviewStatuses).optional(),
  notifyCandidate: z.boolean().optional(),
  scheduledAt: z.string().datetime({ message: 'Valid ISO 8601 datetime required' }).optional(),
  duration: z.number().int().min(5).max(480).optional(),
  location: z.string().max(500).nullish(),
  notes: z.string().max(5000).nullish(),
  personalNote: z.string().max(5000).nullish(),
  interviewers: z.array(z.string().max(200)).max(20).nullish(),
  timezone: z.string().max(100).optional(),
}).refine(
  data => !data.scheduledAt || new Date(data.scheduledAt) > new Date(),
  { message: 'Scheduled date must be in the future', path: ['scheduledAt'] },
)

const emptyToUndefined = (v: unknown) => (v === '' ? undefined : v)

/** Schema for interview list query params */
export const interviewQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  order: z.enum(['asc', 'desc', 'scheduled_first']).default('desc'),
  // An empty value (`?applicationId=`) means "no filter", not an invalid UUID.
  applicationId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  jobId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  status: z.enum(interviewStatuses).optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
})

/** Reusable schema for `:id` route params */
export const interviewIdParamSchema = z.object({
  id: z.string().uuid('Invalid interview ID'),
})

// ─────────────────────────────────────────────
// Self-service booking requests
// ─────────────────────────────────────────────

const timeOfDay = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:mm')
const calendarDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')

export const bookingAvailabilitySchema = z.object({
  startDate: calendarDate,
  endDate: calendarDate,
  weekdays: z.array(z.number().int().min(0).max(6)).min(1).max(7),
  windows: z.array(z.object({ start: timeOfDay, end: timeOfDay })).min(1).max(4),
  stepMinutes: z.number().int().min(5).max(480).optional(),
  minNoticeHours: z.number().int().min(0).max(24 * 14).optional(),
  excludedSlots: z.array(z.string().datetime()).max(200).optional(),
})

/** Schema for creating a booking request (candidate picks the time). */
export const createBookingRequestSchema = z.object({
  applicationId: z.string().uuid('Invalid application ID'),
  title: z.string().min(1).max(200).optional(),
  type: z.enum(interviewTypes).default('video'),
  duration: z.number().int().min(5).max(480).default(60),
  location: z.string().max(500).optional(),
  notes: z.string().max(5000).optional(),
  personalNote: z.string().max(5000).optional(),
  interviewers: z.array(z.string().max(200)).max(20).optional(),
  timezone: z.string().max(100),
  availability: bookingAvailabilitySchema,
  /** Hide times the hiring team's connected calendars mark busy. */
  excludeBusy: z.boolean().optional(),
  /** Create a connected-calendar event for the creator when a time is booked. */
  calendarSync: z.boolean().optional(),
  expiresInDays: z.union([z.literal(3), z.literal(7), z.literal(14)]).default(7),
})

export const bookingRequestQuerySchema = z.object({
  applicationId: z.string().uuid().optional(),
  /** `active` = open requests that have not expired. */
  status: z.enum(['open', 'booked', 'declined', 'cancelled', 'expired', 'active']).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
})

export const bookingRequestIdParamSchema = z.object({
  id: z.string().uuid('Invalid booking request ID'),
})

export const cancelBookingRequestSchema = z.object({
  notifyCandidate: z.boolean().optional(),
})

/** Public: the candidate picks a slot or says none of them work. */
export const publicBookingActionSchema = z.discriminatedUnion('action', [
  z.object({
    token: z.string().min(1, 'Token is required'),
    action: z.literal('book'),
    slot: z.string().datetime({ message: 'Valid ISO 8601 datetime required' }),
    /** The candidate's timezone, for the inbox note only. */
    timezone: z.string().max(100).optional(),
  }),
  z.object({
    token: z.string().min(1, 'Token is required'),
    action: z.literal('none'),
    note: z.string().max(1000).optional(),
  }),
])
