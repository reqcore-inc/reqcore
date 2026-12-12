/**
 * Self-service interview booking — pure helpers shared by the recruiter UI
 * (slot preview), the server (slot generation, conflict filtering) and the
 * public booking page.
 *
 * A booking request offers the candidate a list of concrete start times. The
 * recruiter describes availability as rules (date range, weekdays, daily time
 * windows) in their own timezone; the rules are expanded into UTC instants
 * here so the preview in the sidebar and the slots the server stores are
 * always the same list.
 */

export const INTERVIEW_BOOKING_MAX_SLOTS = 60
export const INTERVIEW_BOOKING_MAX_RANGE_DAYS = 60
export const INTERVIEW_BOOKING_MAX_WINDOWS = 4
export const INTERVIEW_BOOKING_EXPIRY_DAYS = [3, 7, 14] as const
export const INTERVIEW_BOOKING_DEFAULT_EXPIRY_DAYS = 7
export const INTERVIEW_BOOKING_DEFAULT_MIN_NOTICE_HOURS = 12
/** Candidate note on "none of these times work" — kept short, it lands in the inbox. */
export const INTERVIEW_BOOKING_NOTE_MAX_LENGTH = 1000

export type BookingRequestStatus = 'open' | 'booked' | 'declined' | 'cancelled' | 'expired'

export const BOOKING_REQUEST_STATUSES: readonly BookingRequestStatus[] = ['open', 'booked', 'declined', 'cancelled', 'expired']

export interface AvailabilityWindow {
  /** Local wall-clock start, `HH:mm` (24h). */
  start: string
  /** Local wall-clock end, `HH:mm` (24h), must be after `start`. */
  end: string
}

export interface AvailabilityRules {
  /** First calendar day offered, `YYYY-MM-DD` in `timezone`. */
  startDate: string
  /** Last calendar day offered (inclusive), `YYYY-MM-DD` in `timezone`. */
  endDate: string
  /** Weekdays offered, JavaScript convention (0 = Sunday … 6 = Saturday). */
  weekdays: number[]
  windows: AvailabilityWindow[]
  durationMinutes: number
  /** Distance between consecutive slot starts; defaults to the duration. */
  stepMinutes?: number
  /** IANA timezone the wall-clock values are expressed in. */
  timezone: string
  /** Earliest bookable slot is this far in the future. */
  minNoticeHours?: number
  /** Individual slot starts (ISO) the recruiter removed from the preview. */
  excludedSlots?: string[]
}

export interface BusyInterval {
  start: Date | string
  end: Date | string
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/

export function isValidTimeZone(timezone: string): boolean {
  if (!timezone) return false
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone })
    return true
  }
  catch {
    return false
  }
}

function parseDateParts(date: string): { year: number, month: number, day: number } | null {
  if (!DATE_RE.test(date)) return null
  const [year, month, day] = date.split('-').map(Number) as [number, number, number]
  const probe = new Date(Date.UTC(year, month - 1, day))
  if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) return null
  return { year, month, day }
}

function parseTimeMinutes(time: string): number | null {
  const match = TIME_RE.exec(time)
  if (!match) return null
  return Number(match[1]) * 60 + Number(match[2])
}

/**
 * Offset (ms) between a timezone's wall clock and UTC at the given instant,
 * i.e. `local − utc`. Positive east of Greenwich.
 */
function timeZoneOffsetMs(utcMs: number, timezone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(utcMs))
  const get = (type: string) => Number(parts.find(part => part.type === type)?.value ?? 0)
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'))
  return asUtc - Math.floor(utcMs / 1000) * 1000
}

/**
 * Resolve a wall-clock date + time in `timezone` to the UTC instant. Handles
 * DST transitions by re-checking the offset once at the candidate instant.
 * Returns null for malformed input or an unknown timezone.
 */
export function zonedDateTimeToUtc(date: string, time: string, timezone: string): Date | null {
  const dateParts = parseDateParts(date)
  const minutes = parseTimeMinutes(time)
  if (!dateParts || minutes === null || !isValidTimeZone(timezone)) return null

  const wallClockAsUtc = Date.UTC(dateParts.year, dateParts.month - 1, dateParts.day, Math.floor(minutes / 60), minutes % 60)
  const firstOffset = timeZoneOffsetMs(wallClockAsUtc, timezone)
  let instant = wallClockAsUtc - firstOffset
  const secondOffset = timeZoneOffsetMs(instant, timezone)
  if (secondOffset !== firstOffset) instant = wallClockAsUtc - secondOffset
  return new Date(instant)
}

/** Weekday (0 = Sunday) of a `YYYY-MM-DD` calendar date, independent of timezone. */
export function weekdayOfDate(date: string): number | null {
  const parts = parseDateParts(date)
  if (!parts) return null
  return new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay()
}

function addDays(date: string, days: number): string {
  const parts = parseDateParts(date)!
  const next = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + days))
  return next.toISOString().slice(0, 10)
}

/** Whole days from `from` to `to` (inclusive dates → `to − from`). */
export function daysBetween(from: string, to: string): number | null {
  const a = parseDateParts(from)
  const b = parseDateParts(to)
  if (!a || !b) return null
  return Math.round((Date.UTC(b.year, b.month - 1, b.day) - Date.UTC(a.year, a.month - 1, a.day)) / 86_400_000)
}

export interface AvailabilityValidationError {
  field: keyof AvailabilityRules | 'range'
  message: string
}

/** Structural validation shared by the sidebar and the API. */
export function validateAvailabilityRules(rules: AvailabilityRules): AvailabilityValidationError[] {
  const errors: AvailabilityValidationError[] = []
  if (!parseDateParts(rules.startDate)) errors.push({ field: 'startDate', message: 'Choose a valid start date.' })
  if (!parseDateParts(rules.endDate)) errors.push({ field: 'endDate', message: 'Choose a valid end date.' })
  const span = daysBetween(rules.startDate, rules.endDate)
  if (span !== null && span < 0) errors.push({ field: 'range', message: 'The end date must be on or after the start date.' })
  if (span !== null && span > INTERVIEW_BOOKING_MAX_RANGE_DAYS) {
    errors.push({ field: 'range', message: `Offer at most ${INTERVIEW_BOOKING_MAX_RANGE_DAYS} days at a time.` })
  }
  if (!rules.weekdays.length || rules.weekdays.some(day => !Number.isInteger(day) || day < 0 || day > 6)) {
    errors.push({ field: 'weekdays', message: 'Choose at least one weekday.' })
  }
  if (!rules.windows.length || rules.windows.length > INTERVIEW_BOOKING_MAX_WINDOWS) {
    errors.push({ field: 'windows', message: `Add between 1 and ${INTERVIEW_BOOKING_MAX_WINDOWS} time windows.` })
  }
  for (const window of rules.windows) {
    const start = parseTimeMinutes(window.start)
    const end = parseTimeMinutes(window.end)
    if (start === null || end === null || end <= start) {
      errors.push({ field: 'windows', message: 'Each time window needs a start before its end.' })
      break
    }
    if (end - start < rules.durationMinutes) {
      errors.push({ field: 'windows', message: 'Each time window must fit at least one interview.' })
      break
    }
  }
  if (!Number.isInteger(rules.durationMinutes) || rules.durationMinutes < 5 || rules.durationMinutes > 480) {
    errors.push({ field: 'durationMinutes', message: 'Choose a duration between 5 minutes and 8 hours.' })
  }
  if (rules.stepMinutes !== undefined && (!Number.isInteger(rules.stepMinutes) || rules.stepMinutes < 5)) {
    errors.push({ field: 'stepMinutes', message: 'Slot spacing must be at least 5 minutes.' })
  }
  if (!isValidTimeZone(rules.timezone)) errors.push({ field: 'timezone', message: 'Unknown timezone.' })
  return errors
}

/**
 * Expand availability rules into sorted, de-duplicated ISO slot starts.
 * Slots earlier than `now + minNotice` are dropped, as are explicit
 * exclusions. The result is not capped — callers enforce
 * INTERVIEW_BOOKING_MAX_SLOTS so the recruiter sees why a request is refused.
 */
export function generateBookingSlots(rules: AvailabilityRules, now: Date = new Date()): string[] {
  if (validateAvailabilityRules(rules).length > 0) return []

  const step = rules.stepMinutes ?? rules.durationMinutes
  const minNoticeMs = (rules.minNoticeHours ?? INTERVIEW_BOOKING_DEFAULT_MIN_NOTICE_HOURS) * 3_600_000
  const earliest = now.getTime() + minNoticeMs
  const excluded = new Set((rules.excludedSlots ?? []).map(value => new Date(value).getTime()))
  const weekdays = new Set(rules.weekdays)
  const found = new Set<number>()

  for (let date = rules.startDate; daysBetween(date, rules.endDate)! >= 0; date = addDays(date, 1)) {
    if (!weekdays.has(weekdayOfDate(date)!)) continue
    for (const window of rules.windows) {
      const windowStart = parseTimeMinutes(window.start)!
      const windowEnd = parseTimeMinutes(window.end)!
      for (let minute = windowStart; minute + rules.durationMinutes <= windowEnd; minute += step) {
        const time = `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`
        const instant = zonedDateTimeToUtc(date, time, rules.timezone)
        if (!instant) continue
        const ms = instant.getTime()
        if (ms < earliest || excluded.has(ms)) continue
        found.add(ms)
      }
    }
  }

  return [...found].sort((a, b) => a - b).map(ms => new Date(ms).toISOString())
}

function toMs(value: Date | string | number): number {
  if (typeof value === 'number') return value
  return value instanceof Date ? value.getTime() : new Date(value).getTime()
}

/** Whether a slot of `durationMinutes` starting at `slotStart` overlaps any busy interval. */
export function slotOverlapsBusy(slotStart: Date | string | number, durationMinutes: number, busy: readonly BusyInterval[]): boolean {
  const start = toMs(slotStart)
  const end = start + durationMinutes * 60_000
  return busy.some((interval) => {
    const busyStart = toMs(interval.start)
    const busyEnd = toMs(interval.end)
    return Number.isFinite(busyStart) && Number.isFinite(busyEnd) && busyStart < end && busyEnd > start
  })
}

/**
 * Slots the candidate may still pick: in the future (past `minNotice`) and
 * clear of every busy interval. Used when the request is created, every time
 * the public page loads, and once more under lock when a slot is booked.
 */
export function filterAvailableSlots(
  slots: readonly string[],
  durationMinutes: number,
  busy: readonly BusyInterval[],
  options: { now?: Date, minNoticeMs?: number } = {},
): string[] {
  const now = options.now ?? new Date()
  const earliest = now.getTime() + (options.minNoticeMs ?? 0)
  return slots.filter((slot) => {
    const ms = new Date(slot).getTime()
    return Number.isFinite(ms) && ms >= earliest && !slotOverlapsBusy(ms, durationMinutes, busy)
  })
}

/**
 * The status a request should display. An `open` request whose link has
 * expired, or that has no future slot left, reads as `expired` without a
 * background job having to flip the row.
 */
export function bookingRequestEffectiveStatus(
  request: { status: BookingRequestStatus, expiresAt: Date | string, slots: readonly string[] },
  now: Date = new Date(),
): BookingRequestStatus {
  if (request.status !== 'open') return request.status
  if (toMs(request.expiresAt) <= now.getTime()) return 'expired'
  if (!request.slots.some(slot => new Date(slot).getTime() > now.getTime())) return 'expired'
  return 'open'
}

/** Group ISO slots by calendar day in the viewer's timezone, preserving order. */
export function groupSlotsByDay(slots: readonly string[], timezone: string, locale = 'en-US'): Array<{ key: string, label: string, slots: string[] }> {
  const dayKey = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' })
  const dayLabel = new Intl.DateTimeFormat(locale, { timeZone: timezone, weekday: 'long', month: 'long', day: 'numeric' })
  const groups = new Map<string, { key: string, label: string, slots: string[] }>()
  for (const slot of slots) {
    const date = new Date(slot)
    if (Number.isNaN(date.getTime())) continue
    const key = dayKey.format(date)
    let group = groups.get(key)
    if (!group) {
      group = { key, label: dayLabel.format(date), slots: [] }
      groups.set(key, group)
    }
    group.slots.push(slot)
  }
  return [...groups.values()]
}
