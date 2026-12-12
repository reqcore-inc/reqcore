import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  CONTENT_LANGUAGES,
  CONTENT_LANGUAGE_TAGS,
  CONTENT_LANGUAGE_NAMES,
  DEFAULT_CONTENT_LANGUAGE,
  isContentLanguage,
  resolveContentLanguage,
  contentLanguageTag,
} from '../../shared/content-language'
import {
  candidateEmailStrings,
  candidateEmailLocale,
  hasCandidateEmailStrings,
  formatEmailDate,
} from '../../server/utils/emails/candidate-strings'
import { inThisEdition } from '../edition'

const root = join(__dirname, '../..')
const read = (p: string) => readFileSync(join(root, p), 'utf8')

describe('content language', () => {
  it('has a BCP 47 tag and an endonym for every language', () => {
    for (const code of CONTENT_LANGUAGES) {
      expect(CONTENT_LANGUAGE_TAGS[code]).toMatch(/^[a-z]{2}-[A-Z]{2}$/)
      expect(CONTENT_LANGUAGE_NAMES[code]).toBeTruthy()
    }
  })

  it('accepts a regioned tag, not just the bare subtag', () => {
    // A `lang` attribute or Accept-Language header arrives regioned. Rejecting
    // `nb-NO` for not being `nb` would silently fall back to English.
    expect(resolveContentLanguage('nb-NO')).toBe('nb')
    expect(resolveContentLanguage('nb')).toBe('nb')
    expect(resolveContentLanguage('NB_no')).toBe('nb')
  })

  it('falls back to the default for anything unrecognised', () => {
    for (const bad of ['', '   ', 'zz', 'klingon', null, undefined, 42, {}]) {
      expect(resolveContentLanguage(bad)).toBe(DEFAULT_CONTENT_LANGUAGE)
    }
    expect(isContentLanguage('zz')).toBe(false)
    expect(isContentLanguage('nb')).toBe(true)
  })

  it('renders a regioned tag for the lang attribute', () => {
    expect(contentLanguageTag('nb')).toBe('nb-NO')
    expect(contentLanguageTag(null)).toBe('en-US')
  })
})

describe('candidate email strings', () => {
  it('ships complete copy for the locales the app claims are complete', () => {
    // nuxt.config marks de/es/fr/vi `partial: true` and en/nb complete. The
    // email catalogue must at least cover the ones claimed complete.
    expect(hasCandidateEmailStrings('en')).toBe(true)
    expect(hasCandidateEmailStrings('nb')).toBe(true)
  })

  it('falls back to English rather than throwing on a language with no copy', () => {
    const de = candidateEmailStrings('de')
    expect(de).toBe(candidateEmailStrings('en'))
    expect(candidateEmailStrings(null)).toBe(candidateEmailStrings('en'))
    expect(candidateEmailStrings(undefined)).toBe(candidateEmailStrings('en'))
  })

  it('marks a fallback email as English, not as the language that was asked for', () => {
    // Tagging English text `lang="de"` would have a screen reader read English
    // aloud with a German synthesiser — worse than the untranslated copy alone.
    expect(candidateEmailLocale('de')).toBe('en-US')
    expect(candidateEmailLocale('nb')).toBe('nb-NO')
    expect(candidateEmailLocale(null)).toBe('en-US')
  })

  it('has the same shape in every translated locale', () => {
    const shape = (v: unknown): unknown => {
      if (typeof v === 'function') return 'fn'
      if (v && typeof v === 'object') {
        return Object.fromEntries(
          Object.entries(v as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b))
            .map(([k, val]) => [k, shape(val)]),
        )
      }
      return typeof v
    }
    for (const code of CONTENT_LANGUAGES.filter(hasCandidateEmailStrings)) {
      expect(shape(candidateEmailStrings(code))).toEqual(shape(candidateEmailStrings('en')))
    }
  })

  it('actually translates the consent-withdrawal copy rather than reusing English', () => {
    // The art. 7(3) withdrawal mechanism is the one that most needs to be in
    // the recipient's language, so guard it specifically against a locale that
    // was added as a copy of `en`.
    const en = candidateEmailStrings('en').talentBankReminder
    const nb = candidateEmailStrings('nb').talentBankReminder
    expect(nb.subject('Acme')).not.toBe(en.subject('Acme'))
    expect(nb.renewOrLapse(12)).not.toBe(en.renewOrLapse(12))
    expect(nb.cta(12)).not.toBe(en.cta(12))
    // …and still interpolates.
    expect(nb.renewOrLapse(12)).toContain('12')
    expect(nb.subject('Acme')).toContain('Acme')
  })

  it('formats dates in the language the email is written in', () => {
    const date = new Date('2026-03-09T12:00:00Z')
    expect(formatEmailDate(date, 'en')).toBe('March 9, 2026')
    expect(formatEmailDate(date, 'nb')).toContain('mars')
    // A fallback-English email gets an English date, matching its own `lang`.
    expect(formatEmailDate(date, 'de')).toBe(formatEmailDate(date, 'en'))
  })
})

describe('candidate-facing emails are wired to the org language', () => {
  const email = read('server/utils/email.ts')

  it('takes a language on every email Reqcore writes to a candidate', () => {
    for (const fn of [
      'sendReferralInviteEmail',
      'sendReferrerPortalEmail',
      'sendTalentBankConfirmationEmail',
      'sendTalentBankRenewalReminderEmail',
      'sendCandidateMessageEmail',
      'sendInterviewInvitationEmail',
    ]) {
      const start = email.indexOf(`export async function ${fn}(params: {`)
      expect(start, `${fn} not found`).toBeGreaterThan(-1)
      const signature = email.slice(start, email.indexOf('}): Promise<', start))
      expect(signature, `${fn} takes no language`).toMatch(/language\?: ContentLanguage \| null/)
    }
  })

  it('no longer formats candidate dates in a hardcoded locale', () => {
    expect(email).not.toMatch(/toLocaleDateString\('en-GB'/)
  })

  it('resolves the language from the org at each candidate-facing call site', () => {
    for (const file of inThisEdition([
      'ee/server/api/public/referrals/index.post.ts',
      'ee/server/api/referrers/index.post.ts',
      'ee/server/api/referrers/[id]/invite.post.ts',
      'server/utils/conversation-delivery.ts',
    ])) {
      expect(read(file), `${file} does not resolve a content language`)
        .toMatch(/orgContentLanguage\(/)
    }
  })

  it('joins the language into the reminder sweep instead of querying per row', () => {
    // This batch spans every org with a reminder due; a lookup per row would
    // turn one query into hundreds.
    const talentBank = read('server/utils/talent-bank.ts')
    expect(talentBank).toMatch(/contentLanguage: careerPage\.contentLanguage/)
    expect(talentBank).toMatch(/leftJoin\(careerPage/)
  })
})

describe('email layout declares its language', () => {
  it('takes a lang and defaults to English', () => {
    const templates = read('server/utils/notifications/templates.ts')
    expect(templates).toMatch(/lang\?: string/)
    expect(templates).toMatch(/<html lang="\$\{escapeHtml\(lang\)\}">/)
    expect(templates).not.toMatch(/<html lang="en">/)
  })

  it('leaves no hardcoded lang="en" in the interview template', () => {
    expect(read('server/utils/email.ts')).not.toMatch(/<html lang="en">/)
  })
})
