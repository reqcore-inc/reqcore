import { describe, expect, it } from 'vitest'
import {
  bookingRequestEffectiveStatus,
  filterAvailableSlots,
  generateBookingSlots,
  groupSlotsByDay,
  slotOverlapsBusy,
  validateAvailabilityRules,
  zonedDateTimeToUtc,
} from '../../shared/interview-booking'
import {
  buildBookingUrl,
  buildResponseUrl,
  generateBookingToken,
  verifyBookingToken,
  verifyInterviewToken,
} from '../../server/utils/interview-token'
import { buildInterviewConversationBody } from '../../server/utils/interview-conversation'

const NOW = new Date('2026-09-01T08:00:00.000Z')

const baseRules = {
  startDate: '2026-09-07',
  endDate: '2026-09-11',
  weekdays: [1, 2, 3, 4, 5],
  windows: [{ start: '09:00', end: '11:00' }],
  durationMinutes: 60,
  timezone: 'Europe/Oslo',
  minNoticeHours: 12,
}

describe('zonedDateTimeToUtc', () => {
  it('converts Oslo summer time (UTC+2) to the right instant', () => {
    expect(zonedDateTimeToUtc('2026-09-07', '09:00', 'Europe/Oslo')?.toISOString()).toBe('2026-09-07T07:00:00.000Z')
  })

  it('converts Oslo winter time (UTC+1) to the right instant', () => {
    expect(zonedDateTimeToUtc('2026-12-07', '09:00', 'Europe/Oslo')?.toISOString()).toBe('2026-12-07T08:00:00.000Z')
  })

  it('handles zones west of UTC and rejects garbage', () => {
    expect(zonedDateTimeToUtc('2026-09-07', '09:00', 'America/New_York')?.toISOString()).toBe('2026-09-07T13:00:00.000Z')
    expect(zonedDateTimeToUtc('2026-13-07', '09:00', 'Europe/Oslo')).toBeNull()
    expect(zonedDateTimeToUtc('2026-09-07', '25:00', 'Europe/Oslo')).toBeNull()
    expect(zonedDateTimeToUtc('2026-09-07', '09:00', 'Mars/Olympus')).toBeNull()
  })
})

describe('generateBookingSlots', () => {
  it('expands weekdays × windows into UTC slot starts in the recruiter timezone', () => {
    const slots = generateBookingSlots(baseRules, NOW)
    // 5 weekdays × 2 hourly slots (09:00, 10:00) in a 09–11 window
    expect(slots).toHaveLength(10)
    expect(slots[0]).toBe('2026-09-07T07:00:00.000Z')
    expect(slots[1]).toBe('2026-09-07T08:00:00.000Z')
    expect(slots.at(-1)).toBe('2026-09-11T08:00:00.000Z')
  })

  it('skips weekend dates and honours a custom step', () => {
    const slots = generateBookingSlots({
      ...baseRules,
      startDate: '2026-09-05', // Saturday
      endDate: '2026-09-07', // Monday
      stepMinutes: 30,
    }, NOW)
    // Only Monday 7 Sep: 09:00, 09:30, 10:00 (a 60-min slot must end by 11:00)
    expect(slots).toEqual([
      '2026-09-07T07:00:00.000Z',
      '2026-09-07T07:30:00.000Z',
      '2026-09-07T08:00:00.000Z',
    ])
  })

  it('drops slots inside the minimum notice window and explicit exclusions', () => {
    const soon = generateBookingSlots({
      ...baseRules,
      startDate: '2026-09-01',
      endDate: '2026-09-01',
      windows: [{ start: '09:00', end: '13:00' }],
      minNoticeHours: 2,
    }, NOW) // 08:00Z = 10:00 Oslo → earliest bookable is 12:00 Oslo
    expect(soon).toEqual(['2026-09-01T10:00:00.000Z'])

    const excluded = generateBookingSlots({
      ...baseRules,
      endDate: '2026-09-07',
      excludedSlots: ['2026-09-07T07:00:00.000Z'],
    }, NOW)
    expect(excluded).toEqual(['2026-09-07T08:00:00.000Z'])
  })

  it('returns nothing for invalid rules and reports why', () => {
    const rules = { ...baseRules, windows: [{ start: '11:00', end: '09:00' }] }
    expect(generateBookingSlots(rules, NOW)).toEqual([])
    expect(validateAvailabilityRules(rules).map(e => e.field)).toContain('windows')
    expect(validateAvailabilityRules({ ...baseRules, endDate: '2026-09-01' }).map(e => e.field)).toContain('range')
    expect(validateAvailabilityRules({ ...baseRules, weekdays: [] }).map(e => e.field)).toContain('weekdays')
    expect(validateAvailabilityRules(baseRules)).toEqual([])
  })
})

describe('slot filtering', () => {
  const busy = [{ start: '2026-09-07T07:30:00.000Z', end: '2026-09-07T08:30:00.000Z' }]

  it('treats any overlap as a conflict but lets back-to-back slots through', () => {
    expect(slotOverlapsBusy('2026-09-07T07:00:00.000Z', 60, busy)).toBe(true)
    expect(slotOverlapsBusy('2026-09-07T08:00:00.000Z', 60, busy)).toBe(true)
    expect(slotOverlapsBusy('2026-09-07T08:30:00.000Z', 60, busy)).toBe(false)
    expect(slotOverlapsBusy('2026-09-07T06:00:00.000Z', 90, busy)).toBe(false)
  })

  it('removes past and busy slots together', () => {
    const slots = ['2026-08-31T07:00:00.000Z', '2026-09-07T07:00:00.000Z', '2026-09-07T09:00:00.000Z']
    expect(filterAvailableSlots(slots, 60, busy, { now: NOW })).toEqual(['2026-09-07T09:00:00.000Z'])
  })

  it('applies the minimum notice window, not just "in the future"', () => {
    // The notice window keeps moving after the slots were generated, so a slot
    // still hours away can already be too close to book.
    const slots = ['2026-09-01T09:00:00.000Z', '2026-09-01T20:00:00.000Z']
    expect(filterAvailableSlots(slots, 60, [], { now: NOW })).toEqual(slots)
    expect(filterAvailableSlots(slots, 60, [], { now: NOW, minNoticeMs: 4 * 3_600_000 })).toEqual(['2026-09-01T20:00:00.000Z'])
    expect(filterAvailableSlots(slots, 60, [], { now: NOW, minNoticeMs: 24 * 3_600_000 })).toEqual([])
  })

  it('groups by calendar day in the viewer timezone', () => {
    const groups = groupSlotsByDay(['2026-09-07T22:30:00.000Z', '2026-09-07T23:30:00.000Z'], 'Europe/Oslo')
    // 22:30Z is 00:30 on 8 Sep in Oslo — both land on the same Oslo day
    expect(groups).toHaveLength(1)
    expect(groups[0]!.key).toBe('2026-09-08')
    expect(groupSlotsByDay(['2026-09-07T22:30:00.000Z', '2026-09-07T23:30:00.000Z'], 'UTC')[0]!.key).toBe('2026-09-07')
  })
})

describe('bookingRequestEffectiveStatus', () => {
  const request = { status: 'open' as const, expiresAt: '2026-09-10T00:00:00.000Z', slots: ['2026-09-07T07:00:00.000Z'] }

  it('keeps an open request open while the link and a future slot remain', () => {
    expect(bookingRequestEffectiveStatus(request, NOW)).toBe('open')
  })

  it('reads as expired once the link lapses or every slot is in the past', () => {
    expect(bookingRequestEffectiveStatus(request, new Date('2026-09-10T00:00:01.000Z'))).toBe('expired')
    expect(bookingRequestEffectiveStatus(request, new Date('2026-09-07T07:00:01.000Z'))).toBe('expired')
  })

  it('never rewrites a terminal status', () => {
    expect(bookingRequestEffectiveStatus({ ...request, status: 'booked' }, new Date('2030-01-01'))).toBe('booked')
    expect(bookingRequestEffectiveStatus({ ...request, status: 'cancelled' }, new Date('2030-01-01'))).toBe('cancelled')
  })
})

describe('booking tokens', () => {
  const requestId = '5f1c7b0e-4d1c-4f1c-9d3e-3f4b6a1c2d3e'
  // Relative to now: verification checks expiry against the real clock, so a
  // fixed date turns this test red the day it passes.
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000)

  it('signs a booking link that verifies only as a booking token', () => {
    const url = new URL(buildBookingUrl('https://reqcore.com', requestId, 'test-secret', expiresAt))
    const token = url.searchParams.get('token')!
    expect(url.pathname).toBe('/interview/book')
    expect(verifyBookingToken(token, 'test-secret')).toMatchObject({ id: requestId, purpose: 'interview_booking' })
    expect(verifyBookingToken(token, 'wrong-secret')).toBeNull()
    // A booking token must not open the interview-response flow.
    expect(verifyInterviewToken(token, 'test-secret')).toBeNull()
  })

  it('does not accept a response token as a booking token', () => {
    const responseToken = new URL(buildResponseUrl('https://reqcore.com', requestId, 'test-secret')).searchParams.get('token')!
    expect(verifyInterviewToken(responseToken, 'test-secret')).toMatchObject({ purpose: 'interview_response' })
    expect(verifyBookingToken(responseToken, 'test-secret')).toBeNull()
  })

  it('outlives the request expiry so the link can explain itself', () => {
    const token = generateBookingToken(requestId, 'test-secret', new Date(Date.now() - 24 * 3_600_000))
    expect(verifyBookingToken(token, 'test-secret')).not.toBeNull()
  })
})

describe('confirmation message', () => {
  it('reads as a confirmation rather than an invitation', () => {
    const body = buildInterviewConversationBody({
      kind: 'interview_confirmation',
      candidateFirstName: 'Avery',
      title: 'Technical interview',
      type: 'video',
      date: 'Monday, September 7, 2026',
      time: '9:00 AM GMT+2',
      duration: 60,
      location: 'https://meet.example.com/x',
      interviewers: ['lead@example.com'],
      personalNote: null,
    })
    expect(body).toContain('is confirmed')
    expect(body).not.toContain("We'd like to invite you")
    expect(body).toContain('Date: Monday, September 7, 2026')
    expect(body).toContain('calendar invitation is attached')
  })
})
