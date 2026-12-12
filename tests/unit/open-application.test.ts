import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  DEFAULT_OPEN_APPLICATION_AREAS,
  OPEN_APPLICATION_ACK_DEFAULT,
  OPEN_APPLICATION_ACK_PLACEHOLDERS,
  OPEN_APPLICATION_COPY,
  OPEN_APPLICATION_LIMITS,
  isListableJobKind,
  isOpenApplicationJob,
  jobMatchesArea,
  matchingAreas,
  normalizeAreas,
  openApplicationCopy,
  renderAckTemplate,
} from '../../shared/open-application'
import { recencyWeight, scoreTalentBankMatch, TALENT_BANK_RECENCY_WINDOW_DAYS } from '../../shared/talent-bank'
import { createSection, CAREER_SECTION_META, sectionTypesForScope, type CareerSection } from '../../shared/career-site'
import { careerSiteContentSchema } from '../../server/utils/schemas/careerPage'
import {
  updateOpenApplicationSchema,
  provisionOpenApplicationSchema,
  parseOpenApplicationUpdate,
} from '../../server/utils/schemas/openApplication'
import { checkFeedEligibility } from '../../server/utils/jobFeed'
import { ackFieldOrDefault, assertOpenApplicationEditable } from '../../server/utils/open-application'

const NOW = new Date('2026-09-05T10:00:00Z')

describe('job kind', () => {
  it('identifies the open application and keeps it off listing surfaces', () => {
    expect(isOpenApplicationJob({ kind: 'open_application' })).toBe(true)
    expect(isOpenApplicationJob({ kind: 'role' })).toBe(false)
    expect(isOpenApplicationJob(null)).toBe(false)

    expect(isListableJobKind({ kind: 'role' })).toBe(true)
    expect(isListableJobKind({ kind: 'open_application' })).toBe(false)
  })

  it('is ineligible for the job board feed, unfixably', () => {
    const org = { isDemo: false, ownerEmailVerified: true }
    const base = {
      status: 'open',
      isTest: false,
      visibility: 'public',
      distributeToBoards: true,
      description: 'x'.repeat(400),
      locationCountry: 'NO',
      remoteStatus: null,
      validThrough: new Date('2027-01-01'),
    }

    expect(checkFeedEligibility({ ...base, kind: 'role' }, org)).toBeNull()

    const result = checkFeedEligibility({ ...base, kind: 'open_application' }, org)
    expect(result?.code).toBe('open_application')
    // Not something the recruiter can edit their way out of — there is no
    // vacancy for a board to list.
    expect(result?.fixable).toBe(false)
  })
})

describe('areas', () => {
  it('trims, de-duplicates case-insensitively and caps', () => {
    expect(normalizeAreas([' Sales ', 'sales', 'SALES', '', '   '])).toEqual(['Sales'])
    expect(normalizeAreas(null)).toEqual([])
    expect(normalizeAreas(Array.from({ length: 50 }, (_, i) => `Area ${i}`)))
      .toHaveLength(OPEN_APPLICATION_LIMITS.maxAreas)
  })

  it('truncates an over-long label rather than dropping it', () => {
    const long = 'x'.repeat(OPEN_APPLICATION_LIMITS.areaLength + 20)
    expect(normalizeAreas([long])[0]).toHaveLength(OPEN_APPLICATION_LIMITS.areaLength)
  })

  it('ships a usable starter list', () => {
    expect(normalizeAreas(DEFAULT_OPEN_APPLICATION_AREAS)).toHaveLength(DEFAULT_OPEN_APPLICATION_AREAS.length)
  })
})

describe('matching a role to an area', () => {
  it('honours an explicit tag exactly, ignoring the title', () => {
    const job = { areaOfInterest: 'Sales', title: 'Warehouse operative', department: 'Logistics' }
    expect(jobMatchesArea(job, 'Sales')).toBe(true)
    expect(jobMatchesArea(job, 'sales')).toBe(true)
    // The tag is the recruiter's explicit statement; the title must not
    // second-guess it into a second, unasked-for match.
    expect(jobMatchesArea(job, 'Logistics and transport')).toBe(false)
  })

  it('falls back to the title and department when untagged', () => {
    const job = { areaOfInterest: null, title: 'Lagermedarbeider logistikk', department: null }
    expect(jobMatchesArea(job, 'Logistikk og transport')).toBe(true)
    expect(jobMatchesArea(job, 'Helse og omsorg')).toBe(false)

    const byDepartment = { areaOfInterest: null, title: 'Nattevakt', department: 'Logistikk' }
    expect(jobMatchesArea(byDepartment, 'Logistikk og transport')).toBe(true)
  })

  it('does not match across languages, so a mixed-language org must tag its roles', () => {
    // The fallback is a substring match: "logistics" is not in "logistikk".
    // Matching nothing costs one dropdown; matching loosely would mail every
    // open applicant about every role. See jobMatchesArea.
    const job = { areaOfInterest: null, title: 'Lagermedarbeider logistikk', department: null }
    expect(jobMatchesArea(job, 'Logistics and transport')).toBe(false)
    expect(jobMatchesArea({ ...job, areaOfInterest: 'Logistics and transport' }, 'Logistics and transport')).toBe(true)
  })

  it('ignores short words in the fallback so nothing matches everything', () => {
    const job = { areaOfInterest: null, title: 'Night shift packer', department: null }
    // "and" is under the length floor, so "Sales and marketing" must not match
    // on it.
    expect(jobMatchesArea(job, 'Sales and marketing')).toBe(false)
  })

  it('returns only the candidate areas the role actually matches', () => {
    const job = { areaOfInterest: 'Customer service', title: 'Support agent', department: null }
    expect(matchingAreas(job, ['Customer service', 'Sales'])).toEqual(['Customer service'])
    expect(matchingAreas(job, ['Sales'])).toEqual([])
  })

  it('never matches an empty area', () => {
    expect(jobMatchesArea({ title: 'Anything', areaOfInterest: null }, '   ')).toBe(false)
  })
})

describe('acknowledgement template', () => {
  it('substitutes known placeholders and leaves unknown ones visible', () => {
    const out = renderAckTemplate('Hi {{candidateFirstName}}, {{unknown}} at {{organizationName}}', {
      candidateFirstName: 'Kari',
      organizationName: 'Acme',
    })
    // A typo'd placeholder surviving into the sent mail is deliberate: visible
    // nonsense gets noticed and fixed, a silently blank line does not.
    expect(out).toBe('Hi Kari, {{unknown}} at Acme')
  })

  it('fills every placeholder the default body uses', () => {
    const rendered = renderAckTemplate(OPEN_APPLICATION_ACK_DEFAULT.body, {
      candidateFirstName: 'Kari',
      candidateName: 'Kari Nordmann',
      organizationName: 'Acme',
      areas: 'Sales',
      responseDays: '14',
      retentionMonths: '12',
    })
    expect(rendered).not.toContain('{{')
  })
})

describe('talent bank scoring with areas and recency', () => {
  const material = {
    text: 'warehouse forklift',
    previousJobTitles: [],
    bestStageCategory: null,
    bestScore: null,
    lastAppliedAt: NOW,
  }

  it('weights a chosen area above the keyword overlap', () => {
    const withArea = scoreTalentBankMatch(
      { titleTerms: [], bodyTerms: [], areas: ['Logistics'] },
      { ...material, areas: ['Logistics'] },
      NOW,
    )
    const withKeyword = scoreTalentBankMatch(
      { titleTerms: ['warehouse'], bodyTerms: [], areas: [] },
      { ...material, areas: [] },
      NOW,
    )
    expect(withArea.score).toBeGreaterThan(withKeyword.score)
    expect(withArea.matchedAreas).toEqual(['Logistics'])
    expect(withKeyword.matchedAreas).toEqual([])
  })

  it('matches areas case-insensitively', () => {
    const match = scoreTalentBankMatch(
      { titleTerms: [], bodyTerms: [], areas: ['logistics'] },
      { ...material, areas: ['Logistics'] },
      NOW,
    )
    expect(match.matchedAreas).toEqual(['Logistics'])
  })

  it('ranks a recent applicant above an identical stale one', () => {
    const twoYearsAgo = new Date(NOW.getTime() - 730 * 86_400_000)
    const fresh = scoreTalentBankMatch(
      { titleTerms: ['warehouse'], bodyTerms: [] },
      { ...material, lastAppliedAt: NOW },
      NOW,
    )
    const stale = scoreTalentBankMatch(
      { titleTerms: ['warehouse'], bodyTerms: [] },
      { ...material, lastAppliedAt: twoYearsAgo },
      NOW,
    )
    expect(fresh.score).toBeGreaterThan(stale.score)
    // Halved, not erased: someone who renewed their consent is still a real
    // candidate.
    expect(stale.score).toBeGreaterThan(0)
  })

  it('decays recency linearly and floors at a half', () => {
    expect(recencyWeight(NOW, NOW)).toBe(1)
    const halfway = new Date(NOW.getTime() - (TALENT_BANK_RECENCY_WINDOW_DAYS / 2) * 86_400_000)
    expect(recencyWeight(halfway, NOW)).toBeCloseTo(0.75, 2)
    const ancient = new Date(NOW.getTime() - 5 * TALENT_BANK_RECENCY_WINDOW_DAYS * 86_400_000)
    expect(recencyWeight(ancient, NOW)).toBe(0.5)
    expect(recencyWeight(null, NOW)).toBe(0.75)
    expect(recencyWeight('not a date', NOW)).toBe(0.75)
  })
})

describe('career page section', () => {
  it('is career-scoped, single, and removable', () => {
    const meta = CAREER_SECTION_META.open_application
    expect(meta.scope).toBe('career')
    expect(meta.single).toBe(true)
    // Not `fixed`: an org without an open application should be able to take
    // the block off its page.
    expect(meta.fixed).toBeUndefined()
    expect(sectionTypesForScope('career')).toContain('open_application')
    expect(sectionTypesForScope('job')).not.toContain('open_application')
  })

  it('has no editable destination', () => {
    const section = createSection('open_application', 'Acme')
    expect(section.data).toHaveProperty('buttonLabel')
    // The button always goes to the org's own open application; an editable
    // href would let the one consent-collecting link be pointed at a mailto:.
    expect(section.data).not.toHaveProperty('buttonHref')
  })

  it('validates on a career page, at most once', () => {
    const page = (extra: CareerSection[]) => ({
      theme: { preset: 'corporate', accentColor: null, appearance: 'light', font: 'sans', radius: 'soft' },
      sections: [createSection('hero', 'Acme'), createSection('jobs', 'Acme'), ...extra],
    })

    expect(careerSiteContentSchema.safeParse(page([createSection('open_application', 'Acme')])).success).toBe(true)

    const twice = careerSiteContentSchema.safeParse(page([
      { ...createSection('open_application', 'Acme'), id: 'a' },
      { ...createSection('open_application', 'Acme'), id: 'b' },
    ]))
    expect(twice.success).toBe(false)

    // Optional, unlike the roles list.
    expect(careerSiteContentSchema.safeParse(page([])).success).toBe(true)
  })

  it('is rejected on a job page', () => {
    const result = careerSiteContentSchema.safeParse({
      theme: { preset: 'corporate', accentColor: null, appearance: 'light', font: 'sans', radius: 'soft' },
      sections: [createSection('hero', 'Acme'), createSection('jobs', 'Acme'), createSection('form', 'Acme')],
    })
    expect(result.success).toBe(false)
  })
})

describe('settings schemas', () => {
  it('requires at least one area', () => {
    expect(updateOpenApplicationSchema.safeParse({ areas: [] }).success).toBe(false)
    expect(updateOpenApplicationSchema.safeParse({ areas: ['Sales'] }).success).toBe(true)
  })

  it('accepts a partial save', () => {
    expect(updateOpenApplicationSchema.safeParse({ ackEnabled: false }).success).toBe(true)
    expect(updateOpenApplicationSchema.safeParse({}).success).toBe(true)
  })

  it('bounds the reply promise and coerces it from a form field', () => {
    expect(updateOpenApplicationSchema.safeParse({ responseDays: '21' }).data?.responseDays).toBe(21)
    expect(updateOpenApplicationSchema.safeParse({ responseDays: 0 }).success).toBe(false)
    expect(updateOpenApplicationSchema.safeParse({
      responseDays: OPEN_APPLICATION_LIMITS.responseDaysMax + 1,
    }).success).toBe(false)
  })

  it('lets an empty acknowledgement fall back to the product default', () => {
    expect(updateOpenApplicationSchema.safeParse({ ackSubject: null }).success).toBe(true)
    expect(updateOpenApplicationSchema.safeParse({ ackBody: '' }).success).toBe(true)
  })

  it('allows provisioning with no body at all', () => {
    expect(provisionOpenApplicationSchema.safeParse({}).success).toBe(true)
  })
})

describe('provisioning copy', () => {
  const PLACEHOLDER_VALUES = Object.fromEntries(
    OPEN_APPLICATION_ACK_PLACEHOLDERS.map(name => [name, 'x']),
  )

  it('seeds a Norwegian workspace in Norwegian', () => {
    // The whole point of the table: clicking "set up" on /nb/ used to create an
    // English job description, English areas and an English auto-reply that
    // went out to real Norwegian applicants.
    const nb = openApplicationCopy('nb')
    expect(nb.jobTitle).toBe('Åpen søknad')
    expect(nb.areas).toContain('Helse og omsorg')
    expect(nb.ack.subject).not.toBe(openApplicationCopy('en').ack.subject)
    expect(nb.questions.areas.label).not.toBe(openApplicationCopy('en').questions.areas.label)
  })

  it('falls back to English for a language nobody has translated yet', () => {
    // Adding a UI locale must never break provisioning.
    expect(openApplicationCopy('vi')).toBe(openApplicationCopy('en'))
    expect(openApplicationCopy(null)).toBe(openApplicationCopy('en'))
    expect(openApplicationCopy(undefined).jobTitle).toBe('Open application')
  })

  it('gives every translation a usable starter list and a complete acknowledgement', () => {
    for (const [language, copy] of Object.entries(OPEN_APPLICATION_COPY)) {
      expect(normalizeAreas(copy!.areas), language).toHaveLength(copy!.areas.length)
      expect(copy!.areas.length, language).toBeGreaterThan(0)
      // A placeholder that only exists in one language sends a mail with
      // `{{retentionMonths}}` in it to somebody.
      expect(renderAckTemplate(copy!.ack.body, PLACEHOLDER_VALUES), language).not.toContain('{{')
      expect(renderAckTemplate(copy!.ack.subject, PLACEHOLDER_VALUES), language).not.toContain('{{')
      expect(copy!.routeRuleName('Salg'), language).toContain('Salg')
    }
  })

  it('keeps the English constants pointing at the English entry', () => {
    expect(DEFAULT_OPEN_APPLICATION_AREAS).toBe(openApplicationCopy('en').areas)
    expect(OPEN_APPLICATION_ACK_DEFAULT).toBe(openApplicationCopy('en').ack)
  })
})

describe('acknowledgement fields that mean "use the default"', () => {
  const nbSubject = openApplicationCopy('nb').ack.subject

  it('stores NULL for an empty field', () => {
    expect(ackFieldOrDefault('', nbSubject)).toBeNull()
    expect(ackFieldOrDefault('   ', nbSubject)).toBeNull()
    expect(ackFieldOrDefault(null, nbSubject)).toBeNull()
    expect(ackFieldOrDefault(undefined, nbSubject)).toBeNull()
  })

  it('stores NULL for text the recruiter never changed', () => {
    // Round-tripping the default as a literal would freeze it: the org would
    // keep the old wording after a product change, and keep the English one
    // after switching content language.
    expect(ackFieldOrDefault(nbSubject, nbSubject)).toBeNull()
    expect(ackFieldOrDefault(`  ${nbSubject}  `, nbSubject)).toBeNull()
  })

  it('stores what the recruiter actually wrote', () => {
    expect(ackFieldOrDefault('Takk!', nbSubject)).toBe('Takk!')
    // The English default is not the Norwegian one, so it is a real edit here.
    expect(ackFieldOrDefault(OPEN_APPLICATION_ACK_DEFAULT.subject, nbSubject))
      .toBe(OPEN_APPLICATION_ACK_DEFAULT.subject)
  })
})

describe('settings save errors', () => {
  it('names the field and the bound instead of "Validation Error"', () => {
    // An emptied number box is the common case: `v-model.number` hands back the
    // raw string, and the recruiter used to get a bare validation error for a
    // field they had merely cleared.
    expect(() => parseOpenApplicationUpdate({ responseDays: '' }))
      .toThrowError(/Reply within/)
    expect(() => parseOpenApplicationUpdate({ responseDays: 999 }))
      .toThrowError(new RegExp(String(OPEN_APPLICATION_LIMITS.responseDaysMax)))
    expect(() => parseOpenApplicationUpdate({ ackSubject: 'x'.repeat(OPEN_APPLICATION_LIMITS.ackSubject + 1) }))
      .toThrowError(/Subject/)
  })

  it('leaves the areas message to speak for itself', () => {
    expect(() => parseOpenApplicationUpdate({ areas: [] })).toThrowError(/at least one area/)
  })

  it('returns the parsed body when it is valid', () => {
    expect(parseOpenApplicationUpdate({ responseDays: '21', alertsEnabled: false }))
      .toEqual({ responseDays: 21, alertsEnabled: false })
  })
})

describe('settings page copy', () => {
  const locale = (code: string) => JSON.parse(
    readFileSync(join(__dirname, `../../i18n/locales/${code}.json`), 'utf8'),
  ).dashboard.openApplication.settings as Record<string, string>

  const en = locale('en')
  const nb = locale('nb')

  it('says the same things in English and Norwegian', () => {
    // This page is the Norwegian ICP's first contact with the feature; an
    // English string left behind here is the bug the whole translation pass
    // exists to prevent.
    expect(Object.keys(nb).sort()).toEqual(Object.keys(en).sort())
    for (const key of Object.keys(en)) {
      expect(nb[key], key).toBeTruthy()
    }
  })

  it('pluralises the two counts it interpolates', () => {
    // "1 personer venter" is what a bare `{n}` string produces.
    for (const messages of [en, nb]) {
      for (const key of ['waitingTitle', 'untriaged']) {
        expect(messages[key]!.split('|'), key).toHaveLength(2)
      }
    }
  })

  it('no longer promises that a paused link shows a closed application', () => {
    // The public job endpoint filters on `status = 'open'`, so a paused open
    // application 404s. The old copy told the recruiter otherwise.
    expect(en.shareLinkPaused).not.toMatch(/closed/i)
    expect(nb.shareLinkPaused).not.toMatch(/stengt/i)
  })
})

describe('edit guard', () => {
  const open = { kind: 'open_application' }
  const role = { kind: 'role' }

  it('leaves an ordinary role alone', () => {
    expect(() => assertOpenApplicationEditable(role, { status: 'closed', distributeToBoards: true })).not.toThrow()
  })

  it('allows the edits a recruiter legitimately makes', () => {
    expect(() => assertOpenApplicationEditable(open, { status: 'closed' })).not.toThrow()
    expect(() => assertOpenApplicationEditable(open, { status: 'open' })).not.toThrow()
    expect(() => assertOpenApplicationEditable(open, {})).not.toThrow()
  })

  it('refuses to syndicate it or give it a closing date', () => {
    expect(() => assertOpenApplicationEditable(open, { distributeToBoards: true })).toThrow()
    expect(() => assertOpenApplicationEditable(open, { validThrough: new Date() })).toThrow()
  })

  it('refuses archiving, which would strand the career-page button', () => {
    expect(() => assertOpenApplicationEditable(open, { status: 'archived' })).toThrow()
    expect(() => assertOpenApplicationEditable(open, { status: 'draft' })).toThrow()
  })

  it('refuses conversion in either direction', () => {
    expect(() => assertOpenApplicationEditable(open, { kind: 'role' })).toThrow()
    expect(() => assertOpenApplicationEditable(role, { kind: 'open_application' })).toThrow()
  })
})
