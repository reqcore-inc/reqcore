import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  NORWEGIAN_DEMO_JOBS,
  NORWEGIAN_DEMO_MEMBERS,
  NORWEGIAN_DEMO_ORGANIZATION,
} from '../../server/scripts/seed-data/norwegian-demo'
import { NORWEGIAN_DEMO_APPLICANTS } from '../../server/scripts/seed-data/norwegian-demo-applicants'

describe('norsk demokonto', () => {
  it('har tydelig demoidentitet og de avtalte teamadressene', () => {
    expect(NORWEGIAN_DEMO_ORGANIZATION.name.toLowerCase()).toContain('demo')
    expect(NORWEGIAN_DEMO_MEMBERS.map(member => member.email)).toEqual([
      'demokonto@reqcore.com',
      'demo.hr@reqcore.com',
      'demo.rekrutterer@reqcore.com',
      'demo.ansettendeleder@reqcore.com',
    ])
    expect(NORWEGIAN_DEMO_MEMBERS.filter(member => member.credentialAccount).map(member => member.email))
      .toEqual(['demokonto@reqcore.com'])
  })

  it('begrenser sletting til eksplisitte fixture-ID-er', () => {
    const seedSource = readFileSync(
      new URL('../../server/scripts/seed-norwegian-demo.ts', import.meta.url),
      'utf8',
    )

    expect(seedSource).not.toContain(
      'delete(schema.candidate).where(eq(schema.candidate.organizationId, organizationId))',
    )
    expect(seedSource).not.toContain(
      'delete(schema.activityLog).where(eq(schema.activityLog.organizationId, organizationId))',
    )
    expect(seedSource).not.toContain(
      'delete(schema.comment).where(eq(schema.comment.organizationId, organizationId))',
    )
  })

  it('har fem åpne stillinger og fagansvarlig kvalitet som utkast', () => {
    expect(NORWEGIAN_DEMO_JOBS.map(job => [job.title, job.status, job.visibility])).toEqual([
      ['Kundeservicemedarbeider', 'open', 'public'],
      ['Sommervikar kundesenter', 'open', 'public'],
      // Konfidensiell lederrekruttering: søkbar, men ikke synlig noe sted.
      ['Teamleder kundeservice', 'open', 'unlisted'],
      ['Fagansvarlig kvalitet', 'draft', 'public'],
      // Intern utlysning, kun for ansatte.
      ['Fagkoordinator kundeservice', 'open', 'internal'],
      ['Lærling kundeservice', 'open', 'public'],
    ])
  })

  it('viser de nye ansettelsesformene og én premium-stillingsside', () => {
    const typesBySlug = new Map(NORWEGIAN_DEMO_JOBS.map(job => [job.slug, job.type]))
    expect(typesBySlug.get('sommervikar-kundesenter-demoorganisasjonen')).toBe('seasonal')
    expect(typesBySlug.get('laerling-kundeservice-demoorganisasjonen')).toBe('apprenticeship')

    const premium = NORWEGIAN_DEMO_JOBS.filter(job => job.pageDesign === 'premium')
    expect(premium.map(job => job.title)).toEqual(['Sommervikar kundesenter'])
    // Premium-siden må starte med beskrivelsen og slutte med søknadsskjemaet.
    const sections = premium[0]!.pageSections ?? []
    expect(sections.at(0)?.type).toBe('description')
    expect(sections.at(-1)?.type).toBe('form')
    // Ingen seksjon får peke på et bilde: demoen laster ikke opp filer.
    expect(JSON.stringify(sections)).not.toContain('imageAssetId":"')

    for (const job of NORWEGIAN_DEMO_JOBS) {
      if (job.pageDesign === 'classic') expect(job.pageSections).toBeNull()
    }
  })

  it('har komplette norske stillinger med spørsmål og vurderingskriterier', () => {
    for (const job of NORWEGIAN_DEMO_JOBS) {
      expect(job.department).toBe('Kundeservice')
      expect(job.locationCountry).toBe('NO')
      expect(job.salaryCurrency).toBe('NOK')
      expect(job.description.length).toBeGreaterThan(1_500)
      expect(job.questions.length).toBeGreaterThanOrEqual(4)
      expect(job.criteria).toHaveLength(5)
      expect(new Set(job.criteria.map(criterion => criterion.key)).size).toBe(5)
      expect(job.criteria.every(criterion => criterion.description.length >= 80)).toBe(true)
    }
  })

  it('har realistiske søkere per stilling med komplett demo-flyt', () => {
    expect(NORWEGIAN_DEMO_APPLICANTS).toHaveLength(NORWEGIAN_DEMO_JOBS.length)

    const emails = NORWEGIAN_DEMO_APPLICANTS.flat().map(applicant => applicant.candidate.email)
    expect(new Set(emails).size).toBe(emails.length)

    for (const [jobIndex, applicants] of NORWEGIAN_DEMO_APPLICANTS.entries()) {
      const job = NORWEGIAN_DEMO_JOBS[jobIndex]
      expect(applicants.length).toBeGreaterThanOrEqual(3)
      expect(job).toBeDefined()

      for (const applicant of applicants) {
        expect(applicant.application.coverLetterText.length).toBeGreaterThan(180)
        expect(applicant.application.criterionScores).toHaveLength(job!.criteria.length)
        expect(applicant.application.evidence).toHaveLength(job!.criteria.length)
        expect(applicant.application.score).toBeGreaterThanOrEqual(0)
        expect(applicant.application.score).toBeLessThanOrEqual(100)
        expect(applicant.inbox.messages.length).toBeGreaterThanOrEqual(2)
        expect(applicant.inbox.messages.some(message => message.direction === 'inbound')).toBe(true)
        expect(applicant.inbox.messages.some(message => message.direction === 'outbound')).toBe(true)
        expect(Object.keys(applicant.application.responses).length).toBeGreaterThanOrEqual(4)
      }
    }
  })
})
