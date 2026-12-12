import { describe, expect, it } from 'vitest'
import {
  buildDefaultJobPageSections,
  normalizeJobPageSections,
  resolveJobPageSections,
  JOB_PAGE_SECTION_TYPES,
  JOB_PAGE_MAX_SECTIONS,
} from '../../shared/job-page-content'
import { createSection, normalizeSections, type CareerSection } from '../../shared/career-site'
import { jobPageSectionsSchema, careerSiteContentSchema } from '../../server/utils/schemas/careerPage'

function types(sections: CareerSection[]) {
  return sections.map((s) => s.type)
}

describe('job page content model', () => {
  it('defaults to the role and the form, without the company story', () => {
    expect(types(buildDefaultJobPageSections('Acme'))).toEqual(['description', 'form'])
  })

  it('gives the default sections the same ids on every render, so SSR and the client payload agree', () => {
    const first = buildDefaultJobPageSections('Acme')
    const second = resolveJobPageSections(null, 'Acme')
    expect(first.map((s) => s.id)).toEqual(second.map((s) => s.id))
    // A missing anchor is backfilled under that same fixed id.
    const backfilled = normalizeJobPageSections([createSection('about')])
    expect(backfilled.find((s) => s.type === 'form')?.id).toBe(first.find((s) => s.type === 'form')?.id)
  })

  it('falls back to the default for a job that has never been through the builder', () => {
    expect(types(resolveJobPageSections(null, 'Acme'))).toEqual(['description', 'form'])
    expect(types(resolveJobPageSections([], 'Acme'))).toEqual(['description', 'form'])
  })

  it('offers the content blocks plus the job anchors, and no career-only sections', () => {
    expect(JOB_PAGE_SECTION_TYPES).toContain('gallery')
    expect(JOB_PAGE_SECTION_TYPES).toContain('form')
    expect(JOB_PAGE_SECTION_TYPES).not.toContain('hero')
    expect(JOB_PAGE_SECTION_TYPES).not.toContain('jobs')
  })

  it('pins the description first and the form last, whatever order it is given', () => {
    const normalized = normalizeJobPageSections([
      createSection('form'),
      createSection('gallery'),
      createSection('description'),
    ])
    expect(types(normalized)).toEqual(['description', 'gallery', 'form'])
  })

  it('adds the anchors when they are missing', () => {
    expect(types(normalizeJobPageSections([createSection('about')]))).toEqual(['description', 'about', 'form'])
  })

  it('drops career-only sections and duplicate single sections', () => {
    const normalized = normalizeJobPageSections([
      createSection('description'),
      createSection('hero'),
      createSection('company'),
      createSection('company'),
      createSection('jobs'),
      createSection('form'),
    ])
    expect(types(normalized)).toEqual(['description', 'company', 'form'])
  })

  it('keeps the form visible — a job page with no way to apply is not a job page', () => {
    const hidden = createSection('form')
    hidden.visible = false
    const normalized = normalizeJobPageSections([createSection('description'), hidden])
    expect(normalized.find((s) => s.type === 'form')?.visible).toBe(true)
  })

  it('caps the list at the section limit', () => {
    const many = [
      createSection('description'),
      ...Array.from({ length: JOB_PAGE_MAX_SECTIONS + 4 }, () => createSection('gallery')),
      createSection('form'),
    ]
    expect(normalizeJobPageSections(many)).toHaveLength(JOB_PAGE_MAX_SECTIONS)
  })
})

describe('the two builders cannot save each other\'s sections', () => {
  it('strips job anchors from career page content', () => {
    const normalized = normalizeSections([
      createSection('hero'),
      createSection('form'),
      createSection('description'),
      createSection('jobs'),
    ])
    expect(types(normalized)).toEqual(['hero', 'jobs'])
  })

  it('rejects a career page carrying a job anchor', () => {
    const result = careerSiteContentSchema.safeParse({
      theme: { preset: 'corporate', accentColor: null, appearance: 'light', font: 'sans', radius: 'soft' },
      sections: [createSection('hero'), createSection('form'), createSection('jobs')],
    })
    expect(result.success).toBe(false)
  })

  it('rejects a job page carrying a career-only section', () => {
    const result = jobPageSectionsSchema.safeParse([
      createSection('description'),
      createSection('jobs'),
      createSection('form'),
    ])
    expect(result.success).toBe(false)
  })
})

describe('jobPageSectionsSchema', () => {
  it('accepts the default page', () => {
    expect(jobPageSectionsSchema.safeParse(buildDefaultJobPageSections('Acme')).success).toBe(true)
  })

  it('requires the description first and the form last', () => {
    expect(jobPageSectionsSchema.safeParse([
      createSection('company'),
      createSection('description'),
      createSection('form'),
    ]).success).toBe(false)
    expect(jobPageSectionsSchema.safeParse([
      createSection('description'),
      createSection('form'),
      createSection('cta'),
    ]).success).toBe(false)
  })

  it('refuses a hidden application form', () => {
    const hidden = createSection('form')
    hidden.visible = false
    expect(jobPageSectionsSchema.safeParse([createSection('description'), hidden]).success).toBe(false)
  })

  it('refuses duplicate section ids', () => {
    const description = createSection('description')
    const gallery = createSection('gallery')
    gallery.id = description.id
    expect(jobPageSectionsSchema.safeParse([description, gallery, createSection('form')]).success).toBe(false)
  })

  it('validates the content blocks the same way the career page does', () => {
    const video = createSection('video')
    video.data.url = 'javascript:alert(1)'
    expect(jobPageSectionsSchema.safeParse([
      createSection('description'),
      video,
      createSection('form'),
    ]).success).toBe(false)
  })
})

describe('the apply button label', () => {
  it('starts empty, so the page shows the workspace default', () => {
    const form = createSection('form')
    expect(form.type === 'form' && form.data.buttonLabel).toBe('')
  })

  it('backfills a form section saved before the label existed', () => {
    const legacy = { ...createSection('form'), data: { eyebrow: '', title: '', intro: '' } } as unknown as CareerSection
    const out = normalizeJobPageSections([createSection('description'), legacy])
    const form = out.at(-1)
    expect(form?.type === 'form' && form.data.buttonLabel).toBe('')
  })

  it('keeps a custom label through the schema and accepts a page saved without one', () => {
    const form = createSection('form')
    if (form.type === 'form') form.data.buttonLabel = 'Send your proposal'
    const parsed = jobPageSectionsSchema.parse([createSection('description'), form])
    const saved = parsed.at(-1) as CareerSection
    expect(saved.type === 'form' && saved.data.buttonLabel).toBe('Send your proposal')

    const legacy = { ...createSection('form'), data: { eyebrow: '', title: '', intro: '' } }
    const parsedLegacy = jobPageSectionsSchema.parse([createSection('description'), legacy])
    expect((parsedLegacy.at(-1) as CareerSection & { data: { buttonLabel: string } }).data.buttonLabel).toBe('')
  })

  it('refuses a label longer than a button can hold', () => {
    const form = createSection('form')
    if (form.type === 'form') form.data.buttonLabel = 'x'.repeat(41)
    expect(jobPageSectionsSchema.safeParse([createSection('description'), form]).success).toBe(false)
  })
})
