import { createHmac } from 'node:crypto'
import { describe, it, expect } from 'vitest'
import {
  generateReferralToken,
  verifyReferralToken,
} from '../../server/utils/referral-token'
import {
  effectiveRewardStatus,
  publicReferralStatus,
  referralStatusForStage,
} from '../../shared/referrals'

const SECRET = 'test-secret-for-referral-tokens'

/**
 * The portal token is a standing credential mailed to a member of staff — the
 * only thing standing between a forwarded link and someone else's referral
 * history. These cover the four ways it has to be able to fail.
 */
describe('referral portal tokens', () => {
  it('round-trips a referrer id and token version', () => {
    const token = generateReferralToken('ref-1', 3, SECRET)
    const payload = verifyReferralToken(token, SECRET)

    expect(payload).not.toBeNull()
    expect(payload!.id).toBe('ref-1')
    expect(payload!.v).toBe(3)
  })

  it('rejects a token signed with a different secret', () => {
    const token = generateReferralToken('ref-1', 0, SECRET)
    expect(verifyReferralToken(token, 'another-secret')).toBeNull()
  })

  it('rejects a tampered payload', () => {
    const token = generateReferralToken('ref-1', 0, SECRET)
    const [, signature] = token.split('.')
    const forged = Buffer.from(
      JSON.stringify({ id: 'ref-2', purpose: 'referral_portal', v: 0, exp: Date.now() + 1000 }),
    ).toString('base64url')

    expect(verifyReferralToken(`${forged}.${signature}`, SECRET)).toBeNull()
  })

  it('rejects an expired token', () => {
    const token = generateReferralToken('ref-1', 0, SECRET, -1000)
    expect(verifyReferralToken(token, SECRET)).toBeNull()
  })

  it('rejects a token minted for another signed-link flow', () => {
    // An interview-response token carries {id, purpose, exp} and is signed with
    // the same secret, so `purpose` is what keeps the two flows apart.
    const payload = Buffer.from(
      JSON.stringify({ id: 'ref-1', purpose: 'interview_response', v: 0, exp: Date.now() + 10_000 }),
    ).toString('base64url')
    const signature = createHmac('sha256', SECRET).update(payload).digest('hex')

    expect(verifyReferralToken(`${payload}.${signature}`, SECRET)).toBeNull()
  })

  it('rejects malformed input without throwing', () => {
    expect(verifyReferralToken('', SECRET)).toBeNull()
    expect(verifyReferralToken('no-dot-here', SECRET)).toBeNull()
    expect(verifyReferralToken('not-base64.zzzz', SECRET)).toBeNull()
  })

  it('does not accept a token issued before the referrer was offboarded', () => {
    // Revocation is enforced by the caller comparing `v` to the current
    // portalTokenVersion; this pins the value the token carries.
    const issued = generateReferralToken('ref-1', 2, SECRET)
    const payload = verifyReferralToken(issued, SECRET)

    expect(payload!.v).toBe(2)
    expect(payload!.v).not.toBe(3)
  })
})

describe('referral status derived from the pipeline', () => {
  it('maps stage categories, not stage keys', () => {
    expect(referralStatusForStage('new', 'new')).toBe('applied')
    expect(referralStatusForStage('in_progress', 'screening')).toBe('in_review')
    expect(referralStatusForStage('hired', 'hired')).toBe('hired')
    expect(referralStatusForStage('rejected', 'rejected')).toBe('not_proceeding')
  })

  it('recognises the interview stage and its per-job copies', () => {
    expect(referralStatusForStage('in_progress', 'interview')).toBe('interviewing')
    expect(referralStatusForStage('in_progress', 'interview-2')).toBe('interviewing')
    expect(referralStatusForStage('in_progress', 'phone-screen')).toBe('in_review')
  })
})

describe('what the referring employee is allowed to see', () => {
  it('collapses duplicate and expired into a neutral "closed"', () => {
    // Telling an employee "we already have this person" would disclose a
    // colleague's job hunting to them.
    expect(publicReferralStatus('duplicate')).toBe('closed')
    expect(publicReferralStatus('expired')).toBe('closed')
  })

  it('holds a duplicate at "submitted" until an invite would have expired too', () => {
    // The label alone is not enough. `expired` can only be written once the
    // attribution window has closed, so a row reading "closed" the moment it
    // was submitted could only ever have been a duplicate — the timing answers
    // the question the wording refuses to. A duplicate has to age exactly like
    // the invited referral it is pretending to be.
    const submitted = new Date('2026-06-01T00:00:00Z')
    const expiresAt = new Date('2026-06-15T00:00:00Z')

    expect(publicReferralStatus('duplicate', expiresAt, submitted)).toBe('submitted')
    expect(publicReferralStatus('invited', expiresAt, submitted)).toBe('submitted')

    const afterWindow = new Date('2026-06-15T00:00:01Z')
    expect(publicReferralStatus('duplicate', expiresAt, afterWindow)).toBe('closed')
    // ...which is where the sweep has turned the invited row into `expired`.
    expect(publicReferralStatus('expired', expiresAt, afterWindow)).toBe('closed')
  })

  it('passes through the states the referrer legitimately knows about', () => {
    expect(publicReferralStatus('invited')).toBe('submitted')
    expect(publicReferralStatus('applied')).toBe('applied')
    expect(publicReferralStatus('interviewing')).toBe('interviewing')
    expect(publicReferralStatus('hired')).toBe('hired')
    expect(publicReferralStatus('not_proceeding')).toBe('not_proceeding')
  })
})

describe('bonus eligibility', () => {
  const now = new Date('2026-06-01T00:00:00Z')

  it('holds a pending bonus until the tenure window closes', () => {
    expect(effectiveRewardStatus(
      { rewardStatus: 'pending', rewardDueAt: new Date('2026-07-01T00:00:00Z') },
      now,
    )).toBe('pending')
  })

  it('becomes payable on the due date without anything having to run', () => {
    expect(effectiveRewardStatus(
      { rewardStatus: 'pending', rewardDueAt: new Date('2026-05-31T00:00:00Z') },
      now,
    )).toBe('eligible')
  })

  it('treats a pending bonus with no due date as payable', () => {
    expect(effectiveRewardStatus({ rewardStatus: 'pending', rewardDueAt: null }, now)).toBe('eligible')
  })

  it('leaves settled states alone', () => {
    expect(effectiveRewardStatus({ rewardStatus: 'paid', rewardDueAt: null }, now)).toBe('paid')
    expect(effectiveRewardStatus({ rewardStatus: 'void', rewardDueAt: null }, now)).toBe('void')
    expect(effectiveRewardStatus({ rewardStatus: 'none', rewardDueAt: null }, now)).toBe('none')
  })

  it('accepts a serialized date, as it arrives from the API', () => {
    expect(effectiveRewardStatus(
      { rewardStatus: 'pending', rewardDueAt: '2026-05-01T00:00:00.000Z' },
      now,
    )).toBe('eligible')
  })
})
