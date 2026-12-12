/**
 * Career site content model.
 *
 * A career page is a theme plus an ordered list of typed sections. The org
 * edits a draft in the builder and publishes it; the public page renders the
 * published copy. Orgs that never opened the builder still get a page: their
 * legacy headline/description columns are turned into a hero + jobs section at
 * read time (see `buildLegacySections`).
 *
 * Everything here is isomorphic — it is used by the Nitro API (validation,
 * publishing), the renderer, and the builder — so it must stay free of
 * framework imports.
 */

// ─────────────────────────────────────────────
// Theme
// ─────────────────────────────────────────────

export const CAREER_THEME_PRESETS = ['corporate', 'minimal', 'bold', 'warm'] as const
export type CareerThemePreset = (typeof CAREER_THEME_PRESETS)[number]

export const CAREER_THEME_APPEARANCES = ['light', 'dark'] as const
export type CareerThemeAppearance = (typeof CAREER_THEME_APPEARANCES)[number]

export const CAREER_THEME_FONTS = ['sans', 'serif', 'grotesk'] as const
export type CareerThemeFont = (typeof CAREER_THEME_FONTS)[number]

export const CAREER_THEME_RADII = ['sharp', 'soft', 'round'] as const
export type CareerThemeRadius = (typeof CAREER_THEME_RADII)[number]

export interface CareerTheme {
  preset: CareerThemePreset
  /** Hex accent color. NULL falls back to the Reqcore brand blue. */
  accentColor: string | null
  appearance: CareerThemeAppearance
  font: CareerThemeFont
  radius: CareerThemeRadius
}

export const CAREER_BRAND_FALLBACK_ACCENT = '#4f46e5'

export const DEFAULT_CAREER_THEME: CareerTheme = {
  preset: 'corporate',
  accentColor: null,
  appearance: 'light',
  font: 'sans',
  radius: 'soft',
}

export const CAREER_THEME_PRESET_META: Record<CareerThemePreset, { label: string; description: string }> = {
  corporate: { label: 'Corporate', description: 'Cool neutrals, confident type. The safe default for established companies.' },
  minimal: { label: 'Minimal', description: 'Generous whitespace and hairline borders. Lets photography carry the page.' },
  bold: { label: 'Bold', description: 'Large display headlines and a saturated accent. Built for standing out.' },
  warm: { label: 'Warm', description: 'Soft warm neutrals and rounded shapes. Approachable and people-first.' },
}

export const CAREER_THEME_FONT_META: Record<CareerThemeFont, { label: string; heading: string; body: string }> = {
  sans: {
    label: 'Modern sans',
    heading: 'Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
    body: 'Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  },
  serif: {
    label: 'Editorial serif',
    heading: '"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, "Times New Roman", serif',
    body: 'Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  },
  grotesk: {
    label: 'Grotesk',
    heading: '"Helvetica Neue", Helvetica, Arial, "Liberation Sans", ui-sans-serif, system-ui, sans-serif',
    body: '"Helvetica Neue", Helvetica, Arial, "Liberation Sans", ui-sans-serif, system-ui, sans-serif',
  },
}

export const CAREER_THEME_RADIUS_META: Record<CareerThemeRadius, { label: string; value: string }> = {
  sharp: { label: 'Sharp', value: '0.25rem' },
  soft: { label: 'Soft', value: '0.875rem' },
  round: { label: 'Round', value: '1.5rem' },
}

// ─────────────────────────────────────────────
// Brand (logo lockup)
// ─────────────────────────────────────────────

/**
 * How the org's logo is shown wherever the site names the company — the top
 * bar, the hero, the job page and the application form.
 *
 *  - `mark-name`: a square mark next to the company name. For icon-style logos.
 *  - `wordmark`: the image alone, at its natural width. For logos that already
 *    contain the company name.
 *  - `name`: no image; the company name as text.
 *
 * Persisted on `career_page.logo_style`, next to the logo itself, and applied
 * immediately (it is not part of the draft/publish flow).
 */
export const CAREER_LOGO_STYLES = ['mark-name', 'wordmark', 'name'] as const
export type CareerLogoStyle = (typeof CAREER_LOGO_STYLES)[number]

export const DEFAULT_CAREER_LOGO_STYLE: CareerLogoStyle = 'mark-name'

export const CAREER_LOGO_STYLE_META: Record<CareerLogoStyle, { label: string; description: string }> = {
  'mark-name': { label: 'Logo + name', description: 'A square mark next to your company name. Best for icon-style logos.' },
  'wordmark': { label: 'Logo only', description: 'The image on its own, at its natural width. For logos that already include your name.' },
  'name': { label: 'Name only', description: 'No image — your company name as text.' },
}

/**
 * How large the logo is drawn, as a percentage of the default size for each
 * slot (top bar, hero, job page). 100 = the built-in size.
 *
 * Persisted on `career_page.logo_scale` and applied immediately, like the
 * style — logos differ wildly in how much of their canvas the artwork fills,
 * so one fixed size cannot suit them all.
 */
export const CAREER_LOGO_SCALE_MIN = 50
export const CAREER_LOGO_SCALE_MAX = 200
export const CAREER_LOGO_SCALE_STEP = 5
export const DEFAULT_CAREER_LOGO_SCALE = 100

export function clampCareerLogoScale(scale: number | null | undefined): number {
  if (typeof scale !== 'number' || !Number.isFinite(scale)) return DEFAULT_CAREER_LOGO_SCALE
  return Math.min(CAREER_LOGO_SCALE_MAX, Math.max(CAREER_LOGO_SCALE_MIN, Math.round(scale)))
}

/**
 * Whether the logo gets a plate behind it. It keeps artwork legible on photo
 * heroes, but it boxes in logos that were drawn to sit directly on the page, so
 * orgs can switch it off (`career_page.logo_backdrop`). With it off, logos over
 * photography get a soft drop shadow instead.
 */
export const DEFAULT_CAREER_LOGO_BACKDROP = true

/**
 * Which plate is drawn when the backdrop is on. White is right for dark,
 * colourful artwork and wrong for a white logo — and a plate that always
 * matches the page cannot rescue either — so the plate is a choice.
 *
 *  - `auto`:   the page's own light/dark surface (what every page did before
 *              this setting existed, hence the default)
 *  - `white`:  always white, whatever the page appearance
 *  - `dark`:   a near-black plate, for white or light logos
 *  - `accent`: the site accent colour, for logos drawn for the brand colour
 *  - `glass`:  frosted translucent glass — separation on photos without a box
 *
 * Persisted on `career_page.logo_backdrop_style`, which also takes a custom
 * `#rrggbb` colour in place of a preset.
 */
export const CAREER_LOGO_BACKDROP_PRESETS = ['auto', 'white', 'dark', 'accent', 'glass'] as const
export type CareerLogoBackdropPreset = (typeof CAREER_LOGO_BACKDROP_PRESETS)[number]

/**
 * A preset keyword, or a custom plate colour as `#rrggbb`. Kept as plain
 * `string` rather than a union with the presets: the value crosses the API
 * boundary, and Nuxt's response serialisation mangles a `string & {}` union.
 */
export type CareerLogoBackdropStyle = string

export const DEFAULT_CAREER_LOGO_BACKDROP_STYLE: CareerLogoBackdropPreset = 'auto'

export const CAREER_LOGO_BACKDROP_PRESET_META: Record<CareerLogoBackdropPreset, { label: string; description: string }> = {
  auto: { label: 'Auto', description: 'Matches the page — a light plate on light pages, a dark one on dark.' },
  white: { label: 'White', description: 'Always white. Best for dark or colourful logos.' },
  dark: { label: 'Dark', description: 'A near-black plate, for white or light logos.' },
  accent: { label: 'Accent', description: 'Your accent colour, for logos drawn for the brand colour.' },
  glass: { label: 'Glass', description: 'Frosted glass. Lifts the logo off a photo without boxing it in.' },
}

const HEX_COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i

export function isCareerLogoBackdropPreset(value: unknown): value is CareerLogoBackdropPreset {
  return typeof value === 'string' && (CAREER_LOGO_BACKDROP_PRESETS as readonly string[]).includes(value)
}

/** True when the stored value is a custom colour rather than a preset. */
export function isCareerLogoBackdropColor(value: unknown): value is string {
  return typeof value === 'string' && HEX_COLOR.test(value.trim())
}

/**
 * Coerce whatever is stored (or posted) into a value the renderers understand:
 * a known preset, a normalised lowercase hex colour, or the default.
 */
export function normalizeCareerLogoBackdropStyle(value: unknown): CareerLogoBackdropStyle {
  if (isCareerLogoBackdropPreset(value)) return value
  if (isCareerLogoBackdropColor(value)) return value.trim().toLowerCase()
  return DEFAULT_CAREER_LOGO_BACKDROP_STYLE
}

export interface CareerBrand {
  /** Square mark to show next to the name, or null. */
  mark: string | null
  /** Wide logo image to show on its own, or null. */
  wordmark: string | null
  /** Company name to render as text, or null when the wordmark carries it. */
  name: string | null
  /** Fallback initial for the mark tile when there is no image. */
  initial: string
}

/**
 * Decide what a brand lockup shows for a given logo style. Every place that
 * renders the company identity goes through this so the top bar, hero, job
 * page and application form cannot disagree.
 *
 * Without an image, `mark-name` keeps the name (callers draw an initial tile)
 * and `wordmark` degrades to the name alone.
 */
export function resolveCareerBrand(input: {
  name: string
  logo: string | null | undefined
  style: CareerLogoStyle | null | undefined
}): CareerBrand {
  const name = input.name.trim() || 'Your company'
  const logo = input.logo?.trim() || null
  const style = input.style ?? DEFAULT_CAREER_LOGO_STYLE
  const initial = name.charAt(0).toUpperCase()
  switch (style) {
    case 'wordmark':
      return logo
        ? { mark: null, wordmark: logo, name: null, initial }
        : { mark: null, wordmark: null, name, initial }
    case 'name':
      return { mark: null, wordmark: null, name, initial }
    case 'mark-name':
    default:
      return { mark: logo, wordmark: null, name, initial }
  }
}

// ─────────────────────────────────────────────
// Sections
// ─────────────────────────────────────────────

export const CAREER_SECTION_TYPES = [
  'hero', 'about', 'values', 'stats', 'perks', 'gallery', 'video', 'testimonials', 'jobs',
  // Career-page-only. A directory of the departments that are hiring, built
  // from the open roles themselves rather than from the org tree — see
  // `groupRolesByDepartment`. A department with nothing open is left out: on a
  // career page a name a candidate cannot click through to is an invitation to
  // a dead end, and the org chart is not what they came for.
  'departments',
  // Career-page-only. The block that sends someone to the org's open
  // application — see shared/open-application.ts. It is a section rather than a
  // fixed strip under the roles list because where it sits is the whole
  // question: above the roles for an employer with nothing posted this month,
  // below them for one with ten.
  'open_application',
  // Career-page-only. The people behind the page, pulled from the members'
  // own profiles — see shared/member-profile.ts. Like the roles list it
  // carries no content of its own; what a recruiter edits here is the framing.
  'team',
  'cta',
  // Job-page-only. They live in this union so the builder rails, the section
  // schemas and the renderers stay one implementation — see the `scope` field
  // on CAREER_SECTION_META and shared/job-page-content.ts.
  'description', 'company', 'form',
] as const
export type CareerSectionType = (typeof CAREER_SECTION_TYPES)[number]

/**
 * Where a section type may be used.
 *
 *  - `career`: the org's career page only (the hero and the roles list are
 *    meaningless on a single job page).
 *  - `job`: a job's premium page only (the description, the company story and
 *    the application form belong to a role, not to the site).
 *  - `both`: the content blocks — text, photos, values, numbers, video.
 */
export const CAREER_SECTION_SCOPES = ['career', 'job', 'both'] as const
export type CareerSectionScope = (typeof CAREER_SECTION_SCOPES)[number]

/** Curated icon names available to values/perks items. Mapped to lucide in the app. */
export const CAREER_ICON_NAMES = [
  'sparkles', 'heart', 'users', 'globe', 'shield', 'zap', 'trending-up', 'target',
  'lightbulb', 'rocket', 'award', 'handshake', 'leaf', 'smile', 'compass', 'layers',
  'coffee', 'home', 'laptop', 'plane', 'graduation-cap', 'piggy-bank', 'clock', 'sun',
  'baby', 'dumbbell', 'stethoscope', 'gift', 'calendar', 'map-pin', 'book-open', 'bike',
] as const
export type CareerIconName = (typeof CAREER_ICON_NAMES)[number]

export const HERO_LAYOUTS = ['cover', 'split', 'centered'] as const
export type HeroLayout = (typeof HERO_LAYOUTS)[number]

export interface HeroData {
  headline: string
  subheadline: string
  ctaLabel: string
  layout: HeroLayout
  /** Darkening applied over the hero image, 0–80 percent. */
  overlay: number
  showLogo: boolean
}

export interface AboutData {
  title: string
  /** Markdown. Rendered through the same sanitized pipeline as job descriptions. */
  body: string
  imageAssetId: string | null
  imagePosition: 'left' | 'right'
  /**
   * Text alignment of the story column. Centering reads best with no photo,
   * where the text runs full width; it stays available with one so the two
   * choices don't have to be made in a fixed order.
   */
  align: 'left' | 'center'
}

export interface IconItem {
  id: string
  icon: CareerIconName
  title: string
  text: string
}
export interface ValuesData {
  title: string
  intro: string
  items: IconItem[]
}
export interface PerksData {
  title: string
  intro: string
  items: IconItem[]
}

export interface StatItem {
  id: string
  value: string
  label: string
}
export interface StatsData {
  title: string
  intro: string
  items: StatItem[]
}

export interface GalleryData {
  title: string
  intro: string
  imageAssetIds: string[]
}

/**
 * How a video section is arranged:
 *  - `wide`: heading on top, the player full width below.
 *  - `split`: heading and intro beside the player.
 */
export const VIDEO_LAYOUTS = ['wide', 'split'] as const
export type VideoLayout = (typeof VIDEO_LAYOUTS)[number]

export interface VideoData {
  title: string
  intro: string
  /** A YouTube or Vimeo page URL as the org pasted it — see `parseCareerVideoUrl`. */
  url: string
  caption: string
  layout: VideoLayout
}

export interface TestimonialItem {
  id: string
  quote: string
  name: string
  role: string
  imageAssetId: string | null
}
export interface TestimonialsData {
  title: string
  intro: string
  items: TestimonialItem[]
}

/**
 * How the roles list arranges what it shows.
 *  - `none`: one flat list, newest first.
 *  - `department`: a heading per department, roles beneath it. Roles with no
 *    department fall into a trailing "other roles" group rather than being
 *    dropped.
 */
export const JOBS_GROUP_BY = ['none', 'department'] as const
export type JobsGroupBy = (typeof JOBS_GROUP_BY)[number]

export interface JobsData {
  title: string
  intro: string
  /**
   * Added after the roles list shipped, so pages saved before it lack the
   * field — `normalizeSections` backfills `none`, which is what they rendered.
   */
  groupBy: JobsGroupBy
}

export interface CtaData {
  title: string
  text: string
  buttonLabel: string
  /** `#jobs` (scroll to roles), an https URL, or a mailto: address. */
  buttonHref: string
}

/**
 * The departments block.
 *
 * A directory of the departments that are hiring, each with its open-role
 * count, linking into the roles list. Like the roles list it carries no
 * content of its own: the departments come from the roles on the page, so the
 * block and the list can never disagree about who is hiring, and a rename in
 * Settings → Departments reaches the career page without a republish.
 *
 * Renders nothing when no open role has a department, so it is safe to leave
 * in a template and safe for an org that never set departments up.
 */
export interface DepartmentsData {
  title: string
  intro: string
  /** Show each department's open-role count on its card. */
  showCounts: boolean
}

/**
 * The open-application block.
 *
 * Carries no destination of its own, unlike the CTA above. The button always
 * goes to the org's own open-application apply page, resolved on the server
 * from `job.kind = 'open_application'`. That is deliberate: an editable href
 * here would let the one link on the page that collects consent-based
 * applications be pointed at a mailto: address, which is the exact CV-in-an-
 * inbox practice this replaces.
 *
 * The section renders nothing when the org has no open application, so it is
 * safe to leave in a template.
 */
export interface OpenApplicationData {
  title: string
  text: string
  buttonLabel: string
}

/**
 * The team block.
 *
 * Renders the org's members who have switched their profile on, each linking
 * to their own page under the career site. The list itself is never edited
 * here: every colleague owns their portrait, title and links from Settings →
 * My profile, so the section cannot drift from what people said about
 * themselves. Renders nothing while nobody has a visible profile, so it is
 * safe to leave in a template.
 */
export interface TeamData {
  title: string
  intro: string
}

/**
 * The three job-page anchors. None of them carries the body it renders — the
 * `description` shows the role's own description, `company` the org's
 * career-page "about" story, and `form` the application form. What the builder
 * edits here is the framing around them, so a recruiter can retitle the block
 * without the text drifting from its source.
 */
export interface JobDescriptionData {
  title: string
}
export interface JobCompanyData {
  /** Overrides the career page's own "about" heading. Empty keeps it. */
  title: string
}
export interface JobFormData {
  /** Small uppercase line above the heading. Empty falls back to the translated default. */
  eyebrow: string
  /** Heading above the form. Empty falls back to the job title. */
  title: string
  /** Optional sentence between the heading and the first field. */
  intro: string
  /**
   * The apply button's text, in the hero and the sticky bar. Empty falls back
   * to the translated default for the workspace: "Apply for this job", or
   * "Apply for this grant" in a grants workspace.
   */
  buttonLabel: string
}

export type CareerSectionDataMap = {
  hero: HeroData
  about: AboutData
  values: ValuesData
  stats: StatsData
  perks: PerksData
  gallery: GalleryData
  video: VideoData
  testimonials: TestimonialsData
  jobs: JobsData
  departments: DepartmentsData
  open_application: OpenApplicationData
  team: TeamData
  cta: CtaData
  description: JobDescriptionData
  company: JobCompanyData
  form: JobFormData
}

export type CareerSection = {
  [K in CareerSectionType]: {
    id: string
    type: K
    visible: boolean
    data: CareerSectionDataMap[K]
  }
}[CareerSectionType]

export type CareerSectionOf<K extends CareerSectionType> = Extract<CareerSection, { type: K }>

export interface CareerSiteContent {
  theme: CareerTheme
  sections: CareerSection[]
}

// ─────────────────────────────────────────────
// Limits — mirrored by the Zod schemas on the server.
// ─────────────────────────────────────────────

export const CAREER_LIMITS = {
  maxSections: 14,
  maxItems: 8,
  maxGalleryImages: 8,
  maxStats: 6,
  maxTestimonials: 6,
  maxAssets: 60,
  title: 120,
  intro: 400,
  short: 200,
  body: 6000,
  quote: 600,
  statValue: 24,
  cta: 40,
  videoUrl: 500,
  /**
   * Alt text. Generous enough for a real description of a photo, short enough
   * that it stays alt text — anything longer belongs in the page body, which
   * a screen reader can navigate, rather than in an attribute it must read
   * straight through.
   */
  alt: 250,
} as const

export const CAREER_SECTION_META: Record<CareerSectionType, {
  label: string
  description: string
  /** Fixed sections cannot be removed; the hero is also pinned to the top. */
  fixed?: boolean
  /** Only one instance allowed. */
  single?: boolean
  /** Which builder may use this type. Omitted means both. */
  scope?: CareerSectionScope
}> = {
  hero: { label: 'Hero', description: 'Headline, intro and a call to action above the fold.', fixed: true, single: true, scope: 'career' },
  about: { label: 'About us', description: 'Your story in your own words, with an optional photo.' },
  values: { label: 'Values', description: 'What you stand for, as a grid of principles.' },
  stats: { label: 'Numbers', description: 'A row of headline figures: people, offices, founded.' },
  perks: { label: 'Benefits', description: 'Perks and benefits, each with an icon.' },
  gallery: { label: 'Gallery', description: 'Photos of the team, the office, the work.' },
  video: { label: 'Video', description: 'Embed a YouTube or Vimeo video: a team story, an office tour, a day in the life.' },
  testimonials: { label: 'Team voices', description: 'Quotes from the people who already work with you.' },
  jobs: { label: 'Open roles', description: 'Your live openings, pulled automatically.', fixed: true, single: true, scope: 'career' },
  departments: { label: 'Departments', description: 'The teams that are hiring, each linking into the roles list. Built from the departments on your open roles.', single: true, scope: 'career' },
  open_application: { label: 'Open application', description: 'Invite people to apply when nothing posted fits them. Needs an open application set up in Settings.', single: true, scope: 'career' },
  team: { label: 'Meet the team', description: 'Your colleagues, from their own profiles. Each one links to a personal page.', single: true, scope: 'career' },
  cta: { label: 'Call to action', description: 'A closing prompt with a button.' },
  description: { label: 'Job description', description: 'The role\'s own description, as written in the job editor.', fixed: true, single: true, scope: 'job' },
  company: { label: 'About the company', description: 'Your career page\'s company story, kept in step automatically.', single: true, scope: 'job' },
  form: { label: 'Application form', description: 'The fields and questions candidates fill in. Always last.', fixed: true, single: true, scope: 'job' },
}

/** Section types a given builder may add. */
export function sectionTypesForScope(scope: 'career' | 'job'): CareerSectionType[] {
  return CAREER_SECTION_TYPES.filter((t) => {
    const s = CAREER_SECTION_META[t].scope ?? 'both'
    return s === 'both' || s === scope
  })
}

// ─────────────────────────────────────────────
// Factories
// ─────────────────────────────────────────────

export function createId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().slice(0, 8)
  }
  return Math.random().toString(36).slice(2, 10)
}

export function createSection<K extends CareerSectionType>(type: K, orgName = 'our company'): CareerSectionOf<K> {
  const base = { id: createId(), visible: true }
  const name = orgName || 'our company'
  const data = ((): CareerSectionDataMap[K] => {
    switch (type) {
      case 'hero':
        return {
          headline: `Build what's next at ${name}`,
          subheadline: 'We are a team of curious people solving problems that matter. Come do the best work of your career with us.',
          ctaLabel: 'View open roles',
          layout: 'cover',
          overlay: 45,
          showLogo: false,
        } satisfies HeroData as CareerSectionDataMap[K]
      case 'about':
        return {
          title: `About ${name}`,
          body: 'Tell candidates who you are, what you make, and why it matters.\n\nA few short paragraphs work best. Use **bold** for emphasis and bullet lists for structure.',
          imageAssetId: null,
          imagePosition: 'right',
          align: 'left',
        } satisfies AboutData as CareerSectionDataMap[K]
      case 'values':
        return {
          title: 'What we value',
          intro: 'The principles that shape how we work, hire, and grow.',
          items: [
            { id: createId(), icon: 'target', title: 'Ownership', text: 'We take responsibility for outcomes, not just tasks.' },
            { id: createId(), icon: 'users', title: 'Collaboration', text: 'The best ideas come from working openly across teams.' },
            { id: createId(), icon: 'lightbulb', title: 'Curiosity', text: 'We ask why, learn fast, and share what we find.' },
          ],
        } satisfies ValuesData as CareerSectionDataMap[K]
      case 'stats':
        return {
          title: '',
          intro: '',
          items: [
            { id: createId(), value: '120+', label: 'Colleagues' },
            { id: createId(), value: '4', label: 'Offices' },
            { id: createId(), value: '2015', label: 'Founded' },
          ],
        } satisfies StatsData as CareerSectionDataMap[K]
      case 'perks':
        return {
          title: 'Benefits',
          intro: 'We look after the people who look after our customers.',
          items: [
            { id: createId(), icon: 'home', title: 'Flexible work', text: 'Hybrid by default, with the tools to do great work anywhere.' },
            { id: createId(), icon: 'graduation-cap', title: 'Learning budget', text: 'An annual budget for courses, books, and conferences.' },
            { id: createId(), icon: 'stethoscope', title: 'Health & wellbeing', text: 'Comprehensive health coverage and wellbeing support.' },
            { id: createId(), icon: 'sun', title: 'Time off', text: 'Generous paid leave, plus your birthday off.' },
          ],
        } satisfies PerksData as CareerSectionDataMap[K]
      case 'gallery':
        return {
          title: 'Life at ' + name,
          intro: '',
          imageAssetIds: [] as string[],
        } satisfies GalleryData as CareerSectionDataMap[K]
      case 'video':
        return {
          title: 'See us in action',
          intro: 'A short look at the people, the place and the work.',
          url: '',
          caption: '',
          layout: 'wide',
        } satisfies VideoData as CareerSectionDataMap[K]
      case 'testimonials':
        return {
          title: 'Hear from the team',
          intro: '',
          items: [
            { id: createId(), quote: 'I joined for the product and stayed for the people. Every week I learn something from someone on another team.', name: 'Alex Morgan', role: 'Product Engineer', imageAssetId: null },
          ],
        } satisfies TestimonialsData as CareerSectionDataMap[K]
      case 'jobs':
        return {
          title: 'Open roles',
          intro: 'Find the role where you can do your best work.',
          groupBy: 'none',
        } satisfies JobsData as CareerSectionDataMap[K]
      case 'departments':
        return {
          title: 'Teams that are hiring',
          intro: 'Find the part of the company where you would do your best work.',
          showCounts: true,
        } satisfies DepartmentsData as CareerSectionDataMap[K]
      case 'open_application':
        return {
          title: 'No role that fits?',
          text: `We are always interested in good people. Tell us what you do and leave your CV — when we open a role that matches, you hear from us first.`,
          buttonLabel: 'Send an open application',
        } satisfies OpenApplicationData as CareerSectionDataMap[K]
      case 'team':
        return {
          title: 'Meet the team',
          intro: 'The people you would be working with.',
        } satisfies TeamData as CareerSectionDataMap[K]
      case 'cta':
        return {
          title: "Don't see the right role?",
          text: 'We are always keen to meet talented people. Tell us what you would bring.',
          buttonLabel: 'Get in touch',
          buttonHref: '#jobs',
        } satisfies CtaData as CareerSectionDataMap[K]
      case 'description':
        return {
          title: '',
        } satisfies JobDescriptionData as CareerSectionDataMap[K]
      case 'company':
        return {
          title: '',
        } satisfies JobCompanyData as CareerSectionDataMap[K]
      case 'form':
        return {
          eyebrow: '',
          title: '',
          intro: '',
          buttonLabel: '',
        } satisfies JobFormData as CareerSectionDataMap[K]
    }
  })()
  return { ...base, type, data } as CareerSectionOf<K>
}

// ─────────────────────────────────────────────
// Templates — starting points for the builder.
// ─────────────────────────────────────────────

export const CAREER_TEMPLATES = ['corporate', 'startup', 'minimal'] as const
export type CareerTemplateId = (typeof CAREER_TEMPLATES)[number]

/**
 * Every template carries the open-application block directly under the roles
 * list. It renders nothing until the org has an open application taking
 * applications (see CareerSiteOpenApplication.vue), so a page built from a
 * template before the feature is switched on loses nothing — and the moment it
 * is switched on, the page already has its second door without a trip to the
 * builder.
 */
export const CAREER_TEMPLATE_META: Record<CareerTemplateId, { label: string; description: string; sections: CareerSectionType[] }> = {
  corporate: {
    label: 'Corporate',
    description: 'Departments and roles up front, then the full employer-branding page: story, values, numbers, benefits and team voices.',
    sections: ['hero', 'departments', 'jobs', 'open_application', 'about', 'stats', 'values', 'perks', 'testimonials', 'team', 'cta'],
  },
  startup: {
    label: 'Startup',
    description: 'Open roles first, then the mission, the team and the perks.',
    sections: ['hero', 'jobs', 'open_application', 'about', 'values', 'gallery', 'team', 'perks', 'cta'],
  },
  minimal: {
    label: 'Minimal',
    description: 'The roles and a short intro. Nothing between candidates and the apply button.',
    sections: ['hero', 'jobs', 'open_application', 'about'],
  },
}

export function buildTemplate(template: CareerTemplateId, orgName: string, theme?: Partial<CareerTheme>): CareerSiteContent {
  const presetByTemplate: Record<CareerTemplateId, CareerThemePreset> = {
    corporate: 'corporate',
    startup: 'bold',
    minimal: 'minimal',
  }
  return {
    theme: { ...DEFAULT_CAREER_THEME, preset: presetByTemplate[template], ...theme },
    sections: CAREER_TEMPLATE_META[template].sections.map((t) => createSection(t, orgName)),
  }
}

// ─────────────────────────────────────────────
// Departments — shared by the roles list and the departments directory.
// ─────────────────────────────────────────────

/** The only thing either block needs to know about a role. */
export interface CareerDepartmentRole {
  /** The modelled department, when the role is on one. */
  departmentId?: string | null
  /** Its name. Roles from before departments existed carry only this. */
  department?: string | null
}

export interface CareerDepartmentGroup<T> {
  /**
   * Stable identity for the group: the department row id when the role is on
   * a modelled department, otherwise the department name as typed. Two rows
   * that happen to share a name under different parents stay separate groups.
   */
  key: string
  /** What to print. Null for the group of roles with no department at all. */
  name: string | null
  /** The `id` the roles list puts on this group, for the directory to link to. */
  anchor: string
  roles: T[]
}

/**
 * The DOM id of a department's group in the roles list. Derived from the key
 * so the directory can link to a group without the two blocks having to pass
 * ids to each other.
 */
export function careerDepartmentAnchor(key: string): string {
  const slug = key.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  return `dept-${slug || 'other'}`
}

/**
 * Fold a list of roles into department groups.
 *
 * Both the directory and the grouped roles list go through this, so the two
 * cannot disagree about which departments are hiring or how many roles each
 * has. Ordering is by open-role count, then name — the org tree is not part of
 * the payload, and a career page is read as "where is the hiring happening",
 * not as an org chart. Roles with no department land in a trailing group with
 * a null name; the renderers title it.
 */
export function groupRolesByDepartment<T extends CareerDepartmentRole>(roles: T[]): CareerDepartmentGroup<T>[] {
  const groups = new Map<string, CareerDepartmentGroup<T>>()
  const unassigned: T[] = []

  for (const role of roles) {
    const name = role.department?.trim() || null
    const key = role.departmentId?.trim() || name
    if (!key || !name) {
      unassigned.push(role)
      continue
    }
    const existing = groups.get(key)
    if (existing) existing.roles.push(role)
    else groups.set(key, { key, name, anchor: careerDepartmentAnchor(key), roles: [role] })
  }

  const ordered = [...groups.values()].sort((a, b) =>
    b.roles.length - a.roles.length || (a.name ?? '').localeCompare(b.name ?? ''))

  if (unassigned.length) {
    ordered.push({ key: '', name: null, anchor: careerDepartmentAnchor(''), roles: unassigned })
  }
  return ordered
}

// ─────────────────────────────────────────────
// Legacy fallback — orgs that never published from the builder.
// ─────────────────────────────────────────────

export interface LegacyCareerFields {
  headline: string | null
  description: string | null
  accentColor: string | null
  orgName: string
  /**
   * Whether the org has an open application taking applications. When it
   * does, the derived page carries the open-application block under the roles
   * list, so an org that never opened the builder still gets the button its
   * open application depends on. Omitted means no.
   */
  hasOpenApplication?: boolean
  /**
   * Whether at least one member has a visible profile. When so, the derived
   * page carries the team block, so people who fill in a profile show up on
   * the career page without anyone having to open the builder — which is the
   * whole point of a default page. Omitted means no.
   */
  hasTeam?: boolean
}

/** Turn the pre-builder columns into an equivalent hero + jobs page. */
export function buildLegacyContent(legacy: LegacyCareerFields): CareerSiteContent {
  const hero = createSection('hero', legacy.orgName)
  hero.id = 'hero'
  hero.data.headline = legacy.headline?.trim() || `Open roles at ${legacy.orgName || 'our company'}`
  hero.data.subheadline = legacy.description?.trim() || ''
  hero.data.layout = 'cover'

  const jobs = createSection('jobs', legacy.orgName)
  jobs.id = 'jobs'
  jobs.data.intro = ''

  const sections: CareerSection[] = [hero, jobs]
  if (legacy.hasOpenApplication) {
    const open = createSection('open_application', legacy.orgName)
    open.id = 'open_application'
    sections.push(open)
  }
  if (legacy.hasTeam) {
    const team = createSection('team', legacy.orgName)
    team.id = 'team'
    sections.push(team)
  }

  return {
    theme: { ...DEFAULT_CAREER_THEME, accentColor: legacy.accentColor ?? null },
    sections,
  }
}

/**
 * Add the open-application block to a section list that has none, directly
 * under the roles list. Returns the input untouched when the block is already
 * there — visible or hidden. A hidden one is a recruiter's decision to keep it
 * off the page, and switching the open application on again must not undo it.
 *
 * This is what runs against an org's published page and its draft when it
 * sets an open application up, so the button exists the moment the form does.
 */
export function withOpenApplicationSection(sections: CareerSection[], orgName: string): CareerSection[] {
  if (sections.some((s) => s.type === 'open_application')) return sections
  // A page already at the section cap keeps its content; the recruiter can
  // make room in the builder. Silently dropping their last section is worse.
  if (sections.length >= CAREER_LIMITS.maxSections) return sections
  const block = createSection('open_application', orgName)
  const jobsIndex = sections.findIndex((s) => s.type === 'jobs')
  const at = jobsIndex === -1 ? sections.length : jobsIndex + 1
  return [...sections.slice(0, at), block, ...sections.slice(at)]
}

/**
 * Resolve the content to render: published builder content when it exists,
 * otherwise the legacy-derived page.
 */
export function resolvePublishedContent(
  published: { theme: CareerTheme | null; sections: CareerSection[] | null },
  legacy: LegacyCareerFields,
): CareerSiteContent {
  if (published.sections && published.sections.length) {
    return {
      theme: { ...DEFAULT_CAREER_THEME, ...(published.theme ?? {}) },
      sections: published.sections,
    }
  }
  return buildLegacyContent(legacy)
}

/**
 * The headline/description/accent that older consumers (SEO meta, the job
 * page header, feeds) read from the flat columns, derived from the builder
 * content so both stay in step after a publish.
 */
export function deriveLegacyFields(content: CareerSiteContent): {
  headline: string | null
  description: string | null
  accentColor: string | null
} {
  const hero = content.sections.find((s): s is CareerSectionOf<'hero'> => s.type === 'hero')
  return {
    headline: hero?.data.headline.trim() || null,
    description: hero?.data.subheadline.trim() || null,
    accentColor: content.theme.accentColor?.trim() || null,
  }
}

// ─────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────

function sortKeysDeep(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeysDeep)
  if (value && typeof value === 'object') {
    const source = value as Record<string, unknown>
    const out: Record<string, unknown> = {}
    for (const key of Object.keys(source).sort()) out[key] = sortKeysDeep(source[key])
    return out
  }
  return value
}

/**
 * Key-order-independent signature of builder content, used to tell "there are
 * unpublished changes" from "this is what is live". Plain `JSON.stringify` is
 * not usable here: the content round-trips through a Postgres `jsonb` column,
 * which re-orders object keys, so content read back after a publish never
 * stringifies the same as the in-memory copy that produced it. Array order is
 * meaningful (sections, items) and is preserved.
 */
export function careerContentSignature(content: CareerSiteContent): string {
  return JSON.stringify(sortKeysDeep({ theme: content.theme, sections: content.sections }))
}

/** Every media-library asset id a section set references. */
export function collectAssetIds(sections: CareerSection[]): string[] {
  const ids = new Set<string>()
  for (const s of sections) {
    switch (s.type) {
      case 'about':
        if (s.data.imageAssetId) ids.add(s.data.imageAssetId)
        break
      case 'gallery':
        for (const id of s.data.imageAssetIds) ids.add(id)
        break
      case 'testimonials':
        for (const item of s.data.items) if (item.imageAssetId) ids.add(item.imageAssetId)
        break
      default:
        break
    }
  }
  return [...ids]
}

/**
 * Structural rules the builder enforces: hero first, one hero, one jobs. Also
 * backfills fields added after a section was first saved — stored JSON from
 * before the change lacks them, and the editor binds to them directly.
 */
export function normalizeSections(input: CareerSection[]): CareerSection[] {
  // Job-page anchors have no meaning here; drop anything that leaked across.
  const sections = input.filter((s) => (CAREER_SECTION_META[s.type].scope ?? 'both') !== 'job')
  for (const s of sections) {
    if ((s.type === 'stats' || s.type === 'testimonials') && typeof s.data.intro !== 'string') {
      s.data.intro = ''
    }
    if (s.type === 'about' && s.data.align !== 'center') {
      s.data.align = 'left'
    }
    // Pages published before the roles list could group rendered one flat
    // list; that is what `none` means, so a missing field keeps them as they
    // were rather than silently rearranging a live page.
    if (s.type === 'jobs' && !(JOBS_GROUP_BY as readonly string[]).includes(s.data.groupBy)) {
      s.data.groupBy = 'none'
    }
    if (s.type === 'departments' && typeof s.data.showCounts !== 'boolean') {
      s.data.showCounts = true
    }
  }
  const heroes = sections.filter((s) => s.type === 'hero')
  const rest = sections.filter((s) => s.type !== 'hero')
  const hero = heroes[0] ?? createSection('hero')
  let jobsSeen = false
  const deduped = rest.filter((s) => {
    if (s.type !== 'jobs') return true
    if (jobsSeen) return false
    jobsSeen = true
    return true
  })
  if (!jobsSeen) deduped.unshift(createSection('jobs'))
  return [hero, ...deduped].slice(0, CAREER_LIMITS.maxSections)
}

// ─────────────────────────────────────────────
// Video embeds
// ─────────────────────────────────────────────

export const CAREER_VIDEO_PROVIDERS = ['youtube', 'vimeo'] as const
export type CareerVideoProvider = (typeof CAREER_VIDEO_PROVIDERS)[number]

export interface CareerVideoEmbed {
  provider: CareerVideoProvider
  id: string
  /** The privacy-friendly player URL to put in the iframe. */
  embedUrl: string
  /** CSS aspect ratio; YouTube Shorts are portrait, everything else 16:9. */
  aspect: '16 / 9' | '9 / 16'
}

/** Hosts whose player pages are allowed in the iframe. Mirrored by the CSP `frame-src`. */
export const CAREER_VIDEO_EMBED_ORIGINS = ['https://www.youtube-nocookie.com', 'https://player.vimeo.com'] as const

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/
const VIMEO_ID = /^\d{6,12}$/
const VIMEO_HASH = /^[a-f0-9]{6,20}$/i

/**
 * Turn the URL an org pastes into a safe embed. Only YouTube and Vimeo page
 * or player URLs are accepted; ids are validated against a strict shape so the
 * iframe src is built from known-good pieces, never from the raw input.
 *
 * Returns null for anything else, including javascript:, http: and unknown hosts.
 */
export function parseCareerVideoUrl(input: string): CareerVideoEmbed | null {
  const raw = input.trim()
  if (!raw) return null
  let url: URL
  try {
    url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  const host = url.hostname.toLowerCase().replace(/^www\.|^m\./, '')
  const parts = url.pathname.split('/').filter(Boolean)

  const youtube = (id: string | null | undefined, portrait = false): CareerVideoEmbed | null => {
    if (!id || !YOUTUBE_ID.test(id)) return null
    return {
      provider: 'youtube',
      id,
      embedUrl: `https://www.youtube-nocookie.com/embed/${id}?rel=0&modestbranding=1`,
      aspect: portrait ? '9 / 16' : '16 / 9',
    }
  }
  const vimeo = (id: string | null | undefined, hash?: string | null): CareerVideoEmbed | null => {
    if (!id || !VIMEO_ID.test(id)) return null
    const h = hash && VIMEO_HASH.test(hash) ? `&h=${hash}` : ''
    return {
      provider: 'vimeo',
      id,
      embedUrl: `https://player.vimeo.com/video/${id}?dnt=1&title=0&byline=0&portrait=0${h}`,
      aspect: '16 / 9',
    }
  }

  if (host === 'youtu.be') return youtube(parts[0])
  if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (parts[0] === 'watch') return youtube(url.searchParams.get('v'))
    if (parts[0] === 'shorts') return youtube(parts[1], true)
    if (parts[0] === 'embed' || parts[0] === 'live' || parts[0] === 'v') return youtube(parts[1])
    return null
  }
  if (host === 'vimeo.com') {
    // vimeo.com/123456789, vimeo.com/123456789/abcdef12 (unlisted), vimeo.com/channels/x/123456789
    const idIndex = parts.findIndex((p) => VIMEO_ID.test(p))
    if (idIndex < 0) return null
    return vimeo(parts[idIndex], parts[idIndex + 1] ?? url.searchParams.get('h'))
  }
  if (host === 'player.vimeo.com') {
    if (parts[0] !== 'video') return null
    return vimeo(parts[1], url.searchParams.get('h'))
  }
  return null
}

/** Empty (nothing chosen yet) or a URL `parseCareerVideoUrl` understands. */
export function isSafeVideoUrl(url: string): boolean {
  return url.trim() === '' || parseCareerVideoUrl(url) !== null
}

export function isSafeCtaHref(href: string): boolean {
  const v = href.trim()
  if (v === '#jobs') return true
  if (/^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/i.test(v)) return true
  return /^https:\/\/[^\s]+$/i.test(v)
}

// ─────────────────────────────────────────────
// Color helpers — used by the renderer and the builder's swatches.
// ─────────────────────────────────────────────

export function normalizeHex(hex: string): string {
  const h = hex.replace('#', '').trim()
  return h.length === 3 ? h.split('').map((c) => c + c).join('') : h
}

export function hexToRgb(hex: string): [number, number, number] {
  const h = normalizeHex(hex)
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]
}

/** WCAG relative luminance, 0–1. */
export function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((c) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** White or near-black, whichever contrasts better with the given color. */
export function contrastForeground(hex: string): string {
  return relativeLuminance(hex) > 0.42 ? '#111111' : '#ffffff'
}
