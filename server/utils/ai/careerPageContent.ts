import { z } from 'zod'
import {
  CAREER_ICON_NAMES,
  CAREER_LIMITS,
  DEFAULT_CAREER_THEME,
  createId,
  createSection,
  type CareerSection,
  type CareerSiteContent,
  type CareerTheme,
} from '../../../shared/career-site'
import { generateStructuredOutput, type ProviderConfig } from './provider'

/**
 * Write a career page from a job ad the company already published.
 *
 * The builder starts empty, and an empty builder is where career pages die:
 * choosing a template is easy, writing eight sections of employer-branding copy
 * from nothing is not. But the org has already written about itself — every
 * Norwegian job ad carries an "Om oss" section, what the team does, where they
 * sit, sometimes the benefits — so the fastest first draft is the ad they
 * already published. `POST /api/career-page/generate` reads it with the same
 * FINN importer the create-job wizard uses and hands the description here.
 *
 * Two things this deliberately does not do:
 *
 * - **Invent.** A career page with a made-up founding year or a benefit the
 *   company does not offer is worse than no page: it is a promise to a
 *   candidate. Sections the ad cannot support come back empty and are dropped,
 *   which is why every list here may be empty and every string may be blank.
 * - **Emit sections directly.** The model writes copy; `buildCareerPage` puts
 *   it into real sections with generated ids and clamped lengths, so what comes
 *   back always satisfies `careerSiteContentSchema` — the model cannot produce
 *   two heroes, a duplicate id, or a body past the column's limit.
 */

const iconItem = z.object({
  icon: z.enum(CAREER_ICON_NAMES).describe('The icon name from the list that best fits this item'),
  title: z.string().max(300).describe('Two to four words'),
  text: z.string().max(600).describe('One or two sentences'),
})

export const generatedCareerPageSchema = z.object({
  hero: z.object({
    headline: z.string().max(300).describe('The line above the fold. Under 70 characters, about the company as a place to work — not about the one open role'),
    subheadline: z.string().max(600).describe('One or two sentences under the headline'),
    ctaLabel: z.string().max(60).describe('Button label leading to the open roles, e.g. "See open roles". Under 30 characters'),
  }),
  about: z.object({
    title: z.string().max(200).describe('Heading for the company story, e.g. "About <company>"'),
    body: z.string().max(4000).describe('Two to four short markdown paragraphs about who the company is and what it does. Empty string if the ad says nothing about the company itself'),
  }),
  values: z.object({
    title: z.string().max(200),
    intro: z.string().max(600),
    items: z.array(iconItem).max(CAREER_LIMITS.maxItems).describe('How this company works and what it stands for, only where the ad says so. Empty array if it does not'),
  }),
  perks: z.object({
    title: z.string().max(200),
    intro: z.string().max(600),
    items: z.array(iconItem).max(CAREER_LIMITS.maxItems).describe('Benefits the ad actually states — pension, insurance, flexible hours, training budget. Empty array if the ad states none'),
  }),
  stats: z.object({
    items: z.array(z.object({
      value: z.string().max(60).describe('The figure itself, e.g. "120+", "1998", "4"'),
      label: z.string().max(200).describe('What the figure counts, two or three words'),
    })).max(CAREER_LIMITS.maxStats).describe('Only figures the ad states outright: headcount, offices, year founded. Empty array otherwise — never estimate a number'),
  }),
  jobs: z.object({
    title: z.string().max(200).describe('Heading above the list of open roles'),
    intro: z.string().max(600).describe('One sentence introducing the openings'),
  }),
  cta: z.object({
    title: z.string().max(200).describe('Closing prompt for visitors who found no fitting role'),
    text: z.string().max(600),
    buttonLabel: z.string().max(60).describe('Under 30 characters'),
  }),
})

export type GeneratedCareerPage = z.infer<typeof generatedCareerPageSchema>

export interface CareerPageGenerationInput {
  /** The company the page belongs to — the workspace name, not the ad's advertiser. */
  organizationName: string
  /** The ad's own company name, when it differs from the workspace's. */
  adCompanyName: string | null
  /** The role the ad is for. Context only: the page is not about this role. */
  jobTitle: string
  /** The ad body, as markdown. The only source of facts. */
  jobDescription: string
  /** Where the role sits, when the ad says. */
  location: string | null
}

const SYSTEM = `You write the copy for a company's public career page — the page candidates land on before they look at any single job.

Your source is one job ad that company published. The ad is about one role; the page is about the company as an employer, and is read by people the open role is wrong for.

Rules:
- Use only what the ad tells you about the company. Never invent headcount, founding year, offices, funding, benefits, customers or awards.
- Leave a section empty when the ad does not support it: empty string for text, empty array for items. An empty section is dropped from the page. An invented one is something the recruiter has to notice and delete.
- The "stats" section is for figures the ad states outright. If it states none, return an empty array. Never estimate or round a number into existence.
- Write as the company, in first person plural ("we", "our team").
- Plain, concrete, specific language. No hype, no "rockstar"/"ninja", no rhetorical questions, no empty superlatives.
- Do not describe the single open role, its requirements or its deadline. The page lists roles automatically; "jobs.intro" is one sentence introducing that list.
- Write every field in the language the ad is written in — a Norwegian ad gives a Norwegian career page. Keep the company name, product names and technology names exactly as the ad writes them.
- Keep to the stated lengths. Headlines are short; a career page hero is one line, not a paragraph.`

export async function generateCareerPageContent(
  config: ProviderConfig,
  input: CareerPageGenerationInput,
): Promise<{ page: GeneratedCareerPage, usage: { promptTokens: number, completionTokens: number } }> {
  const facts = [
    `Company: ${input.adCompanyName || input.organizationName}`,
    input.adCompanyName && input.adCompanyName !== input.organizationName
      ? `The workspace this page belongs to is called "${input.organizationName}" — use that name if the two disagree.`
      : null,
    `The ad is for: ${input.jobTitle}`,
    input.location ? `Location: ${input.location}` : null,
    `\nThe job ad:\n${input.jobDescription.slice(0, 12_000)}`,
  ].filter(Boolean).join('\n')

  const result = await generateStructuredOutput(config, {
    system: SYSTEM,
    prompt: facts,
    schema: generatedCareerPageSchema,
    schemaName: 'CareerPageContent',
    schemaDescription: 'Employer-branding copy for a company career page, drawn from one of its job ads',
  })

  return { page: result.object, usage: result.usage }
}

/** Trim to a column's limit on a word boundary rather than mid-word. */
function clamp(value: string, max: number): string {
  const text = value.trim()
  if (text.length <= max) return text
  const cut = text.slice(0, max)
  const lastSpace = cut.lastIndexOf(' ')
  return (lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).trimEnd()
}

/**
 * Turn generated copy into builder content.
 *
 * Sections the model left empty are dropped, so a thin ad produces a short
 * honest page rather than a full one with placeholder text. The hero and the
 * roles list are always present — `careerSiteContentSchema` requires exactly
 * one of each, and the hero is the one section a blank ad can still fill from
 * the org's own name.
 */
export function buildCareerPage(
  generated: GeneratedCareerPage,
  options: { orgName: string, theme?: Partial<CareerTheme> },
): CareerSiteContent {
  const orgName = options.orgName || 'our company'
  const sections: CareerSection[] = []

  const hero = createSection('hero', orgName)
  if (generated.hero.headline.trim()) hero.data.headline = clamp(generated.hero.headline, 140)
  hero.data.subheadline = clamp(generated.hero.subheadline, CAREER_LIMITS.intro)
  if (generated.hero.ctaLabel.trim()) hero.data.ctaLabel = clamp(generated.hero.ctaLabel, CAREER_LIMITS.cta)
  sections.push(hero)

  if (generated.about.body.trim()) {
    const about = createSection('about', orgName)
    about.data.title = clamp(generated.about.title, CAREER_LIMITS.title)
    about.data.body = clamp(generated.about.body, CAREER_LIMITS.body)
    sections.push(about)
  }

  if (generated.stats.items.length) {
    const stats = createSection('stats', orgName)
    stats.data.title = ''
    stats.data.intro = ''
    stats.data.items = generated.stats.items.map((item) => ({
      id: createId(),
      value: clamp(item.value, CAREER_LIMITS.statValue),
      label: clamp(item.label, CAREER_LIMITS.short),
    }))
    sections.push(stats)
  }

  for (const type of ['values', 'perks'] as const) {
    const source = generated[type]
    if (!source.items.length) continue
    const section = createSection(type, orgName)
    section.data.title = clamp(source.title, CAREER_LIMITS.title)
    section.data.intro = clamp(source.intro, CAREER_LIMITS.intro)
    section.data.items = source.items.map((item) => ({
      id: createId(),
      icon: item.icon,
      title: clamp(item.title, CAREER_LIMITS.short),
      text: clamp(item.text, CAREER_LIMITS.intro),
    }))
    sections.push(section)
  }

  const jobs = createSection('jobs', orgName)
  if (generated.jobs.title.trim()) jobs.data.title = clamp(generated.jobs.title, CAREER_LIMITS.title)
  jobs.data.intro = clamp(generated.jobs.intro, CAREER_LIMITS.intro)
  sections.push(jobs)

  if (generated.cta.title.trim() || generated.cta.text.trim()) {
    const cta = createSection('cta', orgName)
    cta.data.title = clamp(generated.cta.title, CAREER_LIMITS.title) || cta.data.title
    cta.data.text = clamp(generated.cta.text, CAREER_LIMITS.intro)
    if (generated.cta.buttonLabel.trim()) cta.data.buttonLabel = clamp(generated.cta.buttonLabel, CAREER_LIMITS.cta)
    // The generated button always points at the roles on this page: the model
    // has no URL to offer, and an empty href would fail validation.
    cta.data.buttonHref = '#jobs'
    sections.push(cta)
  }

  return {
    theme: { ...DEFAULT_CAREER_THEME, ...options.theme },
    sections: sections.slice(0, CAREER_LIMITS.maxSections),
  }
}
