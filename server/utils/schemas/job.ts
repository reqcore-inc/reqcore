import { z } from 'zod'
import { createQuestionSchema } from './jobQuestion'
import { createCriterionSchema } from './scoring'
import { isValidPostalCode, normalizePostalCode, POSTAL_CODE_MAX_LENGTH } from '../../../shared/job-location'
import { JOB_PAGE_DESIGNS } from '../../../shared/job-page-design'
import { OPEN_APPLICATION_LIMITS } from '../../../shared/open-application'
import {
  JOB_TYPES, JOB_VISIBILITIES, SALARY_UNITS, EXPERIENCE_LEVELS,
  OPENINGS_MIN, OPENINGS_MAX, POSITION_PERCENTAGE_MIN, POSITION_PERCENTAGE_MAX, DEPARTMENT_MAX_LENGTH,
} from '../../../shared/job-types'

export { JOB_STATUS_TRANSITIONS } from '../../../shared/status-transitions'

/**
 * Which optional candidate data sources the AI analysis reads.
 * A resume is included automatically when present.
 */
/**
 * ISO 3166-1 alpha-2 country code, normalized to uppercase.
 * Job board feeds match on the two-letter code, so "no", "No" and "NO" must all
 * store identically.
 */
export const countryCodeSchema = z
  .string()
  .trim()
  .length(2, 'Use a 2-letter country code')
  .regex(/^[A-Za-z]{2}$/, 'Use a 2-letter country code')
  .transform(value => value.toUpperCase())

/**
 * Optional postal code. Normalized the same way everywhere so the feed and the
 * structured data agree — see `normalizePostalCode` for why the character set
 * is narrow.
 */
export const postalCodeSchema = z
  .string()
  .trim()
  .max(POSTAL_CODE_MAX_LENGTH, `Postal code must be ${POSTAL_CODE_MAX_LENGTH} characters or less`)
  // Empty is how a cleared input arrives; `normalizePostalCode` turns it into
  // the NULL that clearing is supposed to mean.
  .refine(value => !value || isValidPostalCode(value), 'Enter a postal code, not a street address')
  .transform(normalizePostalCode)

/**
 * A calendar date with no time of day, as `YYYY-MM-DD`. A start date is a
 * day, not an instant: storing it as a timestamp would shift it by a day for
 * anyone east or west of the server.
 */
export const calendarDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date in YYYY-MM-DD form')
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00Z`)
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
  }, 'That is not a real date')

export const openingsSchema = z.coerce.number().int()
  .min(OPENINGS_MIN, 'A role hires at least one person')
  .max(OPENINGS_MAX, `Openings cannot exceed ${OPENINGS_MAX}`)

export const positionPercentageSchema = z.coerce.number().int()
  .min(POSITION_PERCENTAGE_MIN, 'A position is at least 1 %')
  .max(POSITION_PERCENTAGE_MAX, 'A position cannot exceed 100 %')

export const analysisContextSchema = z.object({
  coverLetter: z.boolean(),
  screeningAnswers: z.boolean(),
  recruiterNotes: z.boolean(),
})

// ─────────────────────────────────────────────
// Job validation schemas — shared across API routes
// ─────────────────────────────────────────────

/** Schema for creating a new job */
export const createJobSchema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(200),
  description: z.string().trim().max(100_000).optional(),
  location: z.string().trim().max(500).optional(),
  type: z.enum(JOB_TYPES).default('full_time'),
  /** Optional custom slug — if omitted, generated from title */
  slug: z.string().max(80).optional(),
  /** Salary range fields for SEO-rich job postings (Google Jobs) */
  salaryMin: z.coerce.number().int().min(0).nullable().optional(),
  salaryMax: z.coerce.number().int().min(0).nullable().optional(),
  salaryCurrency: z.string().length(3).nullable().optional(),
  salaryUnit: z.enum(SALARY_UNITS).nullable().optional(),
  /** Whether salary is negotiable (hides min/max range on public listing) */
  salaryNegotiable: z.boolean().optional().default(false),
  /** Remote work status: remote, hybrid, or onsite */
  remoteStatus: z.enum(['remote', 'hybrid', 'onsite']).nullable().optional(),
  /** When this job listing expires (required for Google Jobs rich results) */
  validThrough: z.coerce.date().nullable().optional(),
  /** Whether the CV upload is hidden, optional, or required on the form */
  resumeRequirement: z.enum(['hidden', 'optional', 'required']).optional().default('optional'),
  /** Whether phone is hidden, optional, or required on the application form */
  phoneRequirement: z.enum(['hidden', 'optional', 'required']).optional().default('optional'),
  /** Whether the application form asks for a cover letter upload */
  requireCoverLetter: z.boolean().optional().default(false),
  /** Public job/application page layout */
  pageDesign: z.enum(JOB_PAGE_DESIGNS).optional().default('classic'),
  /** Media-library image for the premium hero, chosen in the create wizard. */
  heroAssetId: z.string().uuid().nullable().optional(),
  /** Vertical focal point of the hero photo, 0–100 percent */
  heroPosition: z.number().int().min(0).max(100).optional().default(50),
  /** Whether to automatically run AI scoring when a candidate applies */
  autoScoreOnApply: z.boolean().optional().default(false),
  /** Experience level required for this role */
  experienceLevel: z.enum(EXPERIENCE_LEVELS).nullable().optional(),
  /** Structured location — supplements the free-text `location` display string */
  locationCity: z.string().trim().max(120).nullable().optional(),
  locationRegion: z.string().trim().max(120).nullable().optional(),
  locationCountry: countryCodeSchema.nullable().optional(),
  locationPostalCode: postalCodeSchema.nullable().optional(),
  department: z.string().trim().max(DEPARTMENT_MAX_LENGTH).nullable().optional(),
  /** Department row this role belongs to; the API mirrors its name into `department`. Null clears both. */
  departmentId: z.string().uuid().nullable().optional(),
  /**
   * The open-application area of interest this role belongs to, as one of
   * the labels the org configured. Free text rather than an enum: the list
   * lives in the areas question the recruiter edits, and a role tagged with
   * an area they later renamed should degrade to the keyword fallback rather
   * than fail to save. See shared/open-application.ts.
   */
  areaOfInterest: z.string().trim().max(OPEN_APPLICATION_LIMITS.areaLength).nullable().optional(),
  /** How many people this role is hiring. */
  openings: openingsSchema.optional().default(1),
  /** Share of a full-time position, 1–100. Null when not stated. */
  positionPercentage: positionPercentageSchema.nullable().optional(),
  /** Earliest start as YYYY-MM-DD. Null reads as "as soon as possible". */
  startDate: calendarDateSchema.nullable().optional(),
  /** Where the live role can be found — see shared/job-types.ts. */
  visibility: z.enum(JOB_VISIBILITIES).optional().default('public'),
  /** Whether to syndicate this job to external job boards. Defaults on. */
  distributeToBoards: z.boolean().optional().default(true),
  /**
   * Marks a role created to try the product out. Kept off every public surface
   * — see the column note in the schema. Opt-in only: absent means a real job.
   */
  isTest: z.boolean().optional().default(false),
})

/**
 * Atomic payload used by the create-job wizard. Keeping related records in the
 * same transaction prevents retries from leaving duplicate or partially-built
 * jobs behind.
 */
export const createJobWizardSchema = createJobSchema.extend({
  status: z.enum(['draft', 'open']).optional().default('draft'),
  questions: z.array(createQuestionSchema).max(50).optional().default([]),
  criteria: z.array(createCriterionSchema).max(20).optional().default([]),
}).superRefine((data, ctx) => {
  const criterionKeys = data.criteria.map(criterion => criterion.key)
  if (new Set(criterionKeys).size !== criterionKeys.length) {
    ctx.addIssue({
      code: 'custom',
      message: 'Scoring criterion keys must be unique',
      path: ['criteria'],
    })
  }

  if (data.autoScoreOnApply && data.criteria.length === 0) {
    ctx.addIssue({
      code: 'custom',
      message: 'At least one scoring criterion is required when automatic scoring is enabled',
      path: ['criteria'],
    })
  }
})

/** Schema for updating an existing job (all fields optional, no defaults — PATCH semantics) */
export const updateJobSchema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(200).optional(),
  description: z.string().trim().max(100_000).nullable().optional(),
  location: z.string().trim().max(500).nullable().optional(),
  type: z.enum(JOB_TYPES).optional(),
  slug: z.string().max(80).optional(),
  /** Pass null to explicitly clear a salary field */
  salaryMin: z.coerce.number().int().min(0).nullable().optional(),
  salaryMax: z.coerce.number().int().min(0).nullable().optional(),
  salaryCurrency: z.string().length(3).nullable().optional(),
  salaryUnit: z.enum(SALARY_UNITS).nullable().optional(),
  salaryNegotiable: z.boolean().optional(),
  remoteStatus: z.enum(['remote', 'hybrid', 'onsite']).nullable().optional(),
  /** Pass null to explicitly clear the expiry date */
  validThrough: z.coerce.date().nullable().optional(),
  resumeRequirement: z.enum(['hidden', 'optional', 'required']).optional(),
  phoneRequirement: z.enum(['hidden', 'optional', 'required']).optional(),
  requireCoverLetter: z.boolean().optional(),
  /** Public page layout — see shared/job-page-design.ts */
  pageDesign: z.enum(JOB_PAGE_DESIGNS).optional(),
  /** Media-library image for the premium hero. Pass null to clear it. */
  heroAssetId: z.string().uuid().nullable().optional(),
  /** Vertical focal point of the hero photo, 0–100 percent */
  heroPosition: z.number().int().min(0).max(100).optional(),
  /** Whether to automatically run AI scoring when a candidate applies */
  autoScoreOnApply: z.boolean().optional(),
  /** Which optional candidate data sources the AI analysis reads */
  analysisContext: analysisContextSchema.optional(),
  /** Experience level required for this role */
  experienceLevel: z.enum(EXPERIENCE_LEVELS).nullable().optional(),
  status: z.enum(['draft', 'open', 'closed', 'archived']).optional(),
  /** Structured location — pass null to explicitly clear a part */
  locationCity: z.string().trim().max(120).nullable().optional(),
  locationRegion: z.string().trim().max(120).nullable().optional(),
  locationCountry: countryCodeSchema.nullable().optional(),
  locationPostalCode: postalCodeSchema.nullable().optional(),
  department: z.string().trim().max(DEPARTMENT_MAX_LENGTH).nullable().optional(),
  /** Department row this role belongs to; the API mirrors its name into `department`. Null clears both. */
  departmentId: z.string().uuid().nullable().optional(),
  /**
   * The open-application area of interest this role belongs to, as one of
   * the labels the org configured. Free text rather than an enum: the list
   * lives in the areas question the recruiter edits, and a role tagged with
   * an area they later renamed should degrade to the keyword fallback rather
   * than fail to save. See shared/open-application.ts.
   */
  areaOfInterest: z.string().trim().max(OPEN_APPLICATION_LIMITS.areaLength).nullable().optional(),
  openings: openingsSchema.optional(),
  /** Pass null to clear */
  positionPercentage: positionPercentageSchema.nullable().optional(),
  /** Pass null to clear */
  startDate: calendarDateSchema.nullable().optional(),
  visibility: z.enum(JOB_VISIBILITIES).optional(),
  distributeToBoards: z.boolean().optional(),
})

/** Schema for job list query params */
export const jobQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(['draft', 'open', 'closed', 'archived']).optional(),
})

/** Reusable schema for `:id` route params */
export const idParamSchema = z.object({
  id: z.string().min(1),
})

// Status transition rules are now in shared/status-transitions.ts
// and re-exported above for backward compatibility.
