import { describe, expect, it } from 'vitest'
import {
  ANONYMOUS_ALIAS_LENGTH,
  anonymousAlias,
  anonymousDisplayName,
  anonymousDocumentName,
  isPreShortlistCategory,
  maskedFlatIdentityFields,
  maskedIdentityFields,
} from '../../shared/anonymous-screening'
import {
  isCandidateAnonymous,
  maskApplicationRows,
  maskCandidate,
  type AnonymousScreening,
} from '../../server/utils/anonymousScreening'
import { updateOrgSettingsSchema } from '../../server/utils/schemas/orgSettings'

/** An enabled context whose inbox stage is the fixed `new` key. */
const enabled: AnonymousScreening = {
  enabled: true,
  preShortlistKeys: ['new'],
  isPreShortlist: (status: string) => status === 'new',
}

const disabled: AnonymousScreening = {
  enabled: false,
  preShortlistKeys: [],
  isPreShortlist: () => false,
}

function applicationRow(overrides: Partial<{ status: string, candidateId: string }> = {}) {
  return {
    id: 'app-1',
    status: 'new',
    candidateId: 'cand-1',
    candidateFirstName: 'Ola',
    candidateLastName: 'Nordmann',
    candidateEmail: 'ola.nordmann@example.com',
    ...overrides,
  }
}

describe('anonymous screening — what counts as pre-shortlist', () => {
  it('treats only the inbox as pre-shortlist', () => {
    expect(isPreShortlistCategory('new')).toBe(true)
    expect(isPreShortlistCategory('in_progress')).toBe(false)
    expect(isPreShortlistCategory('hired')).toBe(false)
  })

  it('reveals a candidate rejected straight out of the inbox, who has to be written to', () => {
    expect(isPreShortlistCategory('rejected')).toBe(false)
  })
})

describe('anonymous screening — aliases', () => {
  it('is stable for the same candidate, so one person reads as one alias', () => {
    expect(anonymousAlias('cand-1')).toBe(anonymousAlias('cand-1'))
  })

  it('gives different candidates different aliases', () => {
    expect(anonymousAlias('cand-1')).not.toBe(anonymousAlias('cand-2'))
  })

  it('uses a fixed length and no look-alike characters', () => {
    for (const id of ['a', 'cand-1', crypto.randomUUID(), 'x'.repeat(200)]) {
      const alias = anonymousAlias(id)
      expect(alias).toHaveLength(ANONYMOUS_ALIAS_LENGTH)
      expect(alias).toMatch(/^[A-HJ-NP-Z2-9]+$/)
    }
  })

  it('formats a display name without any word that would need translating', () => {
    expect(anonymousDisplayName('cand-1')).toBe(`#${anonymousAlias('cand-1')}`)
  })

  it('replaces a filename that would otherwise carry the name', () => {
    expect(anonymousDocumentName('cand-1', 'resume')).toBe(`${anonymousDisplayName('cand-1')}-resume`)
  })

  it('spreads aliases across the alphabet rather than clustering', () => {
    const ids = Array.from({ length: 2000 }, (_, i) => `candidate-${i}`)
    const aliases = new Set(ids.map(anonymousAlias))
    // Collisions are cosmetic, not a correctness problem — but 2000 ids landing
    // on far fewer aliases would mean the hash is not spreading at all.
    expect(aliases.size).toBeGreaterThan(1990)
  })
})

describe('anonymous screening — masking application rows', () => {
  it('replaces name and email for an application still in the inbox', () => {
    const [masked] = maskApplicationRows([applicationRow()], enabled)

    expect(masked!.anonymized).toBe(true)
    expect(masked!.anonymousAlias).toBe(anonymousAlias('cand-1'))
    expect(masked!.candidateFirstName).toBe(anonymousDisplayName('cand-1'))
    expect(masked!.candidateLastName).toBe('')
    expect(masked!.candidateEmail).toBe('')
  })

  it('leaves a shortlisted application untouched', () => {
    const [row] = maskApplicationRows([applicationRow({ status: 'interview' })], enabled)

    expect(row!.anonymized).toBe(false)
    expect(row!.candidateFirstName).toBe('Ola')
    expect(row!.candidateEmail).toBe('ola.nordmann@example.com')
  })

  it('marks every row even when the organization has the feature off', () => {
    const [row] = maskApplicationRows([applicationRow()], disabled)

    expect(row!.anonymized).toBe(false)
    expect(row!.anonymousAlias).toBeNull()
    expect(row!.candidateFirstName).toBe('Ola')
  })

  it('keeps the non-identifying columns a screener decides on', () => {
    const [masked] = maskApplicationRows(
      [{ ...applicationRow(), score: 82, createdAt: '2026-01-01' }],
      enabled,
    )

    expect(masked!.score).toBe(82)
    expect(masked!.createdAt).toBe('2026-01-01')
  })

  it('leaves email a string, since callers sort and lowercase it', () => {
    const [masked] = maskApplicationRows([applicationRow()], enabled)

    expect(typeof masked!.candidateEmail).toBe('string')
    expect(() => masked!.candidateEmail.toLowerCase()).not.toThrow()
  })
})

describe('anonymous screening — candidate-level anonymity', () => {
  it('is anonymous while every application is still in the inbox', () => {
    expect(isCandidateAnonymous([{ status: 'new' }, { status: 'new' }], enabled)).toBe(true)
  })

  it('is revealed as soon as one application has been shortlisted', () => {
    expect(isCandidateAnonymous([{ status: 'new' }, { status: 'interview' }], enabled)).toBe(false)
  })

  it('never anonymizes somebody with no applications at all', () => {
    // Added by hand, imported, or sitting in the talent bank — there is no
    // first pass to be blind about.
    expect(isCandidateAnonymous([], enabled)).toBe(false)
  })

  it('is never anonymous when the organization has the feature off', () => {
    expect(isCandidateAnonymous([{ status: 'new' }], disabled)).toBe(false)
  })
})

describe('anonymous screening — masking candidate records', () => {
  const candidate = {
    id: 'cand-1',
    firstName: 'Ola',
    lastName: 'Nordmann',
    displayName: 'Ola Nordmann',
    email: 'ola.nordmann@example.com',
    phone: '+47 900 00 000',
    gender: 'male',
    dateOfBirth: '1990-04-02',
    quickNotes: 'Strong on Postgres',
  }

  it('removes name, age, gender and contact details together', () => {
    const masked = maskCandidate(candidate, true)

    expect(masked.anonymized).toBe(true)
    expect(masked.firstName).toBe(anonymousDisplayName('cand-1'))
    expect(masked.displayName).toBe(anonymousDisplayName('cand-1'))
    expect(masked.gender).toBeNull()
    expect(masked.dateOfBirth).toBeNull()
    expect(masked.phone).toBeNull()
    expect(masked.email).toBe('')
  })

  it('leaves a revealed candidate exactly as they were', () => {
    const masked = maskCandidate(candidate, false)

    expect(masked.anonymized).toBe(false)
    expect(masked.gender).toBe('male')
    expect(masked.dateOfBirth).toBe('1990-04-02')
  })

  it('masks the same fields whichever shape the row is in', () => {
    expect(maskedIdentityFields('cand-1').firstName)
      .toBe(maskedFlatIdentityFields('cand-1').candidateFirstName)
  })
})

describe('anonymous screening — the setting', () => {
  it('accepts the switch', () => {
    expect(updateOrgSettingsSchema.parse({ anonymousScreeningEnabled: true }))
      .toMatchObject({ anonymousScreeningEnabled: true })
  })

  it('leaves it undefined when not sent, so a partial save cannot turn it off', () => {
    expect(updateOrgSettingsSchema.parse({ dateFormat: 'dmy' }).anonymousScreeningEnabled)
      .toBeUndefined()
  })

  it('rejects a non-boolean', () => {
    expect(updateOrgSettingsSchema.safeParse({ anonymousScreeningEnabled: 'yes' }).success)
      .toBe(false)
  })
})
