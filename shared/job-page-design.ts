/**
 * Public job page designs.
 *
 * A job is shown to candidates in one of two layouts:
 *
 *  - `classic`: the compact card layout at /jobs/:slug with a separate
 *    /jobs/:slug/apply form page. The default, and what every job used before
 *    designs existed.
 *  - `premium`: a single full-page layout — a full-bleed photo hero, the
 *    description, a facts card, the application form at the end of the page,
 *    and whatever the recruiter adds between them in the page builder (the
 *    org's "about" block among them) — rendered in the org's career-page theme
 *    so it reads as part of the same site. /jobs/:slug/apply redirects into the
 *    form section of that page.
 *
 * Isomorphic: read by the Nitro API (validation, public payload), the public
 * page and the builder, so it must stay free of framework imports.
 */

export const JOB_PAGE_DESIGNS = ['classic', 'premium'] as const
export type JobPageDesign = (typeof JOB_PAGE_DESIGNS)[number]

export const DEFAULT_JOB_PAGE_DESIGN: JobPageDesign = 'classic'

export const JOB_PAGE_DESIGN_META: Record<JobPageDesign, { label: string; description: string }> = {
  classic: {
    label: 'Classic',
    description: 'A compact card layout with the description first and the form on its own page. Works without a career page.',
  },
  premium: {
    label: 'Premium',
    description: 'A full-page layout: photo hero, description, key facts and the form at the end — in your career page\'s theme. Add your company story and more in the page builder.',
  },
}

/** Vertical focal point default for the hero photo, in percent. */
export const DEFAULT_JOB_HERO_POSITION = 50

export function clampHeroPosition(value: number | null | undefined): number {
  if (value == null || Number.isNaN(value)) return DEFAULT_JOB_HERO_POSITION
  return Math.min(100, Math.max(0, Math.round(value)))
}

/**
 * How wide the premium hero's title may run, in rem. The title is centred
 * over the photo; a narrow measure broke a long programme name like "Digital
 * Privacy & Internet Freedom Fund 2027" over four lines, so the default is
 * wide and the page builder has a slider. A phone is narrower than the
 * minimum, so there the title always uses the full width.
 */
export const JOB_HERO_TITLE_WIDTH = { min: 32, max: 80, step: 2, default: 60 } as const

export function clampHeroTitleWidth(value: number | null | undefined): number {
  const { min, max, default: fallback } = JOB_HERO_TITLE_WIDTH
  if (value == null || Number.isNaN(value)) return fallback
  return Math.min(max, Math.max(min, Math.round(value)))
}

/**
 * Which image the premium hero shows and where it came from.
 *
 * A job's own photo wins. Without one, the career page's banner keeps the page
 * on-brand instead of dropping to a flat gradient. Only when neither exists
 * does the hero fall back to the accent gradient — the page still works, it
 * just has nothing to say about the company yet.
 */
export function resolveJobHeroImage(input: {
  jobHero: { url: string; position: number } | null | undefined
  siteBanner: { url: string; position: number } | null | undefined
}): { url: string; position: number; source: 'job' | 'site' } | null {
  if (input.jobHero?.url) {
    return { url: input.jobHero.url, position: clampHeroPosition(input.jobHero.position), source: 'job' }
  }
  if (input.siteBanner?.url) {
    return { url: input.siteBanner.url, position: clampHeroPosition(input.siteBanner.position), source: 'site' }
  }
  return null
}
