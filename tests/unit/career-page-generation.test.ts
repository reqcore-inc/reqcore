import { describe, expect, it } from 'vitest'
import {
  buildCareerPage,
  generatedCareerPageSchema,
  type GeneratedCareerPage,
} from '../../server/utils/ai/careerPageContent'
import { careerSiteContentSchema } from '../../server/utils/schemas/careerPage'
import { CAREER_LIMITS } from '../../shared/career-site'

/** A page the model wrote from an ad that said nothing beyond the role itself. */
function thinPage(): GeneratedCareerPage {
  return {
    hero: { headline: 'Bli med på laget i Nordvik', subheadline: 'Vi bygger vedlikeholdsfri infrastruktur i Nord-Norge.', ctaLabel: 'Se ledige stillinger' },
    about: { title: '', body: '' },
    values: { title: '', intro: '', items: [] },
    perks: { title: '', intro: '', items: [] },
    stats: { items: [] },
    jobs: { title: 'Ledige stillinger', intro: 'Alle rollene vi ansetter til akkurat nå.' },
    cta: { title: '', text: '', buttonLabel: '' },
  }
}

/** A page from an ad with a real "om oss", stated benefits and stated figures. */
function fullPage(): GeneratedCareerPage {
  return {
    ...thinPage(),
    about: { title: 'Om Nordvik', body: 'Vi har bygget veier i nord siden 1998.\n\nI dag er vi 120 kolleger fordelt på fire kontorer.' },
    values: {
      title: 'Slik jobber vi',
      intro: 'Prinsippene ansatte kjenner igjen fra hverdagen.',
      items: [{ icon: 'shield', title: 'Sikkerhet først', text: 'Ingen frist er verdt en snarvei.' }],
    },
    perks: {
      title: 'Goder',
      intro: '',
      items: [{ icon: 'piggy-bank', title: 'Pensjon', text: 'Innskuddspensjon over lovens minstekrav.' }],
    },
    stats: { items: [{ value: '120', label: 'Kolleger' }, { value: '1998', label: 'Grunnlagt' }] },
    cta: { title: 'Finner du ikke rollen din?', text: 'Send oss en åpen søknad.', buttonLabel: 'Ta kontakt' },
  }
}

describe('career page generated from a job ad', () => {
  it('keeps only the hero and the roles list when the ad supports nothing else', () => {
    const content = buildCareerPage(thinPage(), { orgName: 'Nordvik' })
    expect(content.sections.map((s) => s.type)).toEqual(['hero', 'jobs'])
    const hero = content.sections[0]
    expect(hero?.type === 'hero' && hero.data.headline).toBe('Bli med på laget i Nordvik')
    expect(hero?.type === 'hero' && hero.data.ctaLabel).toBe('Se ledige stillinger')
  })

  it('orders a full page hero → story → numbers → values → benefits → roles → cta', () => {
    const content = buildCareerPage(fullPage(), { orgName: 'Nordvik' })
    expect(content.sections.map((s) => s.type)).toEqual([
      'hero', 'about', 'stats', 'values', 'perks', 'jobs', 'cta',
    ])
    const about = content.sections.find((s) => s.type === 'about')
    expect(about?.type === 'about' && about.data.body).toContain('siden 1998')
    const stats = content.sections.find((s) => s.type === 'stats')
    expect(stats?.type === 'stats' && stats.data.items.map((i) => i.value)).toEqual(['120', '1998'])
    // The model has no URL to offer, so the closing button points at the roles.
    const cta = content.sections.find((s) => s.type === 'cta')
    expect(cta?.type === 'cta' && cta.data.buttonHref).toBe('#jobs')
  })

  it('produces content the draft and publish endpoints accept', () => {
    for (const page of [thinPage(), fullPage()]) {
      const parsed = careerSiteContentSchema.safeParse(buildCareerPage(page, { orgName: 'Nordvik' }))
      expect(parsed.success).toBe(true)
    }
  })

  it('gives every section and item its own id', () => {
    const content = buildCareerPage(fullPage(), { orgName: 'Nordvik' })
    const ids = content.sections.flatMap((s) => [
      s.id,
      ...('items' in s.data ? s.data.items.map((i: { id: string }) => i.id) : []),
    ])
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('trims copy that overruns a column instead of failing validation', () => {
    const page = fullPage()
    page.about.body = 'ord '.repeat(3000)
    page.hero.headline = 'x'.repeat(300)
    const content = buildCareerPage(page, { orgName: 'Nordvik' })

    const about = content.sections.find((s) => s.type === 'about')
    expect(about?.type === 'about' && about.data.body.length).toBeLessThanOrEqual(CAREER_LIMITS.body)
    const hero = content.sections[0]
    expect(hero?.type === 'hero' && hero.data.headline.length).toBeLessThanOrEqual(140)
    expect(careerSiteContentSchema.safeParse(content).success).toBe(true)
  })

  it('falls back to the org-name defaults when the model returns blanks', () => {
    const blank: GeneratedCareerPage = {
      hero: { headline: '', subheadline: '', ctaLabel: '' },
      about: { title: '', body: '' },
      values: { title: '', intro: '', items: [] },
      perks: { title: '', intro: '', items: [] },
      stats: { items: [] },
      jobs: { title: '', intro: '' },
      cta: { title: '', text: '', buttonLabel: '' },
    }
    const content = buildCareerPage(blank, { orgName: 'Nordvik' })
    const hero = content.sections[0]
    expect(hero?.type === 'hero' && hero.data.headline).toContain('Nordvik')
    expect(hero?.type === 'hero' && hero.data.ctaLabel).toBeTruthy()
    expect(careerSiteContentSchema.safeParse(content).success).toBe(true)
  })

  it('rejects an icon outside the curated set', () => {
    const page = fullPage() as unknown as { values: { items: { icon: string }[] } }
    page.values.items[0]!.icon = 'skull'
    expect(generatedCareerPageSchema.safeParse(page).success).toBe(false)
  })
})
