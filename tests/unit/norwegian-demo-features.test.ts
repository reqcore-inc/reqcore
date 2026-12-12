import { describe, expect, it } from 'vitest'
import {
  NORWEGIAN_DEMO_BOOKING_REQUESTS,
  NORWEGIAN_DEMO_CAREER_PAGE,
  NORWEGIAN_DEMO_JOB_PIPELINES,
  NORWEGIAN_DEMO_ORG_SETTINGS,
  NORWEGIAN_DEMO_PIPELINE_STAGES,
  NORWEGIAN_DEMO_REFERRALS,
  NORWEGIAN_DEMO_REFERRERS,
  NORWEGIAN_DEMO_TALENT_BANK,
} from '../../server/scripts/seed-data/norwegian-demo-features'
import { NORWEGIAN_DEMO_JOBS } from '../../server/scripts/seed-data/norwegian-demo'
import { NORWEGIAN_DEMO_APPLICANTS } from '../../server/scripts/seed-data/norwegian-demo-applicants'
import { CAREER_LIMITS, CAREER_SECTION_META } from '../../shared/career-site'
import {
  REFERRAL_REWARD_STATUSES,
  REFERRAL_STATUSES,
  REFERRAL_ATTRIBUTION_DAYS_MAX,
  REFERRAL_ATTRIBUTION_DAYS_MIN,
} from '../../shared/referrals'
import {
  SYSTEM_STAGE_KEYS,
  STAGE_COLORS,
  STAGE_KEY_PATTERN,
  STAGE_NAME_MAX_LENGTH,
  isInterviewStageKey,
  sortStages,
} from '../../shared/pipeline-stages'
import {
  TALENT_BANK_MONTHS_MAX,
  TALENT_BANK_MONTHS_MIN,
  talentBankStatus,
} from '../../shared/talent-bank'
import { BOOKING_REQUEST_STATUSES } from '../../shared/interview-booking'

const candidateEmails = new Set(
  NORWEGIAN_DEMO_APPLICANTS.flat().map(applicant => applicant.candidate.email),
)

const jobSlugs = new Set(NORWEGIAN_DEMO_JOBS.map(job => job.slug))

/** Stegene en gitt stilling faktisk bruker — samme regel som seedingen. */
function effectiveStageKeys(jobSlug: string): string[] {
  const job = NORWEGIAN_DEMO_JOBS.find(candidate => candidate.slug === jobSlug)!
  const jobStages = NORWEGIAN_DEMO_JOB_PIPELINES[jobSlug] ?? []
  const stages = job.hasCustomPipeline
    ? [...NORWEGIAN_DEMO_PIPELINE_STAGES.filter(stage => stage.isSystem), ...jobStages]
    : NORWEGIAN_DEMO_PIPELINE_STAGES
  return sortStages(stages).map(stage => stage.key)
}

describe('norsk demo – pipelinesteg', () => {
  it('beholder systemnøklene, men gir dem norske navn', () => {
    const system = NORWEGIAN_DEMO_PIPELINE_STAGES.filter(stage => stage.isSystem)
    expect(system.map(stage => stage.key).sort()).toEqual([...SYSTEM_STAGE_KEYS].sort())
    expect(system.map(stage => stage.name)).toEqual(['Nye søknader', 'Ansatt', 'Ikke aktuell'])
  })

  it('har gyldige nøkler, navn, farger og unike rekkefølger', () => {
    const all = [...NORWEGIAN_DEMO_PIPELINE_STAGES, ...Object.values(NORWEGIAN_DEMO_JOB_PIPELINES).flat()]
    const keys = all.map(stage => stage.key)
    // Nøkkelen er unik per organisasjon, også på tvers av stillingspipelines.
    expect(new Set(keys).size).toBe(keys.length)

    for (const stage of all) {
      expect(stage.key).toMatch(STAGE_KEY_PATTERN)
      expect(stage.name.length).toBeLessThanOrEqual(STAGE_NAME_MAX_LENGTH)
      expect(STAGE_COLORS).toContain(stage.color)
    }

    // Bare systemstegene får være «new», «hired» eller «rejected».
    for (const stage of Object.values(NORWEGIAN_DEMO_JOB_PIPELINES).flat()) {
      expect(stage.category).toBe('in_progress')
      expect(stage.isSystem).toBe(false)
    }
  })

  it('beholder intervjuautomatikken i stillingens egen pipeline', () => {
    for (const [slug, stages] of Object.entries(NORWEGIAN_DEMO_JOB_PIPELINES)) {
      expect(jobSlugs.has(slug)).toBe(true)
      expect(NORWEGIAN_DEMO_JOBS.find(job => job.slug === slug)!.hasCustomPipeline).toBe(true)
      // Uten et «interview»-steg slår ikke automatikken inn ved intervjubooking.
      expect(stages.some(stage => isInterviewStageKey(stage.key))).toBe(true)
    }

    // Motsatt vei: ingen stilling kan påstå egen pipeline uten å ha steg.
    for (const job of NORWEGIAN_DEMO_JOBS) {
      if (job.hasCustomPipeline) expect(NORWEGIAN_DEMO_JOB_PIPELINES[job.slug]).toBeDefined()
    }
  })

  it('plasserer hver søker i et steg som finnes i stillingens pipeline', () => {
    const used = new Set<string>()
    for (const [jobIndex, applicants] of NORWEGIAN_DEMO_APPLICANTS.entries()) {
      const allowed = effectiveStageKeys(NORWEGIAN_DEMO_JOBS[jobIndex]!.slug)
      for (const applicant of applicants) {
        expect(allowed).toContain(applicant.application.status)
        used.add(applicant.application.status)
      }
    }

    // De egendefinerte norske stegene skal faktisk ha kandidater i seg.
    expect(used).toContain('telefonscreening')
    expect(used).toContain('arbeidsprove')
    expect(used).toContain('referansesjekk')
  })
})

describe('norsk demo – karriereside', () => {
  it('er publisert og holder seg innenfor byggerens grenser', () => {
    const { sections, theme } = NORWEGIAN_DEMO_CAREER_PAGE
    expect(NORWEGIAN_DEMO_CAREER_PAGE.enabled).toBe(true)
    expect(sections.length).toBeLessThanOrEqual(CAREER_LIMITS.maxSections)
    expect(theme.accentColor).toMatch(/^#[0-9a-f]{6}$/)

    // Hero må ligge først, og de to faste seksjonene skal finnes én gang hver.
    expect(sections[0]!.type).toBe('hero')
    for (const type of ['hero', 'jobs'] as const) {
      expect(sections.filter(section => section.type === type)).toHaveLength(1)
    }

    for (const section of sections) {
      // Ingen stillingssideseksjon har noe å gjøre på karrieresiden.
      expect(CAREER_SECTION_META[section.type].scope ?? 'both').not.toBe('job')
      expect(section.visible).toBe(true)
      expect(section.id.startsWith('nb-')).toBe(true)
    }

    const ids = sections.map(section => section.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('holder overskriften i hero og den flate kolonnen i takt', () => {
    const hero = NORWEGIAN_DEMO_CAREER_PAGE.sections[0]!
    expect(hero.type === 'hero' && hero.data.headline).toBe(NORWEGIAN_DEMO_CAREER_PAGE.headline)
    expect(NORWEGIAN_DEMO_CAREER_PAGE.description).toBe(
      hero.type === 'hero' ? hero.data.subheadline : '',
    )
  })
})

describe('norsk demo – talentbank', () => {
  it('peker bare på kandidater som finnes, og på lovlige lagringsfrister', () => {
    for (const entry of NORWEGIAN_DEMO_TALENT_BANK) {
      expect(candidateEmails.has(entry.candidateEmail)).toBe(true)
      expect(entry.months).toBeGreaterThanOrEqual(TALENT_BANK_MONTHS_MIN)
      expect(entry.months).toBeLessThanOrEqual(TALENT_BANK_MONTHS_MAX)
    }
  })

  it('dekker alle tilstandene i talentBankStatus, pluss et trukket samtykke', () => {
    const now = new Date()
    const statuses = new Set(
      NORWEGIAN_DEMO_TALENT_BANK
        .filter(entry => entry.withdrawnDaysAgo === undefined)
        .map((entry) => {
          const expiresAt = new Date(now)
          expiresAt.setDate(expiresAt.getDate() + entry.expiresInDays)
          return talentBankStatus(expiresAt, now)
        }),
    )
    expect(statuses).toContain('active')
    expect(statuses).toContain('expiring')
    expect(statuses).toContain('expired')

    expect(NORWEGIAN_DEMO_TALENT_BANK.some(entry => entry.withdrawnDaysAgo !== undefined)).toBe(true)
    // En fornyelse er den eneste kilden som ikke kommer fra en søknad.
    expect(NORWEGIAN_DEMO_TALENT_BANK.some(entry => entry.source === 'renewal')).toBe(true)
  })

  it('lar en fornyelse følge et samtykke som allerede var gitt', () => {
    const renewals = NORWEGIAN_DEMO_TALENT_BANK.filter(entry => entry.source === 'renewal')
    for (const renewal of renewals) {
      const earlier = NORWEGIAN_DEMO_TALENT_BANK.filter(
        entry => entry.candidateEmail === renewal.candidateEmail && entry.source === 'application',
      )
      expect(earlier.length).toBeGreaterThan(0)
      expect(earlier.every(entry => entry.grantedDaysAgo > renewal.grantedDaysAgo)).toBe(true)
    }
  })
})

describe('norsk demo – intervjubooking', () => {
  it('dekker alle statusene og peker på ekte søknader', () => {
    expect(new Set(NORWEGIAN_DEMO_BOOKING_REQUESTS.map(request => request.status)))
      .toEqual(new Set(BOOKING_REQUEST_STATUSES))

    for (const request of NORWEGIAN_DEMO_BOOKING_REQUESTS) {
      expect(candidateEmails.has(request.candidateEmail)).toBe(true)
      expect(request.slotDaysFromNow.length * request.slotHours.length).toBeGreaterThan(0)
      expect(request.duration).toBeGreaterThan(0)
    }
  })

  it('gir en booket forespørsel et valgt tidspunkt, og en avslått en begrunnelse', () => {
    const booked = NORWEGIAN_DEMO_BOOKING_REQUESTS.filter(request => request.status === 'booked')
    expect(booked.length).toBeGreaterThan(0)
    for (const request of booked) {
      const slotCount = request.slotDaysFromNow.length * request.slotHours.length
      expect(request.bookedSlotIndex).toBeDefined()
      expect(request.bookedSlotIndex!).toBeLessThan(slotCount)
      expect(request.bookedDaysAgo).toBeDefined()
      // Kandidaten må ha et intervju å knytte den bookede tiden til.
      const applicant = NORWEGIAN_DEMO_APPLICANTS.flat()
        .find(entry => entry.candidate.email === request.candidateEmail)
      expect(applicant?.interview).toBeDefined()
    }

    for (const request of NORWEGIAN_DEMO_BOOKING_REQUESTS.filter(r => r.status === 'declined')) {
      expect(request.declinedDaysAgo).toBeDefined()
      expect(request.candidateNote?.length ?? 0).toBeGreaterThan(0)
    }

    // En utløpt forespørsel må faktisk ligge bak oss, ellers ser den åpen ut.
    for (const request of NORWEGIAN_DEMO_BOOKING_REQUESTS.filter(r => r.status === 'expired')) {
      expect(request.expiresInDays).toBeLessThan(0)
      expect(Math.max(...request.slotDaysFromNow)).toBeLessThan(0)
    }
  })
})

describe('norsk demo – ansattreferanser', () => {
  it('slår på programmet med innstillinger innenfor lovlige grenser', () => {
    expect(NORWEGIAN_DEMO_ORG_SETTINGS.referralProgramEnabled).toBe(true)
    expect(NORWEGIAN_DEMO_ORG_SETTINGS.referralAttributionDays)
      .toBeGreaterThanOrEqual(REFERRAL_ATTRIBUTION_DAYS_MIN)
    expect(NORWEGIAN_DEMO_ORG_SETTINGS.referralAttributionDays)
      .toBeLessThanOrEqual(REFERRAL_ATTRIBUTION_DAYS_MAX)
    expect(NORWEGIAN_DEMO_ORG_SETTINGS.referralRewardCurrency).toBe('NOK')
    expect(NORWEGIAN_DEMO_ORG_SETTINGS.talentBankEnabled).toBe(true)
  })

  it('har unike kolleger, og knytter bare ATS-brukere til en medlemskonto', () => {
    const emails = NORWEGIAN_DEMO_REFERRERS.map(referrer => referrer.email)
    expect(new Set(emails).size).toBe(emails.length)
    // Minst én inaktiv kollega, så «sluttet, men beholder historikken» vises.
    expect(NORWEGIAN_DEMO_REFERRERS.some(referrer => !referrer.isActive)).toBe(true)
    expect(NORWEGIAN_DEMO_REFERRERS.some(referrer => referrer.memberEmail)).toBe(true)
    expect(NORWEGIAN_DEMO_REFERRERS.some(referrer => !referrer.memberEmail)).toBe(true)
  })

  it('dekker hele fløyten og peker bare på kjente kolleger og stillinger', () => {
    const referrerEmails = new Set(NORWEGIAN_DEMO_REFERRERS.map(referrer => referrer.email))
    for (const referral of NORWEGIAN_DEMO_REFERRALS) {
      expect(referrerEmails.has(referral.referrerEmail)).toBe(true)
      if (referral.jobSlug) expect(jobSlugs.has(referral.jobSlug)).toBe(true)
      expect(REFERRAL_STATUSES).toContain(referral.status)
      expect(REFERRAL_REWARD_STATUSES).toContain(referral.rewardStatus)
      expect(referral.candidateEmail).toBe(referral.candidateEmail.toLowerCase())
    }

    const statuses = new Set(NORWEGIAN_DEMO_REFERRALS.map(referral => referral.status))
    expect(statuses).toEqual(new Set(REFERRAL_STATUSES))
    // En generell anbefaling uten en konkret rolle skal også finnes.
    expect(NORWEGIAN_DEMO_REFERRALS.some(referral => referral.jobSlug === null)).toBe(true)
  })

  it('gir bare ansatte anbefalinger en bonus, og bare med et beløp', () => {
    for (const referral of NORWEGIAN_DEMO_REFERRALS) {
      if (referral.rewardStatus === 'pending' || referral.rewardStatus === 'paid') {
        expect(referral.status).toBe('hired')
        expect(referral.hiredDaysAgo).toBeDefined()
        expect(referral.rewardAmount).toBeGreaterThan(0)
      }
      if (referral.rewardStatus === 'paid') expect(referral.rewardPaidDaysAgo).toBeDefined()
      if (referral.rewardStatus === 'none') expect(referral.rewardAmount).toBeUndefined()
      // En invitasjon er ikke sendt inn ennå og kan ikke ha søknadstidspunkt.
      // `duplicate` heller ikke: den anbefalte sto allerede i databasen, så
      // anbefalingen konverterte aldri. `expired` gikk ut på tid uten søknad.
      if (referral.status === 'invited' || referral.status === 'duplicate') {
        expect(referral.appliedDaysAgo).toBeUndefined()
      }
      else if (referral.status !== 'expired') expect(referral.appliedDaysAgo).toBeDefined()
    }
  })

  it('holder anbefalte kandidater innenfor tekstene i eget arbeidsområde', () => {
    for (const referral of NORWEGIAN_DEMO_REFERRALS) {
      // Modellen oppretter aldri en kandidat fra en anbefaling: koblingen
      // oppstår først når den anbefalte søker selv. Alt med appliedAt må
      // derfor peke på en ekte søkerfixture.
      if (referral.appliedDaysAgo !== undefined) {
        expect(candidateEmails.has(referral.candidateEmail)).toBe(true)
        continue
      }
      // `duplicate` er det ene tilfellet der kandidaten finnes fra før uten at
      // anbefalingen konverterte — det er nettopp derfor den er en dublett.
      expect(candidateEmails.has(referral.candidateEmail))
        .toBe(referral.status === 'duplicate')
    }
  })
})

describe('norsk demo – ingen engelsk lekkasje', () => {
  it('bruker example.com for alle oppdiktede adresser', () => {
    for (const referrer of NORWEGIAN_DEMO_REFERRERS) {
      expect(referrer.email).toMatch(/@(example\.com|reqcore\.com)$/)
    }
    for (const referral of NORWEGIAN_DEMO_REFERRALS) {
      expect(referral.candidateEmail).toMatch(/@example\.com$/)
    }
  })
})
