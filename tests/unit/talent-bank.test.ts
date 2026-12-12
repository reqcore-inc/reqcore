import { describe, expect, it } from 'vitest'
import {
  TALENT_BANK_REMINDER_DAYS,
  addCalendarMonths,
  extendTalentBankExpiry,
  isInTalentBank,
  keywordTokens,
  scoreTalentBankMatch,
  talentBankStatus,
} from '../../shared/talent-bank'
import { generateTalentBankToken, verifyTalentBankToken } from '../../server/utils/talent-bank-token'
import { computeRetentionState } from '../../server/utils/retention'
import { publicApplicationSchema } from '../../server/utils/schemas/publicApplication'
import { candidateQuerySchema } from '../../server/utils/schemas/candidate'
import { updateOrgSettingsSchema } from '../../server/utils/schemas/orgSettings'

const NOW = new Date('2026-09-05T10:00:00Z')
const SECRET = 'a-secret-that-is-at-least-thirty-two-characters-long'

describe('talent bank expiry', () => {
  it('extends from now by the org period', () => {
    expect(extendTalentBankExpiry(null, NOW, 12)).toEqual(addCalendarMonths(NOW, 12))
  })

  it('never shortens an existing, later expiry', () => {
    const later = new Date('2028-01-01T00:00:00Z')
    expect(extendTalentBankExpiry(later, NOW, 3)).toEqual(later)
  })

  it('classifies status around the reminder window', () => {
    expect(talentBankStatus(null, NOW)).toBe('none')
    expect(talentBankStatus(new Date('2026-09-01T00:00:00Z'), NOW)).toBe('expired')
    const soon = new Date(NOW.getTime() + (TALENT_BANK_REMINDER_DAYS - 1) * 86_400_000)
    expect(talentBankStatus(soon, NOW)).toBe('expiring')
    expect(talentBankStatus(new Date('2027-09-01T00:00:00Z'), NOW)).toBe('active')
    expect(isInTalentBank(soon, NOW)).toBe(true)
    expect(isInTalentBank(new Date('2026-09-01T00:00:00Z'), NOW)).toBe(false)
  })
})

describe('talent bank consent as a retention floor', () => {
  const base = {
    latestProcessEnd: new Date('2024-01-01T00:00:00Z'),
    candidateCreatedAt: new Date('2023-12-01T00:00:00Z'),
    retentionActivatedAt: new Date('2024-01-01T00:00:00Z'),
    retentionMonths: 12,
    exemptUntil: null,
    now: NOW,
  }

  it('keeps a consented candidate past the process-based expiry', () => {
    const consentUntil = new Date('2027-03-01T00:00:00Z')
    const state = computeRetentionState({ ...base, talentBankExpiresAt: consentUntil })
    expect(state.status).toBe('active')
    expect(state.expiresAt).toEqual(consentUntil)
  })

  it('does nothing once the consent has run out', () => {
    const state = computeRetentionState({ ...base, talentBankExpiresAt: new Date('2026-01-01T00:00:00Z') })
    expect(state.status).toBe('expired')
  })

  it('is a floor, not a ceiling: an earlier consent date never shortens retention', () => {
    const recent = { ...base, latestProcessEnd: new Date('2026-08-01T00:00:00Z') }
    const withoutConsent = computeRetentionState(recent)
    const withEarlyConsent = computeRetentionState({ ...recent, talentBankExpiresAt: new Date('2026-10-01T00:00:00Z') })
    expect(withEarlyConsent.expiresAt).toEqual(withoutConsent.expiresAt)
  })
})

describe('talent bank token', () => {
  it('round-trips a candidate id', () => {
    const token = generateTalentBankToken('cand-1', SECRET)
    expect(verifyTalentBankToken(token, SECRET)?.id).toBe('cand-1')
  })

  it('rejects a tampered signature and a different secret', () => {
    const token = generateTalentBankToken('cand-1', SECRET)
    expect(verifyTalentBankToken(token.slice(0, -2) + 'zz', SECRET)).toBeNull()
    expect(verifyTalentBankToken(token, SECRET + 'x')).toBeNull()
  })

  it('rejects an expired token', () => {
    const token = generateTalentBankToken('cand-1', SECRET, -1)
    expect(verifyTalentBankToken(token, SECRET)).toBeNull()
  })

  it('is not interchangeable with another signed-link flow', () => {
    const payload = Buffer.from(JSON.stringify({ id: 'cand-1', purpose: 'referral_portal', exp: Date.now() + 1000 })).toString('base64url')
    const { createHmac } = require('node:crypto')
    const sig = createHmac('sha256', SECRET).update(payload).digest('hex')
    expect(verifyTalentBankToken(`${payload}.${sig}`, SECRET)).toBeNull()
  })
})

describe('application form opt-in', () => {
  const valid = {
    firstName: 'Kari',
    lastName: 'Nordmann',
    email: 'kari@example.com',
    privacyAccepted: true,
  }

  it('defaults to no when absent', () => {
    expect(publicApplicationSchema.parse(valid).talentBankOptIn).toBe(false)
  })

  it('reads the multipart string forms as yes', () => {
    expect(publicApplicationSchema.parse({ ...valid, talentBankOptIn: 'true' }).talentBankOptIn).toBe(true)
    expect(publicApplicationSchema.parse({ ...valid, talentBankOptIn: 'on' }).talentBankOptIn).toBe(true)
    expect(publicApplicationSchema.parse({ ...valid, talentBankOptIn: 'false' }).talentBankOptIn).toBe(false)
  })

  it('is never required', () => {
    expect(() => publicApplicationSchema.parse({ ...valid, talentBankOptIn: false })).not.toThrow()
  })
})

describe('candidate list filters', () => {
  it('accepts the talent bank and exclude-job filters', () => {
    const q = candidateQuerySchema.parse({ talentBank: 'true', excludeJobId: 'job-1' })
    expect(q.talentBank).toBe('true')
    expect(q.excludeJobId).toBe('job-1')
    expect(() => candidateQuerySchema.parse({ talentBank: 'yes' })).toThrow()
  })
})

describe('org settings', () => {
  it('bounds the on-file period', () => {
    expect(updateOrgSettingsSchema.parse({ talentBankEnabled: true, talentBankMonths: '12' }).talentBankMonths).toBe(12)
    expect(() => updateOrgSettingsSchema.parse({ talentBankMonths: 1 })).toThrow()
    expect(() => updateOrgSettingsSchema.parse({ talentBankMonths: 48 })).toThrow()
  })
})

describe('talent bank matching', () => {
  it('tokenises and drops stopwords', () => {
    expect(keywordTokens('Senior Backend Developer with Kubernetes and Go')).toEqual(['backend', 'developer', 'kubernetes'])
  })

  it('ranks CV overlap on the title above a body-only overlap', () => {
    const terms = { titleTerms: ['backend', 'developer'], bodyTerms: ['kubernetes', 'postgres'] }
    const strong = scoreTalentBankMatch(terms, {
      text: 'Backend developer, ten years of Postgres',
      previousJobTitles: [],
      bestStageCategory: null,
      bestScore: null,
    })
    const weak = scoreTalentBankMatch(terms, {
      text: 'Postgres administrator',
      previousJobTitles: [],
      bestStageCategory: null,
      bestScore: null,
    })
    expect(strong.score).toBeGreaterThan(weak.score)
    expect(strong.matchedTerms).toContain('backend')
  })

  it('gives credit for having reached an interview before', () => {
    const terms = { titleTerms: [], bodyTerms: [] }
    const interviewed = scoreTalentBankMatch(terms, { text: '', previousJobTitles: [], bestStageCategory: 'in_progress', bestScore: null })
    const screenedOut = scoreTalentBankMatch(terms, { text: '', previousJobTitles: [], bestStageCategory: 'rejected', bestScore: null })
    expect(interviewed.score).toBeGreaterThan(screenedOut.score)
  })
})
