import { describe, expect, it } from 'vitest'
import {
  buildLegacyContent,
  buildTemplate,
  collectAssetIds,
  contrastForeground,
  createSection,
  deriveLegacyFields,
  isSafeCtaHref,
  isSafeVideoUrl,
  normalizeSections,
  careerContentSignature,
  groupRolesByDepartment,
  careerDepartmentAnchor,
  parseCareerVideoUrl,
  resolvePublishedContent,
  resolveCareerBrand,
  normalizeCareerLogoBackdropStyle,
  isCareerLogoBackdropColor,
  withOpenApplicationSection,
  CAREER_LIMITS,
  CAREER_TEMPLATE_META,
  DEFAULT_CAREER_THEME,
  type CareerSection,
} from '../../shared/career-site'
import { careerSiteContentSchema, updateCareerPageSchema } from '../../server/utils/schemas/careerPage'

const legacy = { headline: 'Join us', description: 'We build things.', accentColor: '#123456', orgName: 'Acme' }

describe('career site content model', () => {
  it('derives a hero + roles page from the pre-builder columns', () => {
    const content = buildLegacyContent(legacy)
    expect(content.sections.map((s) => s.type)).toEqual(['hero', 'jobs'])
    const hero = content.sections[0]
    expect(hero?.type === 'hero' && hero.data.headline).toBe('Join us')
    expect(hero?.type === 'hero' && hero.data.subheadline).toBe('We build things.')
    expect(content.theme.accentColor).toBe('#123456')
  })

  it('falls back to an org-name headline when nothing was customized', () => {
    const content = buildLegacyContent({ headline: null, description: null, accentColor: null, orgName: 'Acme' })
    const hero = content.sections[0]
    expect(hero?.type === 'hero' && hero.data.headline).toBe('Open roles at Acme')
  })

  it('carries the open-application block only while the org has a live open application', () => {
    expect(buildLegacyContent(legacy).sections.map((s) => s.type)).toEqual(['hero', 'jobs'])
    const withOpen = buildLegacyContent({ ...legacy, hasOpenApplication: true })
    expect(withOpen.sections.map((s) => s.type)).toEqual(['hero', 'jobs', 'open_application'])
    expect(careerSiteContentSchema.safeParse(withOpen).success).toBe(true)
  })

  it('prefers published builder content over the legacy columns', () => {
    const published = buildTemplate('minimal', 'Acme')
    const resolved = resolvePublishedContent({ theme: published.theme, sections: published.sections }, legacy)
    expect(resolved.sections).toBe(published.sections)
    expect(resolved.theme.preset).toBe('minimal')
  })

  it('fills missing theme keys when published content predates a theme field', () => {
    const published = buildTemplate('corporate', 'Acme')
    const partialTheme = { preset: 'bold' } as unknown as typeof published.theme
    const resolved = resolvePublishedContent({ theme: partialTheme, sections: published.sections }, legacy)
    expect(resolved.theme).toEqual({ ...DEFAULT_CAREER_THEME, preset: 'bold' })
  })

  it('keeps the flat columns in step with the hero on publish', () => {
    const content = buildTemplate('corporate', 'Acme', { accentColor: '#abcdef' })
    const hero = content.sections[0]
    if (hero?.type === 'hero') {
      hero.data.headline = '  Build the future  '
      hero.data.subheadline = ''
    }
    expect(deriveLegacyFields(content)).toEqual({ headline: 'Build the future', description: null, accentColor: '#abcdef' })
  })

  it('every template starts with a hero and contains exactly one roles section', () => {
    for (const id of Object.keys(CAREER_TEMPLATE_META) as (keyof typeof CAREER_TEMPLATE_META)[]) {
      const content = buildTemplate(id, 'Acme')
      expect(content.sections[0]?.type).toBe('hero')
      expect(content.sections.filter((s) => s.type === 'jobs')).toHaveLength(1)
      expect(careerSiteContentSchema.safeParse(content).success).toBe(true)
    }
  })

  it('every template puts the open-application block right under the roles list', () => {
    // It renders nothing until the org has a live open application, so a page
    // built before the feature is switched on is unchanged; after, it has the
    // button without a trip to the builder.
    for (const id of Object.keys(CAREER_TEMPLATE_META) as (keyof typeof CAREER_TEMPLATE_META)[]) {
      const types = buildTemplate(id, 'Acme').sections.map((s) => s.type)
      expect(types.filter((t) => t === 'open_application')).toHaveLength(1)
      expect(types[types.indexOf('jobs') + 1]).toBe('open_application')
    }
  })

  it('adds the open-application block under the roles list, once, and leaves a hidden one alone', () => {
    const hero = createSection('hero')
    const jobs = createSection('jobs')
    const cta = createSection('cta')
    const added = withOpenApplicationSection([hero, jobs, cta], 'Acme')
    expect(added.map((s) => s.type)).toEqual(['hero', 'jobs', 'open_application', 'cta'])
    expect(careerSiteContentSchema.safeParse({ theme: DEFAULT_CAREER_THEME, sections: added }).success).toBe(true)

    // Already there: same array back, so callers can skip the write.
    expect(withOpenApplicationSection(added, 'Acme')).toBe(added)

    // Hidden counts as present — the recruiter took it off the page on purpose.
    const hidden = { ...createSection('open_application'), visible: false }
    const withHidden = [hero, jobs, hidden] as CareerSection[]
    expect(withOpenApplicationSection(withHidden, 'Acme')).toBe(withHidden)

    // A page at the cap is left as it is rather than losing its last section.
    const full = [hero, jobs, ...Array.from({ length: CAREER_LIMITS.maxSections - 2 }, () => createSection('about'))] as CareerSection[]
    expect(withOpenApplicationSection(full, 'Acme')).toBe(full)
  })

  it('normalizes a broken section list back into a valid structure', () => {
    const about = createSection('about')
    const hero = createSection('hero')
    const jobsA = createSection('jobs')
    const jobsB = createSection('jobs')
    const normalized = normalizeSections([about, hero, jobsA, jobsB] as CareerSection[])
    expect(normalized.map((s) => s.type)).toEqual(['hero', 'about', 'jobs'])
    expect(normalized[2]?.id).toBe(jobsA.id)
  })

  it('inserts a roles section right under the hero when none exists', () => {
    const normalized = normalizeSections([createSection('hero'), createSection('cta')])
    expect(normalized.map((s) => s.type)).toEqual(['hero', 'jobs', 'cta'])
  })

  it('backfills the roles list grouping on pages saved before it existed', () => {
    const jobs = createSection('jobs')
    // What a page published before `groupBy` looks like when it is read back.
    delete (jobs.data as Partial<typeof jobs.data>).groupBy
    const normalized = normalizeSections([createSection('hero'), jobs as CareerSection])
    const restored = normalized.find((s) => s.type === 'jobs')
    expect(restored?.type === 'jobs' && restored.data.groupBy).toBe('none')
    expect(careerSiteContentSchema.safeParse({ theme: DEFAULT_CAREER_THEME, sections: normalized }).success).toBe(true)
  })

  it('collects every referenced media-library id once', () => {
    const about = createSection('about')
    about.data.imageAssetId = 'a'
    const gallery = createSection('gallery')
    gallery.data.imageAssetIds = ['b', 'a']
    const quotes = createSection('testimonials')
    quotes.data.items[0]!.imageAssetId = 'c'
    expect(collectAssetIds([createSection('hero'), about, gallery, quotes]).sort()).toEqual(['a', 'b', 'c'])
  })

  it('only allows safe CTA links', () => {
    expect(isSafeCtaHref('#jobs')).toBe(true)
    expect(isSafeCtaHref('https://example.com/join')).toBe(true)
    expect(isSafeCtaHref('mailto:jobs@example.com')).toBe(true)
    expect(isSafeCtaHref('http://example.com')).toBe(false)
    expect(isSafeCtaHref('javascript:alert(1)')).toBe(false)
    expect(isSafeCtaHref('#other')).toBe(false)
  })

  it('turns YouTube page links into cookie-less embeds', () => {
    const expected = 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0&modestbranding=1'
    for (const url of [
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      'https://youtube.com/watch?v=dQw4w9WgXcQ&t=42s',
      'https://m.youtube.com/watch?v=dQw4w9WgXcQ',
      'https://youtu.be/dQw4w9WgXcQ',
      'youtu.be/dQw4w9WgXcQ?si=abc',
      'https://www.youtube.com/embed/dQw4w9WgXcQ',
      'https://www.youtube.com/live/dQw4w9WgXcQ',
    ]) {
      expect(parseCareerVideoUrl(url), url).toEqual({ provider: 'youtube', id: 'dQw4w9WgXcQ', embedUrl: expected, aspect: '16 / 9' })
    }
  })

  it('renders YouTube Shorts portrait', () => {
    expect(parseCareerVideoUrl('https://www.youtube.com/shorts/dQw4w9WgXcQ')?.aspect).toBe('9 / 16')
  })

  it('turns Vimeo links into tracking-free embeds, keeping unlisted hashes', () => {
    expect(parseCareerVideoUrl('https://vimeo.com/123456789')).toEqual({
      provider: 'vimeo',
      id: '123456789',
      embedUrl: 'https://player.vimeo.com/video/123456789?dnt=1&title=0&byline=0&portrait=0',
      aspect: '16 / 9',
    })
    expect(parseCareerVideoUrl('https://vimeo.com/123456789/abcdef1234')?.embedUrl)
      .toBe('https://player.vimeo.com/video/123456789?dnt=1&title=0&byline=0&portrait=0&h=abcdef1234')
    expect(parseCareerVideoUrl('https://vimeo.com/channels/staffpicks/123456789')?.id).toBe('123456789')
    expect(parseCareerVideoUrl('https://player.vimeo.com/video/123456789?h=abcdef1234')?.embedUrl).toContain('&h=abcdef1234')
  })

  it('rejects every other video link', () => {
    for (const url of [
      'https://example.com/watch?v=dQw4w9WgXcQ',
      'https://www.youtube.com/watch?v=<script>',
      'https://www.youtube.com/channel/UC12345',
      'https://vimeo.com/about',
      'https://player.vimeo.com/123456789',
      'javascript:alert(1)',
      'ftp://youtu.be/dQw4w9WgXcQ',
      'https://evil.youtube.com.attacker.io/watch?v=dQw4w9WgXcQ',
      'not a url',
    ]) {
      expect(parseCareerVideoUrl(url), url).toBeNull()
    }
    expect(isSafeVideoUrl('')).toBe(true)
    expect(isSafeVideoUrl('   ')).toBe(true)
    expect(isSafeVideoUrl('https://youtu.be/dQw4w9WgXcQ')).toBe(true)
    expect(isSafeVideoUrl('https://example.com/video.mp4')).toBe(false)
  })

  it('picks a readable foreground for an accent', () => {
    expect(contrastForeground('#ffffff')).toBe('#111111')
    expect(contrastForeground('#1f4ed8')).toBe('#ffffff')
    expect(contrastForeground('#fde047')).toBe('#111111')
  })
})

describe('department groups', () => {
  const role = (title: string, department: string | null, departmentId: string | null = null) =>
    ({ title, department, departmentId })

  it('folds roles into one group per department, busiest first', () => {
    const groups = groupRolesByDepartment([
      role('Analyst', 'Finance', 'f'),
      role('Engineer', 'Engineering', 'e'),
      role('Designer', 'Engineering', 'e'),
    ])
    expect(groups.map((g) => [g.name, g.roles.length])).toEqual([['Engineering', 2], ['Finance', 1]])
  })

  it('keeps two departments that share a name apart, keyed by their row', () => {
    // The unique index is per parent, so "Sales" can exist under two parents.
    // Neither count nor name separates them, so they keep the order the roles
    // arrived in — what matters is that they do not merge into one card.
    const groups = groupRolesByDepartment([
      role('AE', 'Sales', 'emea'),
      role('SDR', 'Sales', 'amer'),
    ])
    expect(groups.map((g) => g.key)).toEqual(['emea', 'amer'])
    expect(groups.map((g) => g.anchor)).toEqual(['dept-emea', 'dept-amer'])
  })

  it('sorts equal counts by name', () => {
    const groups = groupRolesByDepartment([role('Analyst', 'Finance', 'f'), role('Engineer', 'Engineering', 'e')])
    expect(groups.map((g) => g.name)).toEqual(['Engineering', 'Finance'])
  })

  it('groups roles that predate the org tree by their department name', () => {
    const groups = groupRolesByDepartment([role('Nurse', 'Care'), role('Doctor', 'Care')])
    expect(groups).toHaveLength(1)
    expect(groups[0]?.key).toBe('Care')
    expect(groups[0]?.name).toBe('Care')
  })

  it('puts roles with no department in a trailing unnamed group rather than dropping them', () => {
    const groups = groupRolesByDepartment([
      role('Floater', null),
      role('Engineer', 'Engineering', 'e'),
      role('Blank', '   ', null),
    ])
    expect(groups.map((g) => g.name)).toEqual(['Engineering', null])
    expect(groups[1]?.roles).toHaveLength(2)
  })

  it('gives every group a usable anchor, including the unnamed one', () => {
    const groups = groupRolesByDepartment([role('Engineer', 'R&D / Platform', null), role('Floater', null)])
    expect(groups[0]?.anchor).toBe('dept-r-d-platform')
    expect(groups[1]?.anchor).toBe(careerDepartmentAnchor(''))
    expect(careerDepartmentAnchor('')).toBe('dept-other')
  })
})

describe('careerSiteContentSchema', () => {
  function valid() {
    return buildTemplate('corporate', 'Acme')
  }

  it('rejects a page that does not start with the hero', () => {
    const content = valid()
    content.sections.reverse()
    const result = careerSiteContentSchema.safeParse(content)
    expect(result.success).toBe(false)
  })

  it('rejects a second roles section', () => {
    const content = valid()
    content.sections.push(createSection('jobs'))
    expect(careerSiteContentSchema.safeParse(content).success).toBe(false)
  })

  it('rejects a second departments section', () => {
    const content = valid()
    content.sections.push(createSection('departments'))
    expect(careerSiteContentSchema.safeParse(content).success).toBe(false)
  })

  it('rejects duplicate section ids', () => {
    const content = valid()
    content.sections[1]!.id = content.sections[2]!.id
    expect(careerSiteContentSchema.safeParse(content).success).toBe(false)
  })

  it('rejects unknown icons, non-uuid asset ids and unsafe CTA links', () => {
    const content = valid()
    const values = content.sections.find((s) => s.type === 'values')
    if (values?.type === 'values') values.data.items[0]!.icon = 'skull' as never
    expect(careerSiteContentSchema.safeParse(content).success).toBe(false)

    const c2 = valid()
    const about = c2.sections.find((s) => s.type === 'about')
    if (about?.type === 'about') about.data.imageAssetId = 'not-a-uuid'
    expect(careerSiteContentSchema.safeParse(c2).success).toBe(false)

    const c3 = valid()
    const cta = c3.sections.find((s) => s.type === 'cta')
    if (cta?.type === 'cta') cta.data.buttonHref = 'javascript:alert(1)'
    expect(careerSiteContentSchema.safeParse(c3).success).toBe(false)
  })

  it('accepts a video section with an empty or supported link and rejects others', () => {
    const content = valid()
    const video = createSection('video')
    content.sections.splice(1, 0, video)
    expect(careerSiteContentSchema.safeParse(content).success).toBe(true)

    video.data.url = 'https://vimeo.com/123456789'
    expect(careerSiteContentSchema.safeParse(content).success).toBe(true)

    video.data.url = 'https://example.com/embed/123'
    const result = careerSiteContentSchema.safeParse(content)
    expect(result.success).toBe(false)
    if (!result.success) expect(result.error.issues[0]?.path).toEqual(['sections', 1, 'data', 'url'])

    video.data.url = 'https://youtu.be/dQw4w9WgXcQ'
    video.data.layout = 'diagonal' as never
    expect(careerSiteContentSchema.safeParse(content).success).toBe(false)
  })

  it('enforces the section and item limits', () => {
    const content = valid()
    while (content.sections.length <= CAREER_LIMITS.maxSections) content.sections.push(createSection('about'))
    expect(careerSiteContentSchema.safeParse(content).success).toBe(false)

    const c2 = valid()
    const perks = c2.sections.find((s) => s.type === 'perks')
    if (perks?.type === 'perks') {
      while (perks.data.items.length <= CAREER_LIMITS.maxItems) perks.data.items.push({ id: `x${perks.data.items.length}`, icon: 'gift', title: '', text: '' })
    }
    expect(careerSiteContentSchema.safeParse(c2).success).toBe(false)
  })
})

describe('careerContentSignature', () => {
  // Postgres jsonb re-orders object keys, so content read back after a publish
  // never stringifies the same as the in-memory copy that produced it. The
  // builder compared the two with JSON.stringify and showed "Unpublished
  // changes" forever after publishing.
  const shuffleKeys = <T>(value: T): T => {
    if (Array.isArray(value)) return value.map(shuffleKeys) as unknown as T
    if (value && typeof value === 'object') {
      const source = value as Record<string, unknown>
      const out: Record<string, unknown> = {}
      for (const key of Object.keys(source).sort((a, b) => a.length - b.length || a.localeCompare(b))) {
        out[key] = shuffleKeys(source[key])
      }
      return out as unknown as T
    }
    return value
  }

  it('ignores key order, the way a jsonb round-trip reorders it', () => {
    const content = buildTemplate('corporate', 'Acme')
    const stored = shuffleKeys(JSON.parse(JSON.stringify(content)))
    expect(JSON.stringify(stored)).not.toBe(JSON.stringify(content))
    expect(careerContentSignature(stored)).toBe(careerContentSignature(content))
  })

  it('still sees real edits, including reordered sections', () => {
    const content = buildTemplate('corporate', 'Acme')
    const edited = JSON.parse(JSON.stringify(content)) as typeof content
    const hero = edited.sections[0]
    if (hero?.type === 'hero') hero.data.headline = 'Something else'
    expect(careerContentSignature(edited)).not.toBe(careerContentSignature(content))

    const swapped = JSON.parse(JSON.stringify(content)) as typeof content
    const [a, b] = [swapped.sections[1], swapped.sections[2]]
    if (a && b) { swapped.sections[1] = b; swapped.sections[2] = a }
    expect(careerContentSignature(swapped)).not.toBe(careerContentSignature(content))
  })

  it('matches the content the publish schema stored back', () => {
    const working = buildTemplate('startup', 'Acme')
    const stored = shuffleKeys(careerSiteContentSchema.parse(JSON.parse(JSON.stringify(working))))
    expect(careerContentSignature({
      theme: stored.theme,
      sections: normalizeSections(JSON.parse(JSON.stringify(stored.sections))),
    })).toBe(careerContentSignature(working))
  })
})

describe('career brand lockup', () => {
  const logo = '/api/public/career-page/acme/asset?kind=logo'

  it('shows a square mark next to the name by default', () => {
    expect(resolveCareerBrand({ name: 'Acme', logo, style: null }))
      .toEqual({ mark: logo, wordmark: null, name: 'Acme', initial: 'A' })
  })

  it('shows the image alone for a wordmark, dropping the text name', () => {
    expect(resolveCareerBrand({ name: 'Acme', logo, style: 'wordmark' }))
      .toEqual({ mark: null, wordmark: logo, name: null, initial: 'A' })
  })

  it('falls back to the name when a wordmark has no image', () => {
    expect(resolveCareerBrand({ name: 'Acme', logo: null, style: 'wordmark' }))
      .toEqual({ mark: null, wordmark: null, name: 'Acme', initial: 'A' })
  })

  it('never shows an image for the name-only style', () => {
    expect(resolveCareerBrand({ name: 'Acme', logo, style: 'name' }))
      .toEqual({ mark: null, wordmark: null, name: 'Acme', initial: 'A' })
  })

  it('keeps an initial for the tile when there is no image', () => {
    const brand = resolveCareerBrand({ name: '  ', logo: '', style: 'mark-name' })
    expect(brand).toEqual({ mark: null, wordmark: null, name: 'Your company', initial: 'Y' })
  })
})

describe('logo backdrop plate', () => {
  it('keeps a known preset as-is', () => {
    expect(normalizeCareerLogoBackdropStyle('dark')).toBe('dark')
    expect(normalizeCareerLogoBackdropStyle('glass')).toBe('glass')
  })

  it('normalizes a custom colour to lowercase hex', () => {
    expect(normalizeCareerLogoBackdropStyle(' #1F4ED8 ')).toBe('#1f4ed8')
    expect(normalizeCareerLogoBackdropStyle('#FFF')).toBe('#fff')
    expect(isCareerLogoBackdropColor('#1f4ed8')).toBe(true)
    expect(isCareerLogoBackdropColor('dark')).toBe(false)
  })

  it('falls back to the page-matching plate for anything else', () => {
    // Rows written before the column existed, and junk from an old client.
    expect(normalizeCareerLogoBackdropStyle(null)).toBe('auto')
    expect(normalizeCareerLogoBackdropStyle('chartreuse')).toBe('auto')
    expect(normalizeCareerLogoBackdropStyle('#12345')).toBe('auto')
    expect(normalizeCareerLogoBackdropStyle(42)).toBe('auto')
  })

  it('accepts presets and hex colours over the API, and rejects the rest', () => {
    expect(updateCareerPageSchema.safeParse({ logoBackdropStyle: 'accent' }).success).toBe(true)
    expect(updateCareerPageSchema.safeParse({ logoBackdropStyle: '#101828' }).success).toBe(true)
    expect(updateCareerPageSchema.safeParse({ logoBackdropStyle: 'red' }).success).toBe(false)
    expect(updateCareerPageSchema.safeParse({ logoBackdropStyle: 'url(x)' }).success).toBe(false)
  })
})
