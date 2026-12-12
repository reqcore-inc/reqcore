/**
 * ─────────────────────────────────────────────
 * Job classification — single source of truth
 * ─────────────────────────────────────────────
 *
 * Employment types, pay units, visibility levels and the schema.org / feed
 * mappings for them. Imported by both the client and the server so the wizard,
 * the settings page, the validation schemas, the public pages and the job feed
 * can never drift apart on which values exist.
 *
 * The English labels here are the dashboard's. Candidate-facing pages go
 * through i18n (`career.type.*`) so they can be translated; the keys match the
 * values below one-to-one.
 */

// ─── Employment type ─────────────────────────────────────────────

/**
 * Wider than the classic four on purpose. A shop hiring for the summer, a
 * clinic covering shifts, a builder taking on an apprentice and a charity
 * looking for volunteers are all real hiring, and forcing them into "part
 * time" mislabels the role on every board it reaches. Google for Jobs and
 * the aggregators accept every one of these as a distinct employment type.
 */
export const JOB_TYPES = [
  'full_time',
  'part_time',
  'temporary',
  'seasonal',
  'contract',
  'freelance',
  'internship',
  'apprenticeship',
  'per_diem',
  'volunteer',
] as const

export type JobType = typeof JOB_TYPES[number]

export const JOB_TYPE_LABELS: Record<JobType, string> = {
  full_time: 'Full-time',
  part_time: 'Part-time',
  temporary: 'Temporary',
  seasonal: 'Seasonal',
  contract: 'Contract',
  freelance: 'Freelance',
  internship: 'Internship',
  apprenticeship: 'Apprenticeship',
  per_diem: 'Per diem / on call',
  volunteer: 'Volunteer',
}

export const JOB_TYPE_OPTIONS = JOB_TYPES.map(value => ({ value, label: JOB_TYPE_LABELS[value] }))

/**
 * schema.org `employmentType` values Google for Jobs reads. A freelancer is a
 * contractor to Google; an apprentice is an intern; a seasonal hire is
 * temporary. Nothing here maps to OTHER, which Google treats as "unknown".
 */
export const SCHEMA_ORG_EMPLOYMENT_TYPE: Record<JobType, string> = {
  full_time: 'FULL_TIME',
  part_time: 'PART_TIME',
  temporary: 'TEMPORARY',
  seasonal: 'TEMPORARY',
  contract: 'CONTRACTOR',
  freelance: 'CONTRACTOR',
  internship: 'INTERN',
  apprenticeship: 'INTERN',
  per_diem: 'PER_DIEM',
  volunteer: 'VOLUNTEER',
}

export function schemaOrgEmploymentType(type: string): string {
  return (SCHEMA_ORG_EMPLOYMENT_TYPE as Record<string, string>)[type] ?? 'OTHER'
}

/**
 * The `<jobtype>` vocabulary the XML aggregators share. Narrower than
 * schema.org's: the boards only sort on these five, so the rest fold into the
 * nearest one rather than an unknown string they would drop.
 */
export const FEED_JOB_TYPE: Record<JobType, string> = {
  full_time: 'fulltime',
  part_time: 'parttime',
  temporary: 'temporary',
  seasonal: 'temporary',
  contract: 'contract',
  freelance: 'contract',
  internship: 'internship',
  apprenticeship: 'internship',
  per_diem: 'parttime',
  volunteer: 'parttime',
}

export function feedJobType(type: string): string {
  return (FEED_JOB_TYPE as Record<string, string>)[type] ?? 'fulltime'
}

export function isJobType(value: unknown): value is JobType {
  return typeof value === 'string' && (JOB_TYPES as readonly string[]).includes(value)
}

// ─── Pay unit ────────────────────────────────────────────────────

/**
 * schema.org `unitText` values, which is also what the boards read. Weekly
 * and daily pay are how gig, shift and agency work is actually quoted.
 */
export const SALARY_UNITS = ['YEAR', 'MONTH', 'WEEK', 'DAY', 'HOUR'] as const
export type SalaryUnit = typeof SALARY_UNITS[number]

export const SALARY_UNIT_LABELS: Record<SalaryUnit, string> = {
  YEAR: 'Year',
  MONTH: 'Month',
  WEEK: 'Week',
  DAY: 'Day',
  HOUR: 'Hour',
}

export const SALARY_UNIT_OPTIONS = SALARY_UNITS.map(value => ({ value, label: SALARY_UNIT_LABELS[value] }))

// ─── Experience level ────────────────────────────────────────────

export const EXPERIENCE_LEVELS = ['junior', 'mid', 'senior', 'lead'] as const
export type ExperienceLevel = typeof EXPERIENCE_LEVELS[number]

export const EXPERIENCE_LEVEL_LABELS: Record<ExperienceLevel, string> = {
  junior: 'Junior',
  mid: 'Mid-level',
  senior: 'Senior',
  lead: 'Lead',
}

// ─── Visibility ──────────────────────────────────────────────────

/**
 * Where a live role can be found.
 *
 * `public` is listed everywhere: the career page, the public board, the
 * sitemap and (if distribution is on) the job boards. `unlisted` keeps the
 * apply link working but takes the role off every listing surface and marks
 * the page noindex — for a confidential replacement, an internal-only opening
 * or a role that is only ever sent to hand-picked people.
 *
 * This is independent of `distributeToBoards`: an unlisted role is never fed to
 * the boards regardless of that flag, and a public one may still opt out of
 * them while staying on the career page.
 *
 * `internal` has no public surface at all: no page, no apply link, no feed.
 * It is a pipeline the team fills by hand — from the talent bank, a CV import
 * or a manual entry — for headhunting, an evergreen role or a hire that is not
 * announced yet. Everything inside the dashboard (stages, interviews, scoring,
 * messaging) works exactly as for a public role.
 */
export const JOB_VISIBILITIES = ['public', 'unlisted', 'internal'] as const
export type JobVisibility = typeof JOB_VISIBILITIES[number]

export const JOB_VISIBILITY_LABELS: Record<JobVisibility, string> = {
  public: 'Public',
  unlisted: 'Unlisted (link only)',
  internal: 'Internal (no public page)',
}

/** Whether candidates can reach the role's page and apply link at all. */
export function isJobPubliclyReachable(job: { visibility: JobVisibility | string }): boolean {
  return job.visibility !== 'internal'
}

// ─── Limits ──────────────────────────────────────────────────────

/** A position percentage is a share of a full-time role. */
export const POSITION_PERCENTAGE_MIN = 1
export const POSITION_PERCENTAGE_MAX = 100

/** Enough for a seasonal hiring drive; more than this is a data-entry mistake. */
export const OPENINGS_MIN = 1
export const OPENINGS_MAX = 10_000

/** Departments are free text: every org names theirs differently. */
export const DEPARTMENT_MAX_LENGTH = 120
