/**
 * The interview code's only door to calendar sync.
 *
 * Google Calendar and Microsoft 365 sync is an Enterprise Edition feature
 * (ee/server/utils/calendar.ts). The AGPL core schedules interviews without it,
 * so it calls through this bridge: with no provider registered — the public
 * Community Edition — every call is a no-op that reports "nothing connected",
 * which is exactly what the core already handles for a user who never linked a
 * calendar. ee/server/plugins/calendar-bridge.ts registers the real provider at
 * startup.
 */
import type { CalendarBusyInterval, CalendarEventRef, CalendarProvider, InterviewEventData } from './calendar-types'

export interface CalendarBridgeProvider {
  /** Create an event in the user's connected calendar; null when nothing is connected or the provider refused. */
  createEvent(userId: string, data: InterviewEventData): Promise<(CalendarEventRef & { provider: CalendarProvider }) | null>
  /** Update an event in the calendar it lives in; null when nothing was updated. */
  updateEvent(userId: string, eventId: string, data: Partial<InterviewEventData>, provider?: CalendarProvider | null): Promise<string | null>
  /** Cancel an event; false when nothing was cancelled. */
  cancelEvent(userId: string, eventId: string, provider?: CalendarProvider | null): Promise<boolean>
  /** Busy intervals from the user's connected calendar; empty when nothing is connected. */
  busyIntervals(userId: string, from: Date, to: Date): Promise<CalendarBusyInterval[]>
  /** Members of the organization with a connected calendar whose email matches one of `emails`. */
  connectedMemberIdsByEmail(organizationId: string, emails: readonly string[]): Promise<string[]>
}

let registered: CalendarBridgeProvider | null = null

/** Called once at startup by the Enterprise Edition. */
export function registerCalendarBridge(provider: CalendarBridgeProvider): void {
  registered = provider
}

export const calendarBridge: CalendarBridgeProvider = {
  createEvent: (userId, data) => registered ? registered.createEvent(userId, data) : Promise.resolve(null),
  updateEvent: (userId, eventId, data, provider) => registered ? registered.updateEvent(userId, eventId, data, provider) : Promise.resolve(null),
  cancelEvent: (userId, eventId, provider) => registered ? registered.cancelEvent(userId, eventId, provider) : Promise.resolve(false),
  busyIntervals: (userId, from, to) => registered ? registered.busyIntervals(userId, from, to) : Promise.resolve([]),
  connectedMemberIdsByEmail: (organizationId, emails) => registered ? registered.connectedMemberIdsByEmail(organizationId, emails) : Promise.resolve([]),
}
