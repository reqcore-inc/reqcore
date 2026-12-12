import { JOB_HERO_TITLE_WIDTH } from '../../../shared/job-page-design'
import { z } from 'zod'
import {
  CAREER_THEME_PRESETS,
  CAREER_THEME_APPEARANCES,
  CAREER_THEME_FONTS,
  CAREER_THEME_RADII,
  CAREER_ICON_NAMES,
  HERO_LAYOUTS,
  VIDEO_LAYOUTS,
  JOBS_GROUP_BY,
  CAREER_LIMITS,
  CAREER_SECTION_META,
  CAREER_LOGO_STYLES,
  CAREER_LOGO_SCALE_MIN,
  CAREER_LOGO_SCALE_MAX,
  isCareerLogoBackdropPreset,
  isCareerLogoBackdropColor,
  isSafeCtaHref,
  isSafeVideoUrl,
} from '../../../shared/career-site'
import type { CareerSection, CareerSiteContent } from '../../../shared/career-site'
import { JOB_PAGE_MAX_SECTIONS } from '../../../shared/job-page-content'
import { CONTENT_LANGUAGES } from '../../../shared/content-language'

// ─────────────────────────────────────────────
// Career page validation schemas
// ─────────────────────────────────────────────

/**
 * Hex accent color — optional, must be a 3- or 6-digit hex (with leading #).
 * NULL/empty falls back to the brand color on the public page.
 */
const accentColor = z
  .string()
  .regex(/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, 'Use a hex color like #4f46e5')
  .max(7)
  .nullish()
  .or(z.literal(''))

/**
 * Slugs that can't be used as a custom career-page URL because they collide with
 * app routes or other pieces of the /career and top-level namespaces.
 */
export const RESERVED_CAREER_SLUGS = new Set([
  'api', 'app', 'www', 'admin', 'dashboard', 'settings', 'auth', 'login',
  'signup', 'career', 'careers', 'jobs', 'job', 'public', 'assets', 'static',
])

/**
 * Custom public slug for /career/:slug. Lowercase letters, numbers and hyphens
 * only; 3–60 chars. NULL/empty falls back to the organization slug.
 */
export const careerPageSlug = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, 'Use at least 3 characters')
  .max(60, 'Keep it under 60 characters')
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lowercase letters, numbers and hyphens only')
  .refine((s) => !RESERVED_CAREER_SLUGS.has(s), 'This URL is reserved')

export const updateCareerPageSchema = z.object({
  enabled: z.boolean().optional(),
  slug: careerPageSlug.nullish().or(z.literal('')),
  accentColor,
  headline: z.string().max(140).nullish().or(z.literal('')),
  description: z.string().max(1000).nullish().or(z.literal('')),
  /**
   * The language this org writes to candidates in — drives `<html lang>` on the
   * public pages and the language of candidate emails. See
   * shared/content-language.ts.
   */
  contentLanguage: z.enum(CONTENT_LANGUAGES).nullish(),
  /** Vertical focal point of the hero banner, 0–100 (percent). 50 = centered. */
  bannerPosition: z.number().int().min(0).max(100).optional(),
  /** How the logo is shown next to the company name — see CAREER_LOGO_STYLES. */
  logoStyle: z.enum(CAREER_LOGO_STYLES).optional(),
  /** Logo size as a percent of each slot's default. */
  logoScale: z.number().int().min(CAREER_LOGO_SCALE_MIN).max(CAREER_LOGO_SCALE_MAX).optional(),
  /** Whether the logo gets a plate behind it. */
  logoBackdrop: z.boolean().optional(),
  /** Which plate: a preset keyword, or a custom `#rrggbb` colour. */
  logoBackdropStyle: z.string().trim().refine(
    (v) => isCareerLogoBackdropPreset(v) || isCareerLogoBackdropColor(v),
    'Use a backdrop preset or a hex colour like #1f4ed8',
  ).optional(),
})

export type UpdateCareerPageInput = z.infer<typeof updateCareerPageSchema>

// ─────────────────────────────────────────────
// Career page image assets (logo + hero banner)
// ─────────────────────────────────────────────

/** The two brandable image slots on a career page. */
export const CAREER_ASSET_KINDS = ['logo', 'banner'] as const
export type CareerAssetKind = (typeof CAREER_ASSET_KINDS)[number]

export const careerAssetKindSchema = z.enum(CAREER_ASSET_KINDS)

/**
 * Raster formats only. SVG is deliberately excluded — it can carry inline
 * scripts and we serve these bytes from our own origin.
 */
export const CAREER_ASSET_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const
export type CareerAssetMime = (typeof CAREER_ASSET_MIME_TYPES)[number]

export const CAREER_ASSET_MIME_TO_EXTENSION: Record<CareerAssetMime, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
}

/** Per-slot upload size caps — logos are small, banners are wide. */
export const CAREER_ASSET_MAX_BYTES: Record<CareerAssetKind, number> = {
  logo: 2 * 1024 * 1024, // 2 MB
  banner: 15 * 1024 * 1024, // 15 MB; banners are optimized before storage
}

// ─────────────────────────────────────────────
// Builder content — theme + sections (see shared/career-site.ts)
// ─────────────────────────────────────────────

const hexColor = z.string().regex(/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, 'Use a hex color like #4f46e5').max(7)

export const careerThemeSchema = z.object({
  preset: z.enum(CAREER_THEME_PRESETS),
  accentColor: hexColor.nullable(),
  appearance: z.enum(CAREER_THEME_APPEARANCES),
  font: z.enum(CAREER_THEME_FONTS),
  radius: z.enum(CAREER_THEME_RADII),
})

const itemId = z.string().min(1).max(40)
const assetId = z.string().uuid()
const title = z.string().max(CAREER_LIMITS.title)
const intro = z.string().max(CAREER_LIMITS.intro)
const short = z.string().max(CAREER_LIMITS.short)

const iconItem = z.object({
  id: itemId,
  icon: z.enum(CAREER_ICON_NAMES),
  title: short,
  text: intro,
})

const sectionBase = { id: itemId, visible: z.boolean() }

export const careerSectionSchema = z.discriminatedUnion('type', [
  z.object({
    ...sectionBase,
    type: z.literal('hero'),
    data: z.object({
      headline: z.string().max(140),
      subheadline: intro,
      ctaLabel: z.string().max(CAREER_LIMITS.cta),
      layout: z.enum(HERO_LAYOUTS),
      overlay: z.number().int().min(0).max(80),
      showLogo: z.boolean(),
    }),
  }),
  z.object({
    ...sectionBase,
    type: z.literal('about'),
    data: z.object({
      title,
      body: z.string().max(CAREER_LIMITS.body),
      imageAssetId: assetId.nullable(),
      imagePosition: z.enum(['left', 'right']),
      // Default for sections saved before alignment existed.
      align: z.enum(['left', 'center']).default('left'),
    }),
  }),
  z.object({
    ...sectionBase,
    type: z.literal('values'),
    data: z.object({ title, intro, items: z.array(iconItem).max(CAREER_LIMITS.maxItems) }),
  }),
  z.object({
    ...sectionBase,
    type: z.literal('stats'),
    data: z.object({
      title,
      // Defaults for sections saved before the intro existed.
      intro: intro.default(''),
      items: z.array(z.object({
        id: itemId,
        value: z.string().max(CAREER_LIMITS.statValue),
        label: short,
      })).max(CAREER_LIMITS.maxStats),
    }),
  }),
  z.object({
    ...sectionBase,
    type: z.literal('perks'),
    data: z.object({ title, intro, items: z.array(iconItem).max(CAREER_LIMITS.maxItems) }),
  }),
  z.object({
    ...sectionBase,
    type: z.literal('gallery'),
    data: z.object({
      title,
      intro,
      imageAssetIds: z.array(assetId).max(CAREER_LIMITS.maxGalleryImages),
    }),
  }),
  z.object({
    ...sectionBase,
    type: z.literal('video'),
    data: z.object({
      title,
      intro,
      url: z.string().trim().max(CAREER_LIMITS.videoUrl).refine(isSafeVideoUrl, 'Paste a YouTube or Vimeo link'),
      caption: short,
      layout: z.enum(VIDEO_LAYOUTS),
    }),
  }),
  z.object({
    ...sectionBase,
    type: z.literal('testimonials'),
    data: z.object({
      title,
      // Defaults for sections saved before the intro existed.
      intro: intro.default(''),
      items: z.array(z.object({
        id: itemId,
        quote: z.string().max(CAREER_LIMITS.quote),
        name: short,
        role: short,
        imageAssetId: assetId.nullable(),
      })).max(CAREER_LIMITS.maxTestimonials),
    }),
  }),
  z.object({
    ...sectionBase,
    type: z.literal('jobs'),
    // `groupBy` post-dates the section; default for pages saved without it.
    data: z.object({ title, intro, groupBy: z.enum(JOBS_GROUP_BY).default('none') }),
  }),
  z.object({
    ...sectionBase,
    type: z.literal('departments'),
    // No department list: the directory is derived from the open roles on the
    // page. See DepartmentsData in shared/career-site.ts.
    data: z.object({ title, intro, showCounts: z.boolean().default(true) }),
  }),
  z.object({
    ...sectionBase,
    type: z.literal('open_application'),
    // No href: the button's destination is the org's own open application,
    // resolved server-side. See OpenApplicationData in shared/career-site.ts
    // for why that is not editable.
    data: z.object({ title, text: intro, buttonLabel: z.string().max(CAREER_LIMITS.cta) }),
  }),
  z.object({
    ...sectionBase,
    type: z.literal('team'),
    // No member list: the people come from their own profiles, resolved
    // server-side. See TeamData in shared/career-site.ts.
    data: z.object({ title, intro }),
  }),
  z.object({
    ...sectionBase,
    type: z.literal('cta'),
    data: z.object({
      title,
      text: intro,
      buttonLabel: z.string().max(CAREER_LIMITS.cta),
      buttonHref: z.string().max(500).refine(isSafeCtaHref, 'Use #jobs, an https:// link, or a mailto: address'),
    }),
  }),
  // ── Job-page anchors (see shared/job-page-content.ts) ──
  // Rejected on a career page by `careerSiteContentSchema` below; they are in
  // the union so both builders validate through one section parser.
  z.object({
    ...sectionBase,
    type: z.literal('description'),
    data: z.object({ title }),
  }),
  z.object({
    ...sectionBase,
    type: z.literal('company'),
    data: z.object({ title }),
  }),
  z.object({
    ...sectionBase,
    type: z.literal('form'),
    // `buttonLabel` defaults so a page saved before it existed still validates.
    data: z.object({ eyebrow: short, title, intro, buttonLabel: z.string().max(CAREER_LIMITS.cta).default('') }),
  }),
])

/**
 * A full builder payload. Structural rules (exactly one hero, first; exactly
 * one jobs section) are enforced here so a hand-crafted request can't publish
 * a page the builder could never produce.
 */
export const careerSiteContentSchema = z.object({
  theme: careerThemeSchema,
  sections: z.array(careerSectionSchema).min(1).max(CAREER_LIMITS.maxSections),
}).superRefine((content, ctx) => {
  const sections = content.sections as CareerSection[]
  const heroCount = sections.filter((s) => s.type === 'hero').length
  const jobsCount = sections.filter((s) => s.type === 'jobs').length
  const jobOnly = sections.find((s) => (CAREER_SECTION_META[s.type].scope ?? 'both') === 'job')
  if (jobOnly) {
    ctx.addIssue({ code: 'custom', path: ['sections'], message: `"${jobOnly.type}" sections belong to a job page, not a career page` })
  }
  if (heroCount !== 1 || sections[0]?.type !== 'hero') {
    ctx.addIssue({ code: 'custom', path: ['sections'], message: 'The page must start with exactly one hero section' })
  }
  if (jobsCount !== 1) {
    ctx.addIssue({ code: 'custom', path: ['sections'], message: 'The page must contain exactly one open-roles section' })
  }
  // At most one, and unlike the roles list it is optional: an org that has not
  // set an open application up has nothing for the block to point at, and one
  // that has should not be able to publish the same button twice.
  if (sections.filter(s => s.type === 'open_application').length > 1) {
    ctx.addIssue({ code: 'custom', path: ['sections'], message: 'Only one open-application section is allowed' })
  }
  if (sections.filter(s => s.type === 'team').length > 1) {
    ctx.addIssue({ code: 'custom', path: ['sections'], message: 'Only one team section is allowed' })
  }
  if (sections.filter(s => s.type === 'departments').length > 1) {
    ctx.addIssue({ code: 'custom', path: ['sections'], message: 'Only one departments section is allowed' })
  }
  const ids = new Set<string>()
  for (const s of sections) {
    if (ids.has(s.id)) {
      ctx.addIssue({ code: 'custom', path: ['sections'], message: `Duplicate section id "${s.id}"` })
      break
    }
    ids.add(s.id)
  }
})

export type CareerSiteContentInput = z.infer<typeof careerSiteContentSchema> & CareerSiteContent

// ─────────────────────────────────────────────
// Media library
// ─────────────────────────────────────────────

/** Uploads share the banner's cap; every image is normalized to WebP ≤ 2 MB. */
export const CAREER_LIBRARY_UPLOAD_MAX_BYTES = 15 * 1024 * 1024

export const careerAssetIdSchema = z.object({ id: assetId })

/**
 * Body of PATCH /api/career-page/assets/:id.
 *
 * `alt` is nullable on purpose, and the three states are distinct:
 *   - a string  → the author's description (`''` marks the image decorative)
 *   - `null`    → clear it, so the filename fallback applies again
 * Trimmed, because trailing whitespace would otherwise turn a cleared field
 * into a " " that reads as a blank announcement rather than a fallback.
 */
export const careerAssetUpdateSchema = z.object({
  alt: z.string().trim().max(CAREER_LIMITS.alt).nullable(),
})

// ─────────────────────────────────────────────
// Job page content — the premium layout's section list
// (see shared/job-page-content.ts)
// ─────────────────────────────────────────────

/**
 * The sections below a premium job page's hero. Structural rules match what
 * the builder can produce: no career-only sections, the description first, the
 * form last and visible, and one `company` block at most — so a hand-crafted
 * request cannot save a page with no way to apply.
 */
export const jobPageSectionsSchema = z
  .array(careerSectionSchema)
  .min(1)
  .max(JOB_PAGE_MAX_SECTIONS)
  .superRefine((input, ctx) => {
    const sections = input as CareerSection[]
    const careerOnly = sections.find((s) => (CAREER_SECTION_META[s.type].scope ?? 'both') === 'career')
    if (careerOnly) {
      ctx.addIssue({ code: 'custom', message: `"${careerOnly.type}" sections belong to a career page, not a job page` })
    }
    if (sections.filter((s) => s.type === 'description').length !== 1 || sections[0]?.type !== 'description') {
      ctx.addIssue({ code: 'custom', message: 'The page must start with exactly one job description section' })
    }
    if (sections.filter((s) => s.type === 'form').length !== 1 || sections.at(-1)?.type !== 'form') {
      ctx.addIssue({ code: 'custom', message: 'The page must end with exactly one application form section' })
    }
    if (sections.some((s) => s.type === 'form' && !s.visible)) {
      ctx.addIssue({ code: 'custom', message: 'The application form cannot be hidden' })
    }
    if (sections.filter((s) => s.type === 'company').length > 1) {
      ctx.addIssue({ code: 'custom', message: 'Only one company story section is allowed' })
    }
    const ids = new Set<string>()
    for (const s of sections) {
      if (ids.has(s.id)) {
        ctx.addIssue({ code: 'custom', message: `Duplicate section id "${s.id}"` })
        break
      }
      ids.add(s.id)
    }
  })

export const updateJobPageSchema = z.object({
  sections: jobPageSectionsSchema,
  /** Premium hero title width in rem. Optional so an older client's save still works. */
  heroTitleWidth: z.number().int().min(JOB_HERO_TITLE_WIDTH.min).max(JOB_HERO_TITLE_WIDTH.max).optional(),
})
