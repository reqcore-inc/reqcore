/**
 * Types shared by the calendar dispatch layer (`calendar.ts`) and the
 * provider modules (`google-calendar.ts`, `microsoft-calendar.ts`).
 */

export type CalendarProvider = 'google' | 'microsoft'

/** What an interview looks like to a calendar, independent of provider. */
export interface InterviewEventData {
  title: string
  description: string
  startTime: Date
  durationMinutes: number
  timezone: string
  location: string | null
  candidateEmail: string | null
  candidateName: string
  interviewerEmails: string[]
  /**
   * Whether the provider should email attendees about the event. Google
   * honours `false`; Microsoft Graph always sends invitations to attendees
   * of an event the user organises, so the flag is advisory there.
   */
  sendUpdates?: boolean
}

/** A created event: provider ID plus a link the recruiter can open. */
export interface CalendarEventRef {
  id: string
  htmlLink: string
}

export interface CalendarBusyInterval {
  start: string
  end: string
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function isValidEmail(value: string): boolean {
  return EMAIL_RE.test(value.trim())
}
