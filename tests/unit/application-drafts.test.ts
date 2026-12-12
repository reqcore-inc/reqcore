import { describe, it, expect } from 'vitest'
import {
  DRAFT_CLOSED_GRACE_DAYS, DRAFT_STALE_AFTER_DAYS, isDraftExpired, isDraftReminderDue,
} from '../../shared/application-drafts'
import { generateApplicationDraftToken, verifyApplicationDraftToken } from '../../server/utils/application-draft-token'
import { generateApplicationManageToken, verifyApplicationManageToken } from '../../server/utils/application-manage-token'

const DAY = 24 * 60 * 60 * 1000
const now = new Date('2026-11-22T12:00:00Z')
const daysAgo = (n: number) => new Date(now.getTime() - n * DAY)
const inDays = (n: number) => new Date(now.getTime() + n * DAY)

describe('draft tokens', () => {
  const secret = 'test-secret-test-secret-test-secret'

  it('round-trips, expires, and rejects tampering', () => {
    const token = generateApplicationDraftToken('draft-1', secret)
    expect(verifyApplicationDraftToken(token, secret)).toEqual({ ok: true, draftId: 'draft-1' })
    expect(verifyApplicationDraftToken(token, 'other-secret-other-secret-other')).toEqual({ ok: false, reason: 'invalid' })
    expect(verifyApplicationDraftToken(`${token}0`, secret)).toEqual({ ok: false, reason: 'invalid' })
    const short = generateApplicationDraftToken('draft-1', secret, 1000)
    expect(verifyApplicationDraftToken(short, secret, Date.now() + 2000)).toEqual({ ok: false, reason: 'expired' })
  })

  it('is not interchangeable with an application manage link', () => {
    const manage = generateApplicationManageToken('app-1', secret)
    expect(verifyApplicationDraftToken(manage, secret)).toEqual({ ok: false, reason: 'invalid' })
    const draft = generateApplicationDraftToken('app-1', secret)
    expect(verifyApplicationManageToken(draft, secret).ok).toBe(false)
  })
})

describe('isDraftExpired', () => {
  it('keeps a recent draft for an open programme', () => {
    expect(isDraftExpired({ updatedAt: daysAgo(10), jobAccepting: true, jobClosedAt: null, now })).toBe(false)
  })

  it('sweeps a draft nobody touched for the stale period, open or not', () => {
    expect(isDraftExpired({ updatedAt: daysAgo(DRAFT_STALE_AFTER_DAYS + 1), jobAccepting: true, jobClosedAt: null, now })).toBe(true)
  })

  it('keeps a closed programme’s draft for the grace period, then sweeps it', () => {
    expect(isDraftExpired({ updatedAt: daysAgo(20), jobAccepting: false, jobClosedAt: daysAgo(DRAFT_CLOSED_GRACE_DAYS - 1), now })).toBe(false)
    expect(isDraftExpired({ updatedAt: daysAgo(20), jobAccepting: false, jobClosedAt: daysAgo(DRAFT_CLOSED_GRACE_DAYS + 1), now })).toBe(true)
  })
})

describe('isDraftReminderDue', () => {
  it('reminds once, inside the last three days before the deadline', () => {
    expect(isDraftReminderDue({ deadline: inDays(2), reminderSentAt: null, now })).toBe(true)
    expect(isDraftReminderDue({ deadline: inDays(2), reminderSentAt: daysAgo(0), now })).toBe(false)
    expect(isDraftReminderDue({ deadline: inDays(5), reminderSentAt: null, now })).toBe(false)
    expect(isDraftReminderDue({ deadline: daysAgo(1), reminderSentAt: null, now })).toBe(false)
    expect(isDraftReminderDue({ deadline: null, reminderSentAt: null, now })).toBe(false)
  })
})
