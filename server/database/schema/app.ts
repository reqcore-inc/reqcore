import type { CandidateMessageKind } from '../../../shared/candidate-messaging'
import {
  pgTable,
  text,
  timestamp,
  integer,
  boolean,
  jsonb,
  pgEnum,
  index,
  uniqueIndex,
  numeric,
  foreignKey,
  date,
  bigint,
} from 'drizzle-orm/pg-core'
import type { AnyPgColumn } from 'drizzle-orm/pg-core'
import { relations, sql } from 'drizzle-orm'
import { invitation, organization, user } from './auth'
import type { CareerTheme, CareerSection, CareerSiteContent, CareerLogoStyle, CareerLogoBackdropStyle } from '../../../shared/career-site'
import type { JobPageDesign } from '../../../shared/job-page-design'
import type { ContentLanguage } from '../../../shared/content-language'
import type { MemberProfileLink } from '../../../shared/member-profile'
import type { CareerDomainStatus, CareerDomainProviderKind, CareerDnsRecord, CareerDomainTlsState } from '../../../shared/career-domain'
import { JOB_TYPES, JOB_VISIBILITIES } from '../../../shared/job-types'
import { JOB_KINDS, OPEN_APPLICATION_DEFAULT_RESPONSE_DAYS } from '../../../shared/open-application'
import { INTERVIEW_BOOKING_DEFAULT_MIN_NOTICE_HOURS } from '../../../shared/interview-booking'
import { SCORECARD_DEFAULT_SCALE_MAX, SCORECARD_RECOMMENDATIONS, SCORECARD_STATUSES } from '../../../shared/scorecards'
import type { ScorecardCriterionSnapshot } from '../../../shared/scorecards'
import {
  AWARD_AGREEMENT_KINDS, AWARD_AGREEMENT_STATUSES, AWARD_PAYMENT_STATUSES, AWARD_REPORT_KINDS,
  AWARD_REPORT_STATUSES, AWARD_STATUSES, WORKSPACE_MODES,
} from '../../../shared/awards'
import type { AwardReportAnswers, AwardReportQuestion, CloseoutChecklistItem } from '../../../shared/awards'

export type { CandidateMessageKind }

// ─────────────────────────────────────────────
// Enums
// ─────────────────────────────────────────────

export const jobStatusEnum = pgEnum('job_status', ['draft', 'open', 'closed', 'archived'])
/** Employment types — the list and its board mappings live in shared/job-types.ts. */
export const jobTypeEnum = pgEnum('job_type', JOB_TYPES)
/** Where a live role can be found — see JOB_VISIBILITIES in shared/job-types.ts. */
export const jobVisibilityEnum = pgEnum('job_visibility', JOB_VISIBILITIES)
/**
 * What a job row is for: a real vacancy, or the organization's always-open
 * speculative application. See shared/open-application.ts.
 */
export const jobKindEnum = pgEnum('job_kind', JOB_KINDS)
/**
 * Semantic type of a pipeline stage. Code branches on this, never on stage keys
 * (other than the three fixed system keys). See shared/pipeline-stages.ts.
 */
export const pipelineStageCategoryEnum = pgEnum('pipeline_stage_category', [
  'new', 'in_progress', 'hired', 'rejected',
])
export const documentTypeEnum = pgEnum('document_type', ['resume', 'cover_letter', 'other'])
export const questionTypeEnum = pgEnum('question_type', [
  'short_text', 'long_text', 'single_select', 'multi_select',
  'number', 'date', 'url', 'checkbox', 'file_upload', 'ranking',
])
export const propertyEntityTypeEnum = pgEnum('property_entity_type', ['candidate', 'application'])
export const propertyTypeEnum = pgEnum('property_type', [
  'text', 'long_text', 'number', 'select', 'multi_select',
  'date', 'checkbox', 'url', 'email', 'person', 'file',
])
export const genderEnum = pgEnum('gender', ['male', 'female', 'other', 'prefer_not_to_say'])
export const experienceLevelEnum = pgEnum('experience_level', ['junior', 'mid', 'senior', 'lead'])
export const nameDisplayFormatEnum = pgEnum('name_display_format', ['first_last', 'last_first'])
export const dateFormatEnum = pgEnum('date_format', ['mdy', 'dmy', 'ymd'])
export const candidateMessageDirectionEnum = pgEnum('candidate_message_direction', ['inbound', 'outbound'])
export const candidateMessageStatusEnum = pgEnum('candidate_message_status', [
  'queued', 'sent', 'delivered', 'delayed', 'bounced', 'failed', 'complained',
])

// ─────────────────────────────────────────────
// ATS Domain Tables — ALL scoped by organizationId
// ─────────────────────────────────────────────

/**
 * Post-signup onboarding survey answers for an account.
 *
 * One row per user. Answers are nullable because each question is skippable.
 * `organizationId` captures the active organization created during onboarding,
 * while `userId` is the durable account link for user-level analysis.
 */
export const onboardingSurveyResponse = pgTable('onboarding_survey_response', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  signupPlan: text('signup_plan'),
  signupBilling: text('signup_billing'),
  companySize: text('company_size'),
  userRole: text('user_role'),
  discoverySource: text('discovery_source'),
  currentHiringProcess: text('current_hiring_process'),
  expectedRoles12m: text('expected_roles_12m'),
  answeredCount: integer('answered_count').notNull().default(0),
  skippedCount: integer('skipped_count').notNull().default(0),
  // Null while the survey is still in progress (partial rows are saved per
  // answer). Set once, when the user reaches the final step — this is the
  // source of truth for "did they finish the survey?".
  completedAt: timestamp('completed_at'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, (t) => ([
  uniqueIndex('onboarding_survey_response_user_id_idx').on(t.userId),
  index('onboarding_survey_response_organization_id_idx').on(t.organizationId),
]))

/**
 * Jobs / Positions within an organization.
 */
export const job = pgTable('job', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  slug: text('slug').notNull().unique(),
  description: text('description'),
  location: text('location'),
  type: jobTypeEnum('type').notNull().default('full_time'),
  status: jobStatusEnum('status').notNull().default('draft'),
  /**
   * Vacancy, or the org's open application ("åpen søknad").
   *
   * An `open_application` row is a job in every internal sense — it has a
   * form, a pipeline, rules, applications and AI runs, which is the entire
   * reason it is modelled as one rather than as a second intake path. What it
   * is not is a vacancy, so it is excluded from every surface that publishes
   * one: the public board, the career page's roles list, the sitemap, the
   * aggregator feed and the JobPosting structured data. See
   * shared/open-application.ts for why each of those matters.
   *
   * One per organization, enforced by the partial unique index below.
   */
  kind: jobKindEnum('kind').notNull().default('role'),
  /**
   * Which open-application area of interest this role belongs to, as one of
   * the labels the org configured on its open application.
   *
   * Only meaningful on a `role`. It is what turns the open application from a
   * mailbox into a channel: when this role publishes, the open applicants who
   * asked about this area are the ones emailed, and they are the ones the
   * talent-bank panel floats to the top. NULL is not a failure — the matcher
   * falls back to reading the area out of the title and department, so an org
   * that never touches this field still gets a usable, if blunter, match.
   */
  areaOfInterest: text('area_of_interest'),
  // ── SEO / Rich Results fields ──
  salaryMin: integer('salary_min'),
  salaryMax: integer('salary_max'),
  salaryCurrency: text('salary_currency'),
  salaryUnit: text('salary_unit'),
  salaryNegotiable: boolean('salary_negotiable').notNull().default(false),
  remoteStatus: text('remote_status'),
  validThrough: timestamp('valid_through'),
  /** Experience level required for this role */
  experienceLevel: experienceLevelEnum('experience_level'),
  // ── Structured location ──
  // `location` above stays the free-text display string. These supplement it:
  // job board feeds reject or heavily downrank postings without a country, and
  // schema.org PostalAddress wants the parts separated.
  locationCity: text('location_city'),
  locationRegion: text('location_region'),
  /** ISO 3166-1 alpha-2, uppercased. Required to appear in the job board feed. */
  locationCountry: text('location_country'),
  /**
   * Optional postal code, uppercased and whitespace-collapsed.
   *
   * Aggregators geocode a city name to its centroid, which places every role in
   * a large metro at the same pin — wrong by enough to fall out of the radius
   * searches ("within 10 miles") candidates actually filter by. A postal code
   * narrows that. It stays out of the derived `location` display string on
   * purpose: putting it there would split the career page's location filter
   * into one group per postal code.
   */
  locationPostalCode: text('location_postal_code'),
  /**
   * Maps to <category> in the feed. Kept as the display string; the modelled
   * department is `departmentId`, and the API keeps the two in step.
   */
  department: text('department'),
  /**
   * The department this role belongs to — the unit whose heads, recruiters
   * and viewers reach it without being on its hiring team. See
   * shared/access.ts. Null for orgs that never set up departments.
   */
  departmentId: text('department_id').references((): AnyPgColumn => department.id, { onDelete: 'set null' }),
  // ── Role shape ──
  /**
   * How many people this role is hiring. A seasonal drive for ten warehouse
   * workers is one posting, not ten; the count goes into the JobPosting markup
   * as `totalJobOpenings`.
   */
  openings: integer('openings').notNull().default(1),
  /**
   * Share of a full-time position, 1–100. A "60 % stilling" is a standard
   * Norwegian listing and part-time on its own says nothing about the hours.
   * Null when not stated.
   */
  positionPercentage: integer('position_percentage'),
  /** Earliest start, date only. Null reads as "as soon as possible". */
  startDate: date('start_date'),
  /**
   * Where the live role can be found. `unlisted` keeps the apply link working
   * but drops the role from the career page, the public board, the sitemap and
   * the job feed, and marks its page noindex — a confidential replacement or an
   * internal-only opening. Independent of `distributeToBoards`.
   */
  visibility: jobVisibilityEnum('visibility').notNull().default('public'),
  // ── Distribution ──
  /**
   * Whether this job is syndicated to external job boards via /jobs.xml.
   * Defaults on — publishing is the distribution action. Recruiters opt a
   * confidential search out per job.
   */
  distributeToBoards: boolean('distribute_to_boards').notNull().default(true),
  /**
   * A role created to try the product out rather than to hire for.
   *
   * It behaves like any other job inside the workspace — it opens, collects
   * applications and gets scored — but it is excluded from every surface a real
   * candidate or an aggregator can reach: the public board, career pages, the
   * sitemap and /jobs.xml. That is the whole point: someone evaluating Reqcore
   * can walk the real create-a-job flow without their practice run turning into
   * a listing the world sees, which is what fills the board with "test" and
   * "asdf" roles today.
   *
   * Never inferred. Only the sample-job entry point sets it, so a real role can
   * never be quietly demoted out of distribution.
   */
  isTest: boolean('is_test').notNull().default(false),
  /**
   * Whether this job runs its own pipeline instead of the organization's.
   *
   * Off (the default), the job uses the organization's stages and any change
   * on the organization pipeline page reaches it. On, the job's in-between
   * stages are its own `pipeline_stage` rows (`job_id` = this job) and the
   * organization's custom stages no longer apply to it; only the three system
   * stages (inbox, hired, rejected) stay shared. Flipped by the customize /
   * reset endpoints under /api/jobs/:id/pipeline, which also move the job's
   * applications between the two stage sets — never by a plain job PATCH.
   */
  hasCustomPipeline: boolean('has_custom_pipeline').notNull().default(false),
  /**
   * First time this job went `open`. Feeds and Google for Jobs rank on posting
   * age, so `createdAt` misreports a draft that sat unpublished for weeks. Set
   * once and never reset — reopening a closed role keeps its original age.
   */
  publishedAt: timestamp('published_at'),
  /**
   * AI-written social copy for the Promote tab, cached so reopening the tab
   * doesn't re-bill a generation. Regenerating overwrites it.
   */
  /**
   * Last time this job was actually emitted into a served `/jobs.xml` response.
   *
   * Syndication is pull-based: nothing is ever posted, aggregators fetch the
   * feed on their own schedule. So "this role is on the boards" is not
   * something publishing can assert — the only evidence that exists is that a
   * board asked for the feed and this job was in what we handed back.
   *
   * Stamped with the same clock as the `feed_fetch` row written for that
   * request, which is what lets `boardDeliveryState` compare the two: a job
   * whose timestamp is older than a board's last fetch was *not* in that pull.
   */
  lastIncludedInFeedAt: timestamp('last_included_in_feed_at'),
  shareCopy: jsonb('share_copy').$type<{
    channels: Record<string, string>
    generatedAt: string
    /** `SHARE_LANGUAGES` code it was written in; absent on copy cached before the picker existed. */
    language?: string
  }>(),
  // ── Application form settings ──
  phoneRequirement: text('phone_requirement').$type<'hidden' | 'optional' | 'required'>().notNull().default('optional'),
  /**
   * Whether the CV upload is hidden, offered, or demanded — the same three
   * states as the phone field.
   *
   * Superseded `require_resume`, which conflated the two questions a recruiter
   * is actually answering: off did not mean "a CV is optional", it meant the
   * upload field was never rendered, so a role that did not demand a CV left
   * candidates no way to attach one. See migration 0097.
   */
  resumeRequirement: text('resume_requirement').$type<'hidden' | 'optional' | 'required'>().notNull().default('optional'),
  /** @deprecated Superseded by `resumeRequirement`; kept for rollback only. */
  requireResume: boolean('require_resume').notNull().default(false),
  requireCoverLetter: boolean('require_cover_letter').notNull().default(false),
  // ── Public page design ──
  /**
   * Which layout candidates see at /jobs/:slug. `classic` is the compact card
   * page with a separate apply page; `premium` is the single full-page layout
   * (photo hero, facts, form at the end, plus anything added in the page
   * builder) rendered in the org's career-page theme. See
   * shared/job-page-design.ts.
   */
  pageDesign: text('page_design').$type<JobPageDesign>().notNull().default('classic'),
  /**
   * Media-library image used as the premium hero photo. Lives in the same
   * `career_page_asset` library the career page builder uses, so a photo
   * uploaded for either shows up in both pickers. NULL falls back to the
   * career page banner. Deleting the asset clears the reference.
   */
  heroAssetId: text('hero_asset_id').references(() => careerPageAsset.id, { onDelete: 'set null' }),
  /** Vertical focal point of the hero photo, 0–100 percent. 50 = centered. */
  heroPosition: integer('hero_position').notNull().default(50),
  /** Widest the premium hero title runs, in rem — see JOB_HERO_TITLE_WIDTH. */
  heroTitleWidth: integer('hero_title_width').notNull().default(60),
  /**
   * Premium page content: the ordered section list below the hero — the
   * description, any company story or media blocks, and the application form
   * (see shared/job-page-content.ts). NULL means the job has never been opened
   * in the page builder; the public page then renders the default sequence,
   * which is just the description and the form.
   */
  pageSections: jsonb('page_sections').$type<CareerSection[]>(),
  // ── AI scoring settings ──
  /**
   * Send each application to an LLM for scoring the moment it arrives.
   *
   * Defaults to FALSE, deliberately. This fires from the *public* apply form,
   * so turning it on means the candidate's own submit sends their CV, cover
   * letter and screening answers to a third-country model provider before any
   * recruiter has looked at them. That is a decision for the organization —
   * the controller — to take knowingly, with a lawful basis and a candidate
   * notice behind it, not something a product default should make on their
   * behalf. Enabling it also turns on the AI notice on the public apply form.
   *
   * (It is inert without scoring criteria — `autoScoreApplication` returns
   * early — but "usually harmless" is not the standard for a default that
   * transfers a CV abroad.)
   */
  autoScoreOnApply: boolean('auto_score_on_apply').notNull().default(false),
  /**
   * Which optional candidate data sources the AI analysis reads. A resume is
   * always included when present, but another enabled source is sufficient.
   */
  analysisContext: jsonb('analysis_context').$type<{
    coverLetter: boolean
    screeningAnswers: boolean
    recruiterNotes: boolean
  }>().notNull().default({ coverLetter: true, screeningAnswers: true, recruiterNotes: false }),
  // ── Timestamps ──
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, (t) => ([
  index('job_organization_id_idx').on(t.organizationId),
  index('job_department_id_idx').on(t.departmentId),
  // One test role per org. A test role skips the plan's active-role cap, so
  // without this the walkthrough is a way to hold unlimited free open roles.
  // Enforced here rather than only in the API because the check-then-insert in
  // the create endpoint is racy — concurrent requests both pass it.
  uniqueIndex('job_one_test_per_org_idx').on(t.organizationId).where(sql`${t.isTest}`),
  // One open application per org. Two would be two career-page buttons, two
  // pipelines and two sets of areas, with nothing to say which is canonical.
  // Enforced here and not only in the provisioning endpoint because the
  // check-then-insert there is racy under a double-click.
  uniqueIndex('job_one_open_application_per_org_idx')
    .on(t.organizationId)
    .where(sql`${t.kind} = 'open_application'`),
  // Every listing surface filters on this; an org with a long job history
  // should not sequential-scan to find its single open application.
  index('job_org_kind_idx').on(t.organizationId, t.kind),
]))

/**
 * Candidates (applicants) belonging to a specific tenant.
 */
export const candidate = pgTable('candidate', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  firstName: text('first_name').notNull(),
  lastName: text('last_name').notNull(),
  /** Optional display name override (e.g. for localized name ordering) */
  displayName: text('display_name'),
  email: text('email').notNull(),
  phone: text('phone'),
  /** Gender — stored as enum for structured filtering */
  gender: genderEnum('gender'),
  /** Date of birth — stored as text in ISO 8601 format (YYYY-MM-DD) to avoid timezone issues */
  dateOfBirth: text('date_of_birth'),
  /** Quick notes visible inline on the candidates list */
  quickNotes: text('quick_notes'),
  // ── GDPR retention / erasure lifecycle ──
  /** When set and in the future, this candidate is exempt from automated retention deletion */
  retentionExemptUntil: timestamp('retention_exempt_until'),
  /** Documented justification for the exemption (legal hold, active dispute, etc.) */
  retentionExemptReason: text('retention_exempt_reason'),
  /**
   * When an admin last manually reviewed/restored this candidate. Acts as a
   * fresh retention anchor: restoring from quarantine sets this to now so the
   * candidate gets a full retention window again instead of being re-quarantined
   * on the next sweep. NULL = never manually reviewed.
   */
  retentionReviewedAt: timestamp('retention_reviewed_at'),
  /** When the candidate entered the recoverable quarantine window. NULL = not quarantined. */
  quarantinedAt: timestamp('quarantined_at'),
  /** When a quarantined candidate becomes eligible for permanent erasure */
  scheduledPurgeAt: timestamp('scheduled_purge_at'),
  // ── Talent bank ──
  /**
   * Until when the candidate has agreed to be kept on file for future roles.
   * Set from the opt-in on the application form and extended by each renewal;
   * cleared on withdrawal. NULL or in the past = not in the talent bank.
   *
   * Denormalised from `talent_bank_consent` so the candidates list can filter
   * on one indexed column; the consent rows are the evidence behind it.
   */
  talentBankExpiresAt: timestamp('talent_bank_expires_at'),
  /** When the renewal reminder for the current consent went out. Reset on renewal. */
  talentBankReminderSentAt: timestamp('talent_bank_reminder_sent_at'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, (t) => ([
  index('candidate_organization_id_idx').on(t.organizationId),
  index('candidate_gender_idx').on(t.organizationId, t.gender),
  uniqueIndex('candidate_org_email_idx').on(t.organizationId, t.email),
  // Drives the retention cron's quarantine → purge sweep efficiently.
  index('candidate_quarantine_idx').on(t.organizationId, t.scheduledPurgeAt),
  index('candidate_talent_bank_idx').on(t.organizationId, t.talentBankExpiresAt),
]))

/**
 * An organization's configurable hiring pipeline: one row per stage.
 *
 * `key` is the stable identifier applications store in `application.status`;
 * it is derived from the name at creation and never changes afterwards, so
 * renaming a stage never rewrites application rows, URLs, saved views or
 * analytics events. `name`, `color` and `displayOrder` are free to change.
 *
 * Three system stages (`new`, `hired`, `rejected`) exist in every organization
 * and cannot be deleted or re-categorised — the rest of the app relies on them
 * (new applications land in `new`; hiring reports read `hired`; the "to review"
 * counts exclude `rejected`). They are seeded when an organization is created
 * (server/utils/auth.ts) and backfilled for existing orgs by migration 0075.
 *
 * `(organization_id, key)` is unique so `application` and `application_rule`
 * can reference stages with a composite foreign key: the database itself
 * guarantees every application sits in a stage that exists for its own
 * organization. Deleting a stage is RESTRICTed until its applications have
 * been moved — the delete endpoint does that in one transaction.
 *
 * A stage belongs either to the organization (`job_id` NULL — the shared
 * pipeline every job uses by default) or to one job (`job_id` set — a stage of
 * that job's own pipeline, see `job.hasCustomPipeline`). Keys stay unique per
 * organization across both kinds, so the composite foreign keys above keep
 * working unchanged; that an application only ever sits in a stage of the
 * shared pipeline or of its own job's pipeline is enforced by the endpoints
 * (server/utils/pipelineStages.ts, `listJobPipelineStages`).
 */
export const pipelineStage = pgTable('pipeline_stage', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  /** NULL for the organization's shared pipeline; the owning job otherwise. */
  jobId: text('job_id').references(() => job.id, { onDelete: 'cascade' }),
  key: text('key').notNull(),
  name: text('name').notNull(),
  category: pipelineStageCategoryEnum('category').notNull().default('in_progress'),
  /** Palette token — see STAGE_COLORS in shared/pipeline-stages.ts. */
  color: text('color').notNull().default('gray'),
  displayOrder: integer('display_order').notNull().default(0),
  isSystem: boolean('is_system').notNull().default(false),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, (t) => ([
  uniqueIndex('pipeline_stage_org_key_idx').on(t.organizationId, t.key),
  index('pipeline_stage_org_order_idx').on(t.organizationId, t.displayOrder),
  index('pipeline_stage_org_job_idx').on(t.organizationId, t.jobId),
]))

/**
 * An application links a candidate to a job within the same organization.
 */
export const application = pgTable('application', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  candidateId: text('candidate_id').notNull().references(() => candidate.id, { onDelete: 'cascade' }),
  jobId: text('job_id').notNull().references(() => job.id, { onDelete: 'cascade' }),
  /**
   * Key of the pipeline stage this application is in. Free text at the column
   * level, but the composite foreign key below ties it to a `pipeline_stage`
   * row of the same organization. Defaults to the fixed inbox stage.
   */
  status: text('status').notNull().default('new'),
  score: integer('score'),
  notes: text('notes'),
  coverLetterText: text('cover_letter_text'),
  /**
   * Snapshot of the automation rule that auto-set this application's status on
   * submit (see server/utils/rules/applyRules.ts) — rule id/name, the action,
   * and the ids of the responses that triggered it. Null when the status was
   * never touched by a rule. Purely informational: surfaced as a small badge on
   * the status and on each triggering response so recruiters can tell an
   * automated categorization from a manual one and see why it fired.
   */
  autoRule: jsonb('auto_rule').$type<import('../../../shared/application-rules').RuleMatch>(),
  /**
   * Set when the applicant withdrew through their manage link. The application
   * also moves to the fixed `rejected` stage so every queue, count and report
   * treats it as closed; this column is what tells "they withdrew" apart from
   * "we declined" on the record and in exports.
   */
  withdrawnAt: timestamp('withdrawn_at'),
  /** The applicant's optional reason, in their words. */
  withdrawalReason: text('withdrawal_reason'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, (t) => ([
  index('application_organization_id_idx').on(t.organizationId),
  index('application_candidate_id_idx').on(t.candidateId),
  index('application_job_id_idx').on(t.jobId),
  uniqueIndex('application_org_candidate_job_idx').on(t.organizationId, t.candidateId, t.jobId),
  // Per-stage counts (pipeline tabs, dashboards) group on these two columns.
  index('application_org_status_idx').on(t.organizationId, t.status),
  foreignKey({
    name: 'application_stage_fk',
    columns: [t.organizationId, t.status],
    foreignColumns: [pipelineStage.organizationId, pipelineStage.key],
  }).onDelete('restrict').onUpdate('cascade'),
]))

/**
 * The living application's history: one row each time the applicant changes
 * what they sent (contact details, answers, cover letter, résumé) through
 * their manage link. `changes` is the before/after list — see
 * shared/application-revisions.ts. A replaced résumé is never deleted; the row
 * points at both document ids so the recruiter can still open the old one.
 *
 * Cascades with the application, so erasure and retention remove it with the
 * rest of the candidate's data.
 */
export const applicationRevision = pgTable('application_revision', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  applicationId: text('application_id').notNull().references(() => application.id, { onDelete: 'cascade' }),
  /** Who made the change. Only the applicant edits through this path today. */
  source: text('source').$type<'candidate'>().notNull().default('candidate'),
  changes: jsonb('changes').$type<import('../../../shared/application-revisions').ApplicationRevisionChange[]>().notNull(),
  createdAt: timestamp('created_at').notNull().defaultNow(),
}, (t) => ([
  index('application_revision_organization_id_idx').on(t.organizationId),
  index('application_revision_application_id_idx').on(t.applicationId, t.createdAt),
]))

/**
 * An application the applicant has started but not yet submitted ("save and
 * continue later"). One per programme and email address. Holds the typed
 * answers as JSON and the files uploaded so far (in object storage under
 * `drafts/`). Invisible to staff: it is not an application until submitted,
 * and submitting deletes it. Reached only through a signed link mailed to the
 * address (see server/utils/application-drafts.ts). Swept by the
 * `application-drafts` task once stale, and erased with a candidate whose
 * email matches.
 */
export const applicationDraft = pgTable('application_draft', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  jobId: text('job_id').notNull().references(() => job.id, { onDelete: 'cascade' }),
  /** Lower-cased. The address the resume link is mailed to. */
  email: text('email').notNull(),
  data: jsonb('data').$type<import('../../../shared/application-drafts').DraftData>().notNull(),
  /** Upload key (a question id, or `resume`) → the file kept for it. */
  files: jsonb('files').$type<Record<string, import('../../../shared/application-drafts').DraftFile>>().notNull().default({}),
  /** Last time a resume link was mailed, to throttle repeated requests. */
  linkSentAt: timestamp('link_sent_at'),
  /** Set once the "deadline is close" reminder went out. */
  reminderSentAt: timestamp('reminder_sent_at'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, (t) => ([
  uniqueIndex('application_draft_job_email_idx').on(t.jobId, t.email),
  index('application_draft_organization_email_idx').on(t.organizationId, t.email),
  index('application_draft_updated_at_idx').on(t.updatedAt),
]))

/**
 * Read receipt: one row the first time a member opens an application's detail,
 * `viewedAt` bumped on every later open. Per user, not per organization — a
 * colleague reviewing a candidate doesn't clear it off your own "not reviewed
 * yet" list, the same way a teammate reading an email doesn't mark yours read.
 *
 * Written from the application detail endpoint rather than the client, so a view
 * is logged wherever the detail is rendered (pipeline, table drawer, full page).
 */
export const applicationView = pgTable('application_view', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  applicationId: text('application_id').notNull().references(() => application.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  viewedAt: timestamp('viewed_at').notNull().defaultNow(),
  createdAt: timestamp('created_at').notNull().defaultNow(),
}, (t) => ([
  uniqueIndex('application_view_application_user_idx').on(t.applicationId, t.userId),
  // Drives the per-job "not reviewed yet" counts: every unviewed lookup is
  // "which of this user's org rows exist".
  index('application_view_org_user_idx').on(t.organizationId, t.userId),
]))

/**
 * Proof that a candidate was shown the Art. 13 privacy notice before submitting,
 * and ticked the box confirming it. One row per application, written in the same
 * transaction as the application itself — an application without a consent row
 * would be a submission we cannot show was informed.
 *
 * This records an *acknowledgment of information*, not consent as a legal basis:
 * recruitment data is processed to take pre-contractual steps at the candidate's
 * own request, and calling that "consent" would imply it can be withdrawn to undo
 * the processing. The column names say notice, not consent, for that reason.
 *
 * The org's notice text and policy URL are snapshotted rather than referenced,
 * because `org_settings` is mutable: an org that rewrites its notice next year
 * must not silently rewrite what every past applicant was shown. `noticeVersion`
 * covers Reqcore's own wording (see CANDIDATE_PRIVACY_NOTICE_VERSION in
 * shared/legal.ts); the snapshot covers the org's.
 *
 * Cascades with the application, so erasing a candidate erases this too — the
 * evidence exists to defend the processing, and there is nothing left to defend
 * once the data is gone.
 */
export const applicationPrivacyNotice = pgTable('application_privacy_notice', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  applicationId: text('application_id').notNull().references(() => application.id, { onDelete: 'cascade' }),
  candidateId: text('candidate_id').notNull().references(() => candidate.id, { onDelete: 'cascade' }),
  /** Reqcore's notice version, e.g. `candidate-privacy@1.0`. See shared/legal.ts. */
  noticeVersion: text('notice_version').notNull(),
  /** Snapshot of the org's notice text as shown, or null when the default was used. */
  policyText: text('policy_text'),
  /** Snapshot of the org's privacy policy URL as linked, if any. */
  policyUrl: text('policy_url'),
  /** Whether the AI-screening disclosure was part of the notice shown. */
  aiScreeningDisclosed: boolean('ai_screening_disclosed').notNull().default(false),
  /** Snapshot of the job's automated-analysis setting when the notice was
   * acknowledged. The legacy column name is retained for migration safety;
   * missing and legacy records fail closed to human-only review. */
  aiScreeningChoice: text('ai_screening_choice').$type<'human_only' | 'allow'>().notNull().default('human_only'),
  /** Kept for the same evidentiary reason as `legal_acceptance`: a timestamp alone
   *  does not distinguish a real submission from a replayed one. Erased with the
   *  application. */
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  acceptedAt: timestamp('accepted_at').notNull().defaultNow(),
}, (t) => ([
  uniqueIndex('application_privacy_notice_application_idx').on(t.applicationId),
  index('application_privacy_notice_organization_id_idx').on(t.organizationId),
  index('application_privacy_notice_candidate_id_idx').on(t.candidateId),
]))

export const talentBankConsentSourceEnum = pgEnum('talent_bank_consent_source', [
  'application', 'renewal',
])

/**
 * A candidate's agreement to be kept on file for future roles beyond the
 * recruitment they applied to. Unlike `application_privacy_notice` this IS
 * consent as a legal basis: the pre-contractual basis ends with the process,
 * so keeping someone longer needs their say-so, and they can take it back.
 *
 * One row per grant. The first comes from the optional checkbox on the
 * application form (`source = application`, `applicationId` set); later ones
 * from the renewal link in the reminder email (`source = renewal`). The org's
 * retention period at the time and the notice version are snapshotted for the
 * same reason the privacy notice snapshots its text: settings change, what the
 * candidate agreed to must not.
 *
 * `withdrawnAt` closes a grant. The effective state lives on
 * `candidate.talentBankExpiresAt`; this table is the audit trail behind it.
 * Cascades with the candidate so erasure leaves nothing behind.
 */
export const talentBankConsent = pgTable('talent_bank_consent', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  candidateId: text('candidate_id').notNull().references(() => candidate.id, { onDelete: 'cascade' }),
  /** The application the consent was given on; null for renewals. */
  applicationId: text('application_id').references(() => application.id, { onDelete: 'set null' }),
  source: talentBankConsentSourceEnum('source').notNull(),
  /** Months of retention the candidate agreed to, as configured when they agreed. */
  months: integer('months').notNull(),
  /** Reqcore's notice version the opt-in text belonged to. See shared/legal.ts. */
  noticeVersion: text('notice_version').notNull(),
  grantedAt: timestamp('granted_at').notNull().defaultNow(),
  /** What this grant extended the candidate's on-file period to. */
  expiresAt: timestamp('expires_at').notNull(),
  withdrawnAt: timestamp('withdrawn_at'),
  /** Same evidentiary role as on `application_privacy_notice`; erased with the candidate. */
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
}, (t) => ([
  index('talent_bank_consent_organization_id_idx').on(t.organizationId),
  index('talent_bank_consent_candidate_id_idx').on(t.candidateId),
]))

/**
 * One row per (new role → open applicant) alert email.
 *
 * Exists to make the alert exactly-once. A job can go open, closed and open
 * again; the publish hook can be retried; two members can publish near-
 * simultaneously. Any of those without a ledger means telling the same person
 * about the same job twice, which is the fastest way to have an entire
 * consented audience mark the sender as spam and take the channel with them.
 *
 * The unique index is the guard — the send is claimed by inserting, not by
 * checking first, so concurrent publishes cannot both win.
 *
 * Keeps no personal data beyond the ids: what was said is in the job, who it
 * went to is in the candidate. Cascades with the candidate, so an erasure
 * takes the record of having mailed them with it.
 */
export const openApplicationAlert = pgTable('open_application_alert', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  /** The newly published role the candidate was told about. */
  jobId: text('job_id').notNull().references(() => job.id, { onDelete: 'cascade' }),
  candidateId: text('candidate_id').notNull().references(() => candidate.id, { onDelete: 'cascade' }),
  /** Which of the candidate's areas matched, for the "why did I get this?" question. */
  matchedAreas: jsonb('matched_areas').$type<string[]>().notNull().default([]),
  sentAt: timestamp('sent_at').notNull().defaultNow(),
}, (t) => ([
  uniqueIndex('open_application_alert_job_candidate_idx').on(t.jobId, t.candidateId),
  index('open_application_alert_organization_id_idx').on(t.organizationId),
  index('open_application_alert_candidate_id_idx').on(t.candidateId),
]))

/**
 * Documents stored in MinIO (resumes, cover letters, etc.).
 * `storageKey` is the S3 object key in the bucket.
 * `parsedContent` holds the structured JSON output from PDF parsing.
 */
export const document = pgTable('document', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  candidateId: text('candidate_id').notNull().references(() => candidate.id, { onDelete: 'cascade' }),
  type: documentTypeEnum('type').notNull().default('resume'),
  storageKey: text('storage_key').notNull().unique(),
  originalFilename: text('original_filename').notNull(),
  mimeType: text('mime_type').notNull(),
  sizeBytes: integer('size_bytes'),
  parsedContent: jsonb('parsed_content'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
}, (t) => ([
  index('document_organization_id_idx').on(t.organizationId),
  index('document_candidate_id_idx').on(t.candidateId),
]))

// ─────────────────────────────────────────────
// Custom Application Form Questions
// ─────────────────────────────────────────────

/**
 * Custom questions configured by the recruiter for a specific job.
 * These appear on the public application form alongside the standard fields.
 * `options` is only used for `single_select` and `multi_select` types.
 */
export const jobQuestion = pgTable('job_question', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  jobId: text('job_id').notNull().references(() => job.id, { onDelete: 'cascade' }),
  type: questionTypeEnum('type').notNull().default('short_text'),
  label: text('label').notNull(),
  description: text('description'),
  required: boolean('required').notNull().default(false),
  options: jsonb('options').$type<string[]>(),
  displayOrder: integer('display_order').notNull().default(0),
  /**
   * Marks a question the product provisioned and still needs to find again.
   *
   * NULL for every question a recruiter adds — those are free-form and nothing
   * reads them by name. The open application's three questions carry keys (see
   * OPEN_APPLICATION_QUESTION_KEYS) because the area answers drive routing,
   * matching, alerts and the dashboard counts, so the code has to be able to
   * say "the areas question" without pattern-matching a label the recruiter is
   * free to rewrite or translate.
   *
   * Naming the question rather than adding columns is what keeps the open
   * application on the ordinary form path: it renders, validates, stores and
   * feeds the rule builder exactly like any other question.
   */
  key: text('key'),
  /**
   * Branching: show this question only when an earlier select / checkbox
   * question was answered with one of `values`. Null = always shown. Evaluated
   * by `visibleQuestionIds` in shared/question-conditions.ts on both the form
   * and the submit endpoints, so a hidden required question never blocks a
   * submission and a hidden answer is never stored.
   */
  showIf: jsonb('show_if').$type<import('../../../shared/question-conditions').QuestionCondition>(),
  /**
   * File-upload questions: the kinds of file allowed (documents, spreadsheets,
   * images, audio, video). Null = the original rule, PDF and Word only. See
   * shared/applicant-file-kinds.ts.
   */
  fileKinds: jsonb('file_kinds').$type<import('../../../shared/applicant-file-kinds').ApplicantFileKind[]>(),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, (t) => ([
  index('job_question_organization_id_idx').on(t.organizationId),
  index('job_question_job_id_idx').on(t.jobId),
  uniqueIndex('job_question_job_key_idx').on(t.jobId, t.key).where(sql`${t.key} IS NOT NULL`),
]))

/**
 * A file an applicant is uploading, or has uploaded, for a file-upload
 * question before submitting the form.
 *
 * Large files travel in chunks (see UPLOAD_CHUNK_BYTES) straight into object
 * storage as an S3 multipart upload, so a 100 MB video on a slow line only
 * ever retries the piece that failed. When the last piece is in, the type is
 * checked from the stored bytes and the row becomes `complete`; the form then
 * submits the row's token instead of the file, and the apply endpoint moves
 * the object to the applicant's documents. Rows never claimed are swept by the
 * daily drafts task.
 *
 * `token` is the capability: it is random, returned only to the uploader, and
 * only valid for this job and question.
 */
export const applicantUpload = pgTable('applicant_upload', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  token: text('token').notNull(),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  jobId: text('job_id').notNull().references(() => job.id, { onDelete: 'cascade' }),
  questionId: text('question_id').notNull().references(() => jobQuestion.id, { onDelete: 'cascade' }),
  filename: text('filename').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  storageKey: text('storage_key').notNull(),
  /** S3 multipart upload id while chunks are arriving; null once complete. */
  s3UploadId: text('s3_upload_id'),
  /** Part number → ETag, as S3 returned it. */
  parts: jsonb('parts').$type<Record<string, string>>().notNull().default({}),
  status: text('status').$type<'uploading' | 'complete'>().notNull().default('uploading'),
  /** Detected from the stored bytes when complete. */
  mimeType: text('mime_type'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  completedAt: timestamp('completed_at'),
}, (t) => ([
  uniqueIndex('applicant_upload_token_idx').on(t.token),
  index('applicant_upload_created_at_idx').on(t.createdAt),
]))

/**
 * Applicant responses to custom questions, stored per application.
 * `value` is stored as JSONB to support different response types
 * (string, string[], number, boolean).
 */
export const questionResponse = pgTable('question_response', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  applicationId: text('application_id').notNull().references(() => application.id, { onDelete: 'cascade' }),
  questionId: text('question_id').notNull().references(() => jobQuestion.id, { onDelete: 'cascade' }),
  value: jsonb('value').$type<string | string[] | number | boolean>().notNull(),
  createdAt: timestamp('created_at').notNull().defaultNow(),
}, (t) => ([
  index('question_response_organization_id_idx').on(t.organizationId),
  index('question_response_application_id_idx').on(t.applicationId),
  index('question_response_question_id_idx').on(t.questionId),
]))

// ─────────────────────────────────────────────
// Custom Properties (Notion-style "database properties")
// ─────────────────────────────────────────────
//
// Two-table design:
//   - propertyDefinition: schema. Org-global when jobId IS NULL; per-job otherwise.
//                         entityType=candidate is always org-global (jobId must be NULL).
//                         entityType=application can be org-global OR per-job.
//   - propertyValue:      values, polymorphic to candidate.id or application.id.
//
// `value` is jsonb shaped by the property type:
//   text/long_text/url/email/person → string
//   number                          → number
//   select                          → string (one option id)
//   multi_select                    → string[] (option ids)
//   date                            → string (ISO YYYY-MM-DD)
//   checkbox                        → boolean
//   file                            → { documentId: string }
//
// `config` jsonb:
//   select / multi_select → { options: [{ id, label, color }] }
//   number                → { format?: 'plain' | 'percent' | 'currency', currency?: string }
//   others                → null
//
// Per-job overrides are NOT supported (additive only): per-job props are merged
// after org-global ones, ordered by displayOrder.

export const propertyDefinition = pgTable('property_definition', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  /** NULL = org-global. Non-null = per-job (only valid when entityType='application'). */
  jobId: text('job_id').references(() => job.id, { onDelete: 'cascade' }),
  entityType: propertyEntityTypeEnum('entity_type').notNull(),
  type: propertyTypeEnum('type').notNull(),
  name: text('name').notNull(),
  description: text('description'),
  displayOrder: integer('display_order').notNull().default(0),
  config: jsonb('config').$type<Record<string, unknown> | null>(),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, (t) => ([
  index('property_definition_org_idx').on(t.organizationId),
  index('property_definition_org_entity_idx').on(t.organizationId, t.entityType),
  index('property_definition_job_idx').on(t.jobId),
]))

export const propertyValue = pgTable('property_value', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  propertyDefinitionId: text('property_definition_id').notNull().references(() => propertyDefinition.id, { onDelete: 'cascade' }),
  entityType: propertyEntityTypeEnum('entity_type').notNull(),
  /** candidate.id when entityType='candidate', application.id when 'application' */
  entityId: text('entity_id').notNull(),
  value: jsonb('value'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, (t) => ([
  index('property_value_org_idx').on(t.organizationId),
  index('property_value_entity_idx').on(t.entityType, t.entityId),
  index('property_value_definition_idx').on(t.propertyDefinitionId),
  uniqueIndex('property_value_def_entity_idx').on(t.propertyDefinitionId, t.entityId),
]))

// ─────────────────────────────────────────────
// Organization Localization Settings
// ─────────────────────────────────────────────

/**
 * Per-organization localization preferences.
 * Controls how candidate names and dates are displayed across the app.
 * One row per organization — upserted on change.
 */
export const orgSettings = pgTable('org_settings', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  /** Controls whether names display as "First Last" or "Last First" */
  nameDisplayFormat: nameDisplayFormatEnum('name_display_format').notNull().default('first_last'),
  /** Controls the date display format across the app */
  dateFormat: dateFormatEnum('date_format').notNull().default('mdy'),
  // ── GDPR retention policy ──
  /** Master switch — when false, no automated retention deletion runs for this org */
  retentionEnabled: boolean('retention_enabled').notNull().default(false),
  /** Months of inactivity (since latest recruitment process ends) before erasure */
  retentionMonths: integer('retention_months').notNull().default(24),
  /** Days a candidate stays recoverable in quarantine before permanent erasure */
  quarantineDays: integer('quarantine_days').notNull().default(30),
  /** First time retention was enabled — anchors the review window so existing data
   *  is never deleted immediately. NULL until the org first enables retention. */
  retentionActivatedAt: timestamp('retention_activated_at'),
  // ── Application-form privacy notice (org-configurable) ──
  privacyPolicyUrl: text('privacy_policy_url'),
  privacyPolicyText: text('privacy_policy_text'),
  privacyContactEmail: text('privacy_contact_email'),
  // ── Company profile (used by the job board feed's <company> block) ──
  /** Public company website. Aggregators rank feeds with a resolvable company URL higher. */
  websiteUrl: text('website_url'),
  companyDescription: text('company_description'),
  // ── Employee referral program ──
  /** Master switch. Off means portal links 404 and no referral can be submitted. */
  referralProgramEnabled: boolean('referral_program_enabled').notNull().default(false),
  /** How long a referral stays creditable to its referrer after submission */
  referralAttributionDays: integer('referral_attribution_days').notNull().default(180),
  /** Days a referred hire must stay before the bonus becomes payable */
  referralRewardDelayDays: integer('referral_reward_delay_days').notNull().default(90),
  /** Advertised bonus, in whole currency units. NULL = programme without a stated bonus. */
  referralRewardAmount: integer('referral_reward_amount'),
  referralRewardCurrency: text('referral_reward_currency'),
  /** Programme rules shown to employees in the portal */
  referralTerms: text('referral_terms'),
  // ── Talent bank ──
  /** Master switch. Off means the application form shows no opt-in and no reminders go out. */
  talentBankEnabled: boolean('talent_bank_enabled').notNull().default(false),
  /** How long a candidate who opts in stays on file, and by how much a renewal extends it. */
  talentBankMonths: integer('talent_bank_months').notNull().default(12),
  // ── Open applications ("åpen søknad") ──
  //
  // The job itself lives in `job` (kind = 'open_application'); what is here is
  // the policy around it, which is org-level and outlives any one job row.
  /**
   * Auto-acknowledge every open application by email.
   *
   * Defaults ON, unlike most switches here. An open application enters a
   * pipeline with no closing date and no scheduled decision, so silence is the
   * default outcome — and a silent open application is the CV-in-an-inbox
   * problem this feature was bought to replace, now with the employer's name
   * on it. The reply is the feature working; turning it off is the exception.
   */
  openApplicationAckEnabled: boolean('open_application_ack_enabled').notNull().default(true),
  /** Org's own acknowledgement subject. NULL uses OPEN_APPLICATION_ACK_DEFAULT. */
  openApplicationAckSubject: text('open_application_ack_subject'),
  /** Org's own acknowledgement body, `{{placeholder}}` syntax. NULL uses the default. */
  openApplicationAckBody: text('open_application_ack_body'),
  /**
   * Days the org promises an open applicant they will hear back within. Shown
   * on the apply page and stated in the acknowledgement, so it is a commitment
   * the candidate can hold them to rather than a setting.
   */
  openApplicationResponseDays: integer('open_application_response_days')
    .notNull().default(OPEN_APPLICATION_DEFAULT_RESPONSE_DAYS),
  /**
   * Email open applicants when a role opens in an area they asked about.
   *
   * This is the difference between a mailbox and a channel: without it the
   * organization has collected consent to contact people and then never
   * contacts them. Still a switch, because an org that publishes several roles
   * a week may reasonably decide the mail is too much.
   */
  openApplicationAlertsEnabled: boolean('open_application_alerts_enabled').notNull().default(true),
  // ── Anonymous first-pass screening ──
  /**
   * Blind the inbox: while an application sits in a pre-shortlist stage, its
   * candidate's name, date of birth, gender, avatar and contact details are
   * replaced with an alias before the row leaves the server. Shortlisting —
   * moving the application out of the inbox — is what reveals them, so every
   * identity a recruiter saw is preceded by a recorded stage change.
   *
   * Off by default: it changes what an entire team sees on the screen they use
   * most, which is not a thing to switch on for somebody. See
   * shared/anonymous-screening.ts.
   */
  anonymousScreeningEnabled: boolean('anonymous_screening_enabled').notNull().default(false),
  /**
   * The stage at which blind screening ends (a stage key on the shared
   * pipeline). Null keeps the original rule: names show once an application
   * leaves the inbox. See maskedStageKeys in shared/anonymous-screening.ts.
   */
  anonymousRevealStageKey: text('anonymous_reveal_stage_key'),
  // ── Job visibility ──
  /**
   * `everyone`: recruiters (the `member` role) see every job in the org, which
   * is how a small team works and how every org behaved before departments
   * existed. `assigned`: recruiters reach only jobs they are granted through a
   * department or a hiring team. Owners and admins always see everything;
   * hiring managers and interviewers are always assigned-only. See
   * shared/access.ts.
   */
  jobVisibility: text('job_visibility').$type<'everyone' | 'assigned'>().notNull().default('everyone'),
  // ── AI-Free mode ──
  /**
   * When true, no data from this organization is sent to any AI model: every
   * feature in shared/ai-features.ts is hidden in the UI and refused by the
   * server (see server/utils/ai/aiFreeMode.ts). Asked once during onboarding.
   * Off by default so existing orgs keep the features they already use.
   */
  aiFreeMode: boolean('ai_free_mode').notNull().default(false),
  // ── Living application ──
  /**
   * When true, applicants get a link after applying to view and update their
   * application while the job is open, and recruiters see what changed (see
   * shared/application-revisions.ts). Off: no receipt link is sent, and links
   * already sent open a read-only copy. On by default.
   */
  livingApplicationsEnabled: boolean('living_applications_enabled').notNull().default(true),
  // ── Applicant upload limit ──
  /**
   * Largest file, in MB, an applicant may attach (CV and file questions).
   * NULL = the default (10 MB). Only honoured on plans with
   * `customUploadLimit`; see shared/upload-limits.ts.
   */
  maxUploadSizeMb: integer('max_upload_size_mb'),
  // ── Awards (post-decision management) ──
  /**
   * Turns on the Award tab and the Awards area: agreements with a built-in
   * signature, a payment schedule that is tracked (never paid out), reports,
   * and closeout. Off by default — a recruiting team that never needs it never
   * sees it. See shared/awards.ts.
   */
  awardsEnabled: boolean('awards_enabled').notNull().default(false),
  /**
   * Whether the workspace speaks recruiting ("offer", "check-in") or grants
   * ("award", "report"). Only labels change; the data and rules are the same.
   */
  workspaceMode: text('workspace_mode').$type<typeof WORKSPACE_MODES[number]>().notNull().default('recruiting'),
  /** The org's own agreement template, `{{field}}` syntax. NULL uses DEFAULT_AGREEMENT_TEMPLATE. */
  awardAgreementTemplate: text('award_agreement_template'),
  /** Currency new awards start in. */
  awardDefaultCurrency: text('award_default_currency').notNull().default('NOK'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, (t) => ([
  uniqueIndex('org_settings_organization_id_idx').on(t.organizationId),
]))

// ─────────────────────────────────────────────
// Departments and hiring teams (row-level access)
// ─────────────────────────────────────────────
// `shared/permissions.ts` decides what a role may do; these three tables
// decide which jobs a member reaches. See shared/access.ts for the rules.

/**
 * A node in the organisation tree. `path` is the materialised chain of ids,
 * `/{ancestor}/…/{id}/`, so "every job under Engineering" is one prefix match
 * and never a recursive query. Ids rather than names so a rename touches one
 * row.
 */
export const department = pgTable('department', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  /** Parent node; restrict so a subtree cannot be orphaned by accident. The API refuses to delete a department that still has children or jobs. */
  parentId: text('parent_id').references((): AnyPgColumn => department.id, { onDelete: 'restrict' }),
  path: text('path').notNull(),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, (t) => ([
  index('department_organization_id_path_idx').on(t.organizationId, t.path),
  index('department_parent_id_idx').on(t.parentId),
  uniqueIndex('department_org_parent_name_idx').on(t.organizationId, t.parentId, t.name),
]))

/**
 * A person's standing in a department, applied to every job in its subtree:
 * `head` (oversight and approvals), `recruiter` (works every role there),
 * `viewer` (read only — HR partners, finance).
 */
export const departmentMember = pgTable('department_member', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  departmentId: text('department_id').notNull().references(() => department.id, { onDelete: 'cascade' }),
  /** Null while the person is still an invitee (see `invitedEmail`). */
  userId: text('user_id').references(() => user.id, { onDelete: 'cascade' }),
  /**
   * Set when someone is placed in a department before they have accepted
   * their org invitation; bound to `userId` (and cleared) the moment they
   * join. See bindPendingGrants() in server/utils/grants.ts.
   */
  invitedEmail: text('invited_email'),
  role: text('role').$type<'head' | 'recruiter' | 'viewer'>().notNull(),
  createdById: text('created_by_id').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at').notNull().defaultNow(),
}, (t) => ([
  uniqueIndex('department_member_department_user_idx').on(t.departmentId, t.userId).where(sql`user_id is not null`),
  uniqueIndex('department_member_department_email_idx').on(t.departmentId, t.invitedEmail).where(sql`invited_email is not null`),
  index('department_member_user_org_idx').on(t.userId, t.organizationId),
]))

/**
 * The hiring team of one job. `interviewer` rows are also written
 * automatically when a member is put on an interview panel, so access follows
 * the actual work rather than a separate admin step.
 */
export const jobMember = pgTable('job_member', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  jobId: text('job_id').notNull().references(() => job.id, { onDelete: 'cascade' }),
  /** Null while the person is still an invitee (see `invitedEmail`). */
  userId: text('user_id').references(() => user.id, { onDelete: 'cascade' }),
  /** As on `department_member`: an invitee's email until they join. */
  invitedEmail: text('invited_email'),
  role: text('role').$type<'hiring_manager' | 'recruiter' | 'coordinator' | 'interviewer'>().notNull(),
  createdById: text('created_by_id').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at').notNull().defaultNow(),
}, (t) => ([
  uniqueIndex('job_member_job_user_idx').on(t.jobId, t.userId).where(sql`user_id is not null`),
  uniqueIndex('job_member_job_email_idx').on(t.jobId, t.invitedEmail).where(sql`invited_email is not null`),
  index('job_member_user_org_idx').on(t.userId, t.organizationId),
]))

// ─────────────────────────────────────────────
// Contextual invitations
// ─────────────────────────────────────────────

/**
 * What an org invitation was sent *about* — see shared/invite-context.ts.
 *
 * Sent from a job, a candidate or an interview page rather than from
 * settings, an invitation names the thing to look at in its email and lands
 * the invitee there on acceptance. Better Auth owns the `invitation` row, so
 * this sits beside it, one row per invitation, and disappears with it.
 * `jobId` is the job the access was granted through (the job itself, the
 * candidate's application, the interview's application); null when a
 * candidate had no application to attach.
 */
export const invitationContext = pgTable('invitation_context', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  invitationId: text('invitation_id').notNull().references(() => invitation.id, { onDelete: 'cascade' }),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  resourceType: text('resource_type').$type<'job' | 'candidate' | 'interview'>().notNull(),
  resourceId: text('resource_id').notNull(),
  jobId: text('job_id').references(() => job.id, { onDelete: 'set null' }),
  /** The inviter's own words, shown in the email under the context line. */
  note: text('note'),
  createdById: text('created_by_id').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at').notNull().defaultNow(),
}, (t) => ([
  uniqueIndex('invitation_context_invitation_id_idx').on(t.invitationId),
  index('invitation_context_organization_id_idx').on(t.organizationId),
]))

// ─────────────────────────────────────────────
// GDPR Retention Audit
// ─────────────────────────────────────────────

export const retentionAuditActionEnum = pgEnum('retention_audit_action', [
  'quarantined', 'restored', 'erased', 'exempted', 'unexempted', 'exported',
])

/**
 * Privacy-safe audit trail for retention & erasure actions.
 *
 * Deliberately stores NO personal data — no names, emails, filenames, resume
 * content, or storage keys. `candidateId` is an opaque UUID kept as proof that a
 * specific record was handled; it is not personal data once the candidate is gone.
 * Lives in its own table (not `activity_log`) so it survives candidate erasure,
 * which deletes the candidate's `activity_log` rows.
 */
export const retentionAudit = pgTable('retention_audit', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  /** Opaque candidate UUID — intentionally NOT a foreign key so it outlives erasure. */
  candidateId: text('candidate_id').notNull(),
  action: retentionAuditActionEnum('action').notNull(),
  /** Outcome marker: 'success' | 'partial' | 'failed' | 'dry_run'. */
  result: text('result').notNull().default('success'),
  /** Triggering user id, or null for scheduled cron runs. Opaque id, not PII. */
  actorId: text('actor_id'),
  /** Non-PII counts only (e.g. { documents: 2, comments: 1, s3Failures: 0 }). */
  metadata: jsonb('metadata').$type<Record<string, number | string>>(),
  createdAt: timestamp('created_at').notNull().defaultNow(),
}, (t) => ([
  index('retention_audit_organization_id_idx').on(t.organizationId),
  index('retention_audit_candidate_id_idx').on(t.candidateId),
  index('retention_audit_created_at_idx').on(t.createdAt),
]))

// ─────────────────────────────────────────────
// Invite Links & Join Requests
// ─────────────────────────────────────────────

export const joinRequestStatusEnum = pgEnum('join_request_status', ['pending', 'approved', 'rejected'])

/**
 * Shareable invite links generated by org owners/admins.
 * Anyone with the link (and authenticated) can join at the specified role.
 * `token` is a cryptographic random hex string — NOT the primary key —
 * to prevent ID enumeration.
 */
export const inviteLink = pgTable('invite_link', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  createdById: text('created_by_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  token: text('token').notNull().unique(),
  role: text('role').notNull().default('member'),
  maxUses: integer('max_uses'),
  useCount: integer('use_count').notNull().default(0),
  expiresAt: timestamp('expires_at').notNull(),
  revokedAt: timestamp('revoked_at'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
}, (t) => ([
  index('invite_link_organization_id_idx').on(t.organizationId),
  index('invite_link_token_idx').on(t.token),
]))

/**
 * Join requests submitted by authenticated users wanting to join an org.
 * Only one pending request per user per org at a time (enforced in API).
 */
export const joinRequest = pgTable('join_request', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  message: text('message'),
  status: joinRequestStatusEnum('status').notNull().default('pending'),
  reviewedById: text('reviewed_by_id').references(() => user.id),
  reviewedAt: timestamp('reviewed_at'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
}, (t) => ([
  index('join_request_organization_id_idx').on(t.organizationId),
  index('join_request_user_id_idx').on(t.userId),
  index('join_request_status_idx').on(t.status),
]))

// ─────────────────────────────────────────────
// Collaboration: Comments
// ─────────────────────────────────────────────

// ─────────────────────────────────────────────
// Calendar Integrations
// ─────────────────────────────────────────────

/**
 * Calendar providers a user can connect. `google` is Google Calendar,
 * `microsoft` is Microsoft 365 / Outlook via Microsoft Graph.
 */
export const calendarProviderEnum = pgEnum('calendar_provider', ['google', 'microsoft'])

/**
 * Per-user calendar integration credentials.
 * Tokens are encrypted at rest with AES-256-GCM derived from BETTER_AUTH_SECRET.
 * Each user can connect one calendar provider at a time; connecting another
 * replaces the existing row. The `calendarId` is the target calendar for
 * interview events (defaults to 'primary').
 */
export const calendarIntegration = pgTable('calendar_integration', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  provider: calendarProviderEnum('provider').notNull().default('google'),
  /** AES-256-GCM encrypted OAuth2 access token */
  accessTokenEncrypted: text('access_token_encrypted').notNull(),
  /** AES-256-GCM encrypted OAuth2 refresh token */
  refreshTokenEncrypted: text('refresh_token_encrypted').notNull(),
  /**
   * When the stored access token expires. Microsoft refreshes proactively
   * from this; Google's client library tracks expiry itself, so it stays
   * null for Google rows.
   */
  tokenExpiresAt: timestamp('token_expires_at'),
  /** Provider calendar ID to create events in (defaults to 'primary') */
  calendarId: text('calendar_id').notNull().default('primary'),
  /** Email address of the connected account */
  accountEmail: text('account_email'),
  /**
   * Two-way sync channel: Google push notification channel ID, or Microsoft
   * Graph subscription ID.
   */
  webhookChannelId: text('webhook_channel_id'),
  /**
   * Second identifier the provider needs to validate or stop the channel:
   * Google's resource ID, or the Microsoft Graph subscription `clientState`
   * secret that incoming notifications must echo.
   */
  webhookResourceId: text('webhook_resource_id'),
  /** When the webhook channel expires (Google max = 7 days, Microsoft ~3 days) */
  webhookExpiration: timestamp('webhook_expiration'),
  /** Incremental sync token from Google Calendar API (Google only) */
  syncToken: text('sync_token'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, (t) => ([
  uniqueIndex('calendar_integration_user_provider_idx').on(t.userId, t.provider),
  index('calendar_integration_webhook_channel_idx').on(t.webhookChannelId),
]))

// ─────────────────────────────────────────────
// Interviews
// ─────────────────────────────────────────────

export const interviewTypeEnum = pgEnum('interview_type', [
  'phone', 'video', 'in_person', 'panel', 'technical', 'take_home',
])

export const interviewStatusEnum = pgEnum('interview_status', [
  'scheduled', 'completed', 'cancelled', 'no_show',
])

export const candidateResponseEnum = pgEnum('candidate_response', [
  'pending', 'accepted', 'declined', 'tentative',
])

/**
 * Interviews scheduled for applications in the pipeline.
 * Each interview is linked to an application (which contains candidate + job).
 * Multiple interviews can exist per application (e.g., phone screen → technical → panel).
 */
export const interview = pgTable('interview', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  applicationId: text('application_id').notNull().references(() => application.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  type: interviewTypeEnum('type').notNull().default('video'),
  status: interviewStatusEnum('status').notNull().default('scheduled'),
  scheduledAt: timestamp('scheduled_at').notNull(),
  duration: integer('duration').notNull().default(60),
  location: text('location'),
  notes: text('notes'),
  /** Optional recruiter-written note included in candidate-facing proposals. */
  personalNote: text('personal_note'),
  interviewers: jsonb('interviewers').$type<string[]>(),
  createdById: text('created_by_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  invitationSentAt: timestamp('invitation_sent_at'),
  candidateResponse: candidateResponseEnum('candidate_response').notNull().default('pending'),
  candidateRespondedAt: timestamp('candidate_responded_at'),
  /**
   * Which connected calendar the event below lives in. Null when the
   * interview was never synced. Rows synced before Microsoft support existed
   * were backfilled to `google`.
   */
  calendarProvider: calendarProviderEnum('calendar_provider'),
  /**
   * Provider event ID for two-way sync (null = not synced). Named for Google
   * historically; holds the Microsoft Graph event ID when `calendarProvider`
   * is `microsoft`.
   */
  googleCalendarEventId: text('google_calendar_event_id'),
  /** Direct link to the event (Google `htmlLink` / Microsoft `webLink`) */
  googleCalendarEventLink: text('google_calendar_event_link'),
  /** IANA timezone for the scheduled time (e.g. 'America/New_York') */
  timezone: text('timezone').notNull().default('UTC'),
  /**
   * Set when the candidate picked this time themselves from a booking request
   * (see `interviewBookingRequest`). Null for interviews a recruiter scheduled.
   */
  bookedByCandidateAt: timestamp('booked_by_candidate_at'),
  // ── Scorecard (see shared/scorecards.ts) ──
  /**
   * The template the panel was asked. Kept for provenance only — the questions
   * themselves are snapshotted below, so retiring a template never changes what
   * a past panel was asked. `set null` on delete for the same reason.
   */
  scorecardTemplateId: text('scorecard_template_id').references((): AnyPgColumn => scorecardTemplate.id, { onDelete: 'set null' }),
  /**
   * The criteria as of the moment the template was attached. This is the
   * evaluation record: two interviewers can only be compared if it is provable
   * they answered the same questions, and a template edited next month must not
   * be able to rewrite that.
   */
  scorecardCriteria: jsonb('scorecard_criteria').$type<ScorecardCriterionSnapshot[]>(),
  /** Snapshot of the template's scale. Null when no scorecard is attached. */
  scorecardScaleMax: integer('scorecard_scale_max'),
  scorecardScaleLabels: jsonb('scorecard_scale_labels').$type<string[]>(),
  /**
   * When the panel's answers became readable to everyone on it. Set
   * automatically as the last scorecard is submitted, or manually by an admin
   * when a panellist is never going to submit one. Null = still blind.
   */
  scorecardsRevealedAt: timestamp('scorecards_revealed_at'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, (t) => ([
  index('interview_organization_id_idx').on(t.organizationId),
  index('interview_application_id_idx').on(t.applicationId),
  index('interview_scheduled_at_idx').on(t.scheduledAt),
  index('interview_status_idx').on(t.status),
  index('interview_created_by_id_idx').on(t.createdById),
]))

// ─────────────────────────────────────────────
// Self-service interview booking
// ─────────────────────────────────────────────

export const interviewBookingRequestStatusEnum = pgEnum('interview_booking_request_status', [
  'open', 'booked', 'declined', 'cancelled', 'expired',
])

/**
 * A recruiter's offer of interview times the candidate books from themselves.
 *
 * The request holds everything the interview will need (title, format,
 * duration, interviewers, note) plus the concrete start times on offer. The
 * candidate opens a signed link, picks one, and the `interview` row is created
 * at that moment with `bookedByCandidateAt` set and `interviewId` linked back
 * here. The booking link and the candidate's pick both flow through the
 * application's candidate conversation so the whole exchange stays in one
 * thread. `expired` is derived on read from `expiresAt` and the remaining
 * future slots — see shared/interview-booking.ts.
 */
export const interviewBookingRequest = pgTable('interview_booking_request', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  applicationId: text('application_id').notNull().references(() => application.id, { onDelete: 'cascade' }),
  createdById: text('created_by_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  type: interviewTypeEnum('type').notNull().default('video'),
  duration: integer('duration').notNull().default(60),
  location: text('location'),
  /** Internal notes copied onto the interview when it is booked. */
  notes: text('notes'),
  /** Optional recruiter-written note included in the candidate-facing request. */
  personalNote: text('personal_note'),
  interviewers: jsonb('interviewers').$type<string[]>(),
  /** IANA timezone the availability was described in. */
  timezone: text('timezone').notNull().default('UTC'),
  /** Offered start times as ISO 8601 UTC strings, sorted ascending. */
  slots: jsonb('slots').$type<string[]>().notNull(),
  /**
   * Minimum hours between "now" and a bookable slot. Applied when the slots
   * are generated and re-applied on every candidate-facing read and on the
   * booking itself, so a long-running request can't be booked minutes ahead.
   */
  minNoticeHours: integer('min_notice_hours').notNull().default(INTERVIEW_BOOKING_DEFAULT_MIN_NOTICE_HOURS),
  /** Recruiter chose to hide times their connected calendar marks busy. */
  excludeBusy: boolean('exclude_busy').notNull().default(false),
  /** Create a connected-calendar event for the creator once a time is booked. */
  calendarSync: boolean('calendar_sync').notNull().default(true),
  status: interviewBookingRequestStatusEnum('status').notNull().default('open'),
  /** After this the link shows an expired page and no slot can be booked. */
  expiresAt: timestamp('expires_at').notNull(),
  /** When the booking link was last delivered to the candidate. */
  sentAt: timestamp('sent_at'),
  /** The interview created when the candidate booked. */
  interviewId: text('interview_id').references(() => interview.id, { onDelete: 'set null' }),
  bookedSlot: timestamp('booked_slot'),
  bookedAt: timestamp('booked_at'),
  /** Candidate said none of the offered times work. */
  declinedAt: timestamp('declined_at'),
  candidateNote: text('candidate_note'),
  cancelledAt: timestamp('cancelled_at'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, (t) => ([
  index('interview_booking_request_organization_id_idx').on(t.organizationId, t.status),
  index('interview_booking_request_application_id_idx').on(t.applicationId),
  index('interview_booking_request_created_by_id_idx').on(t.createdById),
  index('interview_booking_request_interview_id_idx').on(t.interviewId),
]))

// ─────────────────────────────────────────────
// Interview scorecards
// ─────────────────────────────────────────────
// The evaluation model. See shared/scorecards.ts for the full rationale; the
// short version is that everything below exists so two interviewers answer the
// same questions on the same scale, and neither can read the other before
// committing to their own answer.

export const scorecardStatusEnum = pgEnum('scorecard_status', SCORECARD_STATUSES)

export const scorecardRecommendationEnum = pgEnum('scorecard_recommendation', SCORECARD_RECOMMENDATIONS)

/**
 * A reusable rubric: the questions a panel is asked and the scale they answer on.
 *
 * `jobId` null = an org-wide template in the library. Set = a rubric written for
 * one role, which is the common case once a team has run a loop or two and
 * knows what actually predicts success in that job.
 *
 * Templates are versioned by snapshot rather than by row: attaching one to an
 * interview copies its criteria (see `interview.scorecardCriteria`), so editing
 * a template is always safe and never disturbs a panel already in flight.
 */
export const scorecardTemplate = pgTable('scorecard_template', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  /** Null = available to every job in the org. */
  jobId: text('job_id').references(() => job.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  description: text('description'),
  /** Scores run 1..scaleMax. Default 4 — an even scale with no middle box. */
  scaleMax: integer('scale_max').notNull().default(SCORECARD_DEFAULT_SCALE_MAX),
  /** One label per point on the scale, or null to show bare numbers. */
  scaleLabels: jsonb('scale_labels').$type<string[]>(),
  /** Offered first when attaching a scorecard to an interview. */
  isDefault: boolean('is_default').notNull().default(false),
  /** Archived templates stay attached to past interviews but are not offered. */
  archivedAt: timestamp('archived_at'),
  createdById: text('created_by_id').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, (t) => ([
  index('scorecard_template_organization_id_idx').on(t.organizationId),
  index('scorecard_template_job_id_idx').on(t.jobId),
  // At most one org-wide default. Job templates are picked by job, so they need
  // no equivalent guard.
  uniqueIndex('scorecard_template_org_default_idx')
    .on(t.organizationId)
    .where(sql`${t.isDefault} = true and ${t.jobId} is null and ${t.archivedAt} is null`),
]))

/** One question on a template. Ratings are stored against `key`, not `id`. */
export const scorecardTemplateCriterion = pgTable('scorecard_template_criterion', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  templateId: text('template_id').notNull().references(() => scorecardTemplate.id, { onDelete: 'cascade' }),
  /** Stable slug derived from the title; survives a rename. */
  key: text('key').notNull(),
  title: text('title').notNull(),
  /**
   * What "meets the bar" looks like for this criterion. The single highest-value
   * field on the template: without it two interviewers use the same numbers to
   * mean different things and the comparison is theatre.
   */
  description: text('description'),
  displayOrder: integer('display_order').notNull().default(0),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, (t) => ([
  index('scorecard_template_criterion_organization_id_idx').on(t.organizationId),
  // Also serves lookups by template alone — template_id leads the index.
  uniqueIndex('scorecard_template_criterion_key_idx').on(t.templateId, t.key),
]))

/**
 * One interviewer's evaluation of one interview.
 *
 * A row exists from the moment the panel is set, in `pending` state — the panel
 * is the set of rows, so "who still owes us an opinion" is a query rather than a
 * guess. `submittedAt` is the point of no return: after it the answers are
 * locked and become readable to the rest of the panel.
 *
 * `applicationId` is denormalized off the interview so the application-level
 * roll-up ("everything anyone concluded about this candidate") is one indexed
 * read instead of a join through every interview.
 */
export const interviewScorecard = pgTable('interview_scorecard', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  interviewId: text('interview_id').notNull().references(() => interview.id, { onDelete: 'cascade' }),
  applicationId: text('application_id').notNull().references(() => application.id, { onDelete: 'cascade' }),
  /** The interviewer. Only org members can hold a scorecard — see the API. */
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  status: scorecardStatusEnum('status').notNull().default('pending'),
  /** The hire question, asked separately from the criteria. */
  recommendation: scorecardRecommendationEnum('recommendation'),
  /** Free-text conclusion: what the numbers do not carry. */
  summary: text('summary'),
  /**
   * Set once, when the interviewer commits. Also the gate on the blind: the
   * server refuses to serialize anyone else's answers to a user whose own row
   * still has this null.
   */
  submittedAt: timestamp('submitted_at'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, (t) => ([
  index('interview_scorecard_organization_id_idx').on(t.organizationId),
  // The application roll-up reads every round's scorecards in one go.
  index('interview_scorecard_application_id_idx').on(t.applicationId),
  index('interview_scorecard_user_id_idx').on(t.userId),
  // One scorecard per interviewer per interview. This is what makes "have you
  // submitted yours?" a single lookup, and it is the uniqueness the blind rests
  // on. It also serves lookups by interview alone, which lead on the same column.
  uniqueIndex('interview_scorecard_interview_user_idx').on(t.interviewId, t.userId),
]))

/**
 * One interviewer's answer to one criterion.
 *
 * `score` is nullable on purpose: "I did not get to assess this" is a real and
 * useful answer, and is not the same as a low score. Only non-null scores enter
 * an average.
 */
export const scorecardRating = pgTable('scorecard_rating', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  scorecardId: text('scorecard_id').notNull().references(() => interviewScorecard.id, { onDelete: 'cascade' }),
  /** Matches a key in `interview.scorecardCriteria`. Not an FK — the criteria
   *  live in the interview's JSONB snapshot, which is the point of the snapshot. */
  criterionKey: text('criterion_key').notNull(),
  /** 1..interview.scorecardScaleMax, or null for "not assessed". */
  score: integer('score'),
  /** The evidence behind the number. */
  comment: text('comment'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, (t) => ([
  index('scorecard_rating_organization_id_idx').on(t.organizationId),
  // Also serves the by-scorecard fetch — scorecard_id leads the index.
  uniqueIndex('scorecard_rating_scorecard_criterion_idx').on(t.scorecardId, t.criterionKey),
]))

// ─────────────────────────────────────────────
// Application reviews (grants)
// ─────────────────────────────────────────────
// A grants panel scores the written application itself: there is no meeting,
// nothing is sent to the applicant, and the rubric asks about the proposal,
// not whether to hire someone. The blind is the same as for interview
// scorecards (see shared/scorecards.ts): a reviewer cannot read anyone else's
// scores until they have submitted their own.

/**
 * The review panel of one application: the rubric it is scored against,
 * frozen at the moment the panel was set up, and when the panel's scores
 * became readable to everyone on it.
 */
export const applicationReviewPanel = pgTable('application_review_panel', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  applicationId: text('application_id').notNull().references(() => application.id, { onDelete: 'cascade' }),
  /** Provenance only; the questions are snapshotted below. */
  templateId: text('template_id').references(() => scorecardTemplate.id, { onDelete: 'set null' }),
  criteria: jsonb('criteria').$type<ScorecardCriterionSnapshot[]>().notNull(),
  scaleMax: integer('scale_max').notNull().default(SCORECARD_DEFAULT_SCALE_MAX),
  scaleLabels: jsonb('scale_labels').$type<string[]>(),
  /** Set when the last reviewer submits, or when staff reveal early. */
  revealedAt: timestamp('revealed_at'),
  createdById: text('created_by_id').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, (t) => ([
  index('application_review_panel_organization_id_idx').on(t.organizationId),
  uniqueIndex('application_review_panel_application_idx').on(t.applicationId),
]))

/** One reviewer's review of one application. Pending until submitted, then locked. */
export const applicationReview = pgTable('application_review', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  panelId: text('panel_id').notNull().references(() => applicationReviewPanel.id, { onDelete: 'cascade' }),
  applicationId: text('application_id').notNull().references(() => application.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  status: scorecardStatusEnum('status').notNull().default('pending'),
  /** Overall comment: what the numbers do not carry. */
  summary: text('summary'),
  submittedAt: timestamp('submitted_at'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, (t) => ([
  index('application_review_organization_id_idx').on(t.organizationId),
  index('application_review_application_id_idx').on(t.applicationId),
  index('application_review_user_id_idx').on(t.userId),
  uniqueIndex('application_review_panel_user_idx').on(t.panelId, t.userId),
]))

/** One reviewer's score and note on one criterion. A null score is "not assessed". */
export const applicationReviewRating = pgTable('application_review_rating', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  reviewId: text('review_id').notNull().references(() => applicationReview.id, { onDelete: 'cascade' }),
  criterionKey: text('criterion_key').notNull(),
  score: integer('score'),
  comment: text('comment'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, (t) => ([
  index('application_review_rating_organization_id_idx').on(t.organizationId),
  uniqueIndex('application_review_rating_review_criterion_idx').on(t.reviewId, t.criterionKey),
]))

// ─────────────────────────────────────────────
// Email Templates
// ─────────────────────────────────────────────

/**
 * Reusable email templates for interview invitations.
 * Each org can create custom templates or use the system defaults.
 * Template body supports placeholder variables like {{candidateName}}, {{jobTitle}}, etc.
 */
export const emailTemplate = pgTable('email_template', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  subject: text('subject').notNull(),
  body: text('body').notNull(),
  createdById: text('created_by_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, (t) => ([
  index('email_template_organization_id_idx').on(t.organizationId),
  index('email_template_created_by_id_idx').on(t.createdById),
]))

// ─────────────────────────────────────────────
// Candidate Messaging
// ─────────────────────────────────────────────

/** One email thread per application, routed through an unguessable reply token. */
export const candidateConversation = pgTable('candidate_conversation', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  applicationId: text('application_id').notNull().references(() => application.id, { onDelete: 'cascade' }),
  replyToken: text('reply_token').notNull().$defaultFn(() => crypto.randomUUID().replaceAll('-', '')),
  unreadCount: integer('unread_count').notNull().default(0),
  lastMessageAt: timestamp('last_message_at'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, (t) => ([
  index('candidate_conversation_organization_id_idx').on(t.organizationId),
  uniqueIndex('candidate_conversation_application_id_idx').on(t.applicationId),
  uniqueIndex('candidate_conversation_reply_token_idx').on(t.replyToken),
  index('candidate_conversation_last_message_at_idx').on(t.organizationId, t.lastMessageAt),
]))

/** Durable email content plus provider and RFC threading identities. */
export const candidateMessage = pgTable('candidate_message', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  conversationId: text('conversation_id').notNull().references(() => candidateConversation.id, { onDelete: 'cascade' }),
  direction: candidateMessageDirectionEnum('direction').notNull(),
  status: candidateMessageStatusEnum('status').notNull(),
  fromEmail: text('from_email').notNull(),
  toEmail: text('to_email').notNull(),
  subject: text('subject').notNull(),
  bodyText: text('body_text').notNull(),
  /** Distinguishes ordinary replies from interview lifecycle messages. */
  kind: text('kind').$type<CandidateMessageKind>().notNull().default('message'),
  interviewId: text('interview_id').references(() => interview.id, { onDelete: 'set null' }),
  /** Set on the booking link and the candidate's pick for a self-service request. */
  bookingRequestId: text('booking_request_id').references(() => interviewBookingRequest.id, { onDelete: 'set null' }),
  /** ICS generation/delivery is tracked independently from provider delivery. */
  calendarAttachmentStatus: text('calendar_attachment_status').$type<'not_applicable' | 'attached' | 'failed'>().notNull().default('not_applicable'),
  calendarAttachmentError: text('calendar_attachment_error'),
  calendarSequence: integer('calendar_sequence'),
  providerMessageId: text('provider_message_id'),
  internetMessageId: text('internet_message_id'),
  inReplyTo: text('in_reply_to'),
  references: jsonb('references').$type<string[]>(),
  sentById: text('sent_by_id').references(() => user.id, { onDelete: 'set null' }),
  providerStatusAt: timestamp('provider_status_at'),
  sentAt: timestamp('sent_at'),
  deliveredAt: timestamp('delivered_at'),
  failedAt: timestamp('failed_at'),
  errorCode: text('error_code'),
  errorMessage: text('error_message'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, (t) => ([
  index('candidate_message_organization_id_idx').on(t.organizationId),
  index('candidate_message_conversation_id_idx').on(t.conversationId, t.createdAt),
  index('candidate_message_interview_id_idx').on(t.interviewId, t.createdAt),
  index('candidate_message_booking_request_id_idx').on(t.bookingRequestId, t.createdAt),
  uniqueIndex('candidate_message_provider_id_idx').on(t.providerMessageId),
  uniqueIndex('candidate_message_internet_id_idx').on(t.internetMessageId),
]))

/** File metadata for message attachments. Raw bytes live in S3/MinIO. */
export const candidateMessageAttachment = pgTable('candidate_message_attachment', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  messageId: text('message_id').notNull().references(() => candidateMessage.id, { onDelete: 'cascade' }),
  storageKey: text('storage_key').notNull().unique(),
  filename: text('filename').notNull(),
  mimeType: text('mime_type').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  /** Resend attachment identity for replay-safe inbound webhook processing. */
  providerAttachmentId: text('provider_attachment_id').unique(),
  createdAt: timestamp('created_at').notNull().defaultNow(),
}, (t) => ([
  index('candidate_message_attachment_organization_id_idx').on(t.organizationId),
  index('candidate_message_attachment_message_id_idx').on(t.messageId),
]))

/** Resend delivers webhooks at least once; this table makes processing replay-safe. */
export const candidateMessageWebhookEvent = pgTable('candidate_message_webhook_event', {
  id: text('id').primaryKey(),
  type: text('type').notNull(),
  providerMessageId: text('provider_message_id'),
  occurredAt: timestamp('occurred_at').notNull(),
  processedAt: timestamp('processed_at'),
  lastError: text('last_error'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
}, (t) => ([
  index('candidate_message_webhook_provider_id_idx').on(t.providerMessageId),
  index('candidate_message_webhook_unprocessed_idx').on(t.processedAt),
]))

export const commentTargetEnum = pgEnum('comment_target', ['candidate', 'application', 'job'])

/**
 * Internal comments left by team members on candidates, applications, or jobs.
 * Scoped by organizationId for tenant isolation.
 */
export const comment = pgTable('comment', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  authorId: text('author_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  targetType: commentTargetEnum('target_type').notNull(),
  targetId: text('target_id').notNull(),
  body: text('body').notNull(),
  /**
   * A private note is visible to its author only — not to teammates, not to
   * admins or owners, and not to the assistant when someone else is asking.
   * It is how reviewers record an independent view before comparing notes.
   * Every read path filters through server/utils/commentVisibility.ts.
   * The GDPR export (candidates/[id]/export) deliberately still includes it:
   * a data-subject access request covers every note about the person.
   */
  isPrivate: boolean('is_private').notNull().default(false),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, (t) => ([
  index('comment_organization_id_idx').on(t.organizationId),
  index('comment_target_idx').on(t.targetType, t.targetId),
  index('comment_author_id_idx').on(t.authorId),
]))

// ─────────────────────────────────────────────
// Collaboration: Activity Log
// ─────────────────────────────────────────────

export const activityActionEnum = pgEnum('activity_action', [
  'created', 'updated', 'deleted', 'status_changed',
  'comment_added', 'member_invited', 'member_removed', 'member_role_changed',
  'scored',
])

// ─────────────────────────────────────────────
// AI Scoring Enums
// ─────────────────────────────────────────────

export const criterionCategoryEnum = pgEnum('criterion_category', [
  'technical', 'experience', 'soft_skills', 'education', 'culture', 'custom',
])

export const analysisRunStatusEnum = pgEnum('analysis_run_status', [
  'completed', 'failed', 'partial',
])

/** Who pays for an analysis run — see analysisRun.billingMode. */
export const analysisBillingModeEnum = pgEnum('analysis_billing_mode', [
  'platform', 'byok',
])

/**
 * Immutable audit trail for all significant actions within an organization.
 * Append-only — no UPDATE or DELETE allowed via the API.
 */
export const activityLog = pgTable('activity_log', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  // Null actor = system-generated activity (e.g. an application-rule auto status
  // change). Timeline endpoints left-join `user` and the UI renders these as
  // "System", so automated actions still appear in the audit trail.
  actorId: text('actor_id').references(() => user.id, { onDelete: 'cascade' }),
  action: activityActionEnum('action').notNull(),
  resourceType: text('resource_type').notNull(),
  resourceId: text('resource_id').notNull(),
  metadata: jsonb('metadata').$type<Record<string, unknown>>(),
  createdAt: timestamp('created_at').notNull().defaultNow(),
}, (t) => ([
  index('activity_log_organization_id_idx').on(t.organizationId),
  index('activity_log_actor_id_idx').on(t.actorId),
  index('activity_log_resource_idx').on(t.resourceType, t.resourceId),
  index('activity_log_created_at_idx').on(t.createdAt),
]))

// ─────────────────────────────────────────────
// Employee Referrals
// ─────────────────────────────────────────────

/**
 * Lifecycle of a single referral.
 *
 * `invited` covers the gap the double opt-in creates: the employee has named
 * someone, the candidate has been emailed, and nothing in the ATS belongs to
 * that person yet. Everything from `applied` onwards is derived from the
 * application's pipeline stage (see server/utils/referrals.ts) so the employee
 * and the recruiter never see two different truths.
 */
export const referralStatusEnum = pgEnum('referral_status', [
  'invited', 'applied', 'in_review', 'interviewing', 'hired',
  'not_proceeding', 'expired', 'duplicate',
])

/** Bonus lifecycle. `pending` = hired but inside the tenure window. */
export const referralRewardStatusEnum = pgEnum('referral_reward_status', [
  'none', 'pending', 'eligible', 'paid', 'void',
])

/**
 * An employee who can refer candidates.
 *
 * Deliberately not a `member`: the people worth asking for referrals are the
 * whole staff, and requiring an ATS seat for each of them is exactly the
 * friction that kills referral programs. A referrer reaches their portal
 * through an HMAC-signed link (server/utils/referral-token.ts) instead, and
 * `portalTokenVersion` is the revocation handle — bumping it invalidates every
 * link previously mailed to that person, which is what has to happen the day
 * they leave the company.
 *
 * `userId` is set when the employee also happens to be an org member, purely so
 * the dashboard can show the two identities as one person.
 */
export const referrer = pgTable('referrer', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  /** Set only when this employee is also an ATS user */
  userId: text('user_id').references(() => user.id, { onDelete: 'set null' }),
  name: text('name').notNull(),
  /** Lowercased work address — the portal link is mailed here */
  email: text('email').notNull(),
  department: text('department'),
  /** Soft off-switch. Inactive referrers keep their history but lose the portal. */
  isActive: boolean('is_active').notNull().default(true),
  /** Bumped to revoke every portal link previously issued to this referrer */
  portalTokenVersion: integer('portal_token_version').notNull().default(0),
  /** Last time the portal link was mailed out */
  invitedAt: timestamp('invited_at'),
  /** Last time the portal was opened — how you tell a live program from a dead one */
  lastActiveAt: timestamp('last_active_at'),
  createdById: text('created_by_id').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, (t) => ([
  index('referrer_organization_id_idx').on(t.organizationId),
  uniqueIndex('referrer_org_email_idx').on(t.organizationId, t.email),
  index('referrer_user_id_idx').on(t.userId),
]))

/**
 * One referral: employee X put forward person Y for role Z.
 *
 * Holds the referred person's contact details before they exist as a candidate,
 * which makes this table personal data about someone who has not yet dealt with
 * the organization at all. Two consequences are load-bearing:
 *
 *   • The submission never creates a candidate. The candidate is emailed and
 *     applies themselves, so the ATS record is created by the data subject
 *     (GDPR Art. 14 stays satisfiable). `candidateId` fills in at that point.
 *   • `expiresAt` bounds how long an unconverted referral is kept, and erasure
 *     matches these rows by email as well as by id (server/utils/erasure.ts) —
 *     a referral that never converted has no candidate row to cascade from.
 */
export const referral = pgTable('referral', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  referrerId: text('referrer_id').notNull().references(() => referrer.id, { onDelete: 'cascade' }),
  /** The role this person was referred for. Null = general talent referral. */
  jobId: text('job_id').references(() => job.id, { onDelete: 'cascade' }),
  /** Filled in when the referred person applies */
  candidateId: text('candidate_id').references(() => candidate.id, { onDelete: 'cascade' }),
  applicationId: text('application_id').references(() => application.id, { onDelete: 'set null' }),
  candidateFirstName: text('candidate_first_name').notNull(),
  candidateLastName: text('candidate_last_name').notNull(),
  /** Lowercased — the join key between an invite and the application that follows */
  candidateEmail: text('candidate_email').notNull(),
  candidatePhone: text('candidate_phone'),
  /** How the employee knows them, e.g. "Former colleague at Acme" */
  relationship: text('relationship'),
  /** The employee's pitch. Visible to recruiters, never to the candidate. */
  note: text('note'),
  status: referralStatusEnum('status').notNull().default('invited'),
  rewardStatus: referralRewardStatusEnum('reward_status').notNull().default('none'),
  /** Snapshot of the bonus at hire time — later policy changes must not restate a promise */
  rewardAmount: integer('reward_amount'),
  rewardCurrency: text('reward_currency'),
  rewardNote: text('reward_note'),
  /** When the tenure window closes and the bonus becomes payable */
  rewardDueAt: timestamp('reward_due_at'),
  rewardPaidAt: timestamp('reward_paid_at'),
  appliedAt: timestamp('applied_at'),
  hiredAt: timestamp('hired_at'),
  /** End of the attribution window — after this, an application is not this referral's */
  expiresAt: timestamp('expires_at'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, (t) => ([
  index('referral_organization_id_idx').on(t.organizationId),
  index('referral_referrer_id_idx').on(t.referrerId),
  index('referral_job_id_idx').on(t.jobId),
  index('referral_candidate_id_idx').on(t.candidateId),
  index('referral_application_id_idx').on(t.applicationId),
  // Serves apply-time matching: "is there a live invite for this address?"
  index('referral_org_email_status_idx').on(t.organizationId, t.candidateEmail, t.status),
  index('referral_org_status_idx').on(t.organizationId, t.status),
]))

// ─────────────────────────────────────────────
// Source Tracking
// ─────────────────────────────────────────────

/**
 * Well-known source identifiers for major job boards and channels.
 * `custom` allows organizations to create their own named sources.
 */
export const sourceChannelEnum = pgEnum('source_channel', [
  'linkedin', 'indeed', 'glassdoor', 'ziprecruiter', 'monster',
  'handshake', 'angellist', 'wellfound', 'dice', 'stackoverflow',
  'weworkremotely', 'remoteok', 'builtin', 'hired', 'lever',
  'greenhouse_board', 'google_jobs', 'facebook', 'twitter', 'instagram',
  'tiktok', 'reddit', 'referral', 'career_site', 'email',
  'event', 'agency', 'direct', 'other', 'custom',
  // Aggregators that ingest the platform-wide /jobs.xml feed. Applications
  // arriving from them are attributed via the utm_source stamped into the feed.
  'jooble', 'adzuna', 'careerjet', 'talent_com', 'jobsora',
  'jora', 'whatjobs', 'whatsapp',
  // The org's own open application. Its own channel rather than folded into
  // `career_site` because the whole commercial argument for the feature is
  // "count the hires that came from it" — and a number you cannot separate
  // from the rest of the career page is a number you cannot sell.
  'open_application',
])

/**
 * One row per served `/jobs.xml` request — the delivery receipt for job board
 * syndication.
 *
 * Feed distribution is pull-based, so without this table there is no record
 * anywhere that a board ever collected anything: not for the recruiter asking
 * "is my role actually out there?", and not for us when an aggregator quietly
 * stops fetching because the publisher account was suspended. A board going
 * silent is invisible until applications dry up, which is far too late.
 *
 * Untagged fetches (`board` null — a browser, a monitor, an unknown crawler)
 * are logged too, but the Promote tab reads only tagged ones. Each aggregator
 * is given its own `?board=` URL at submission time, so anything arriving
 * without one is not a board we can make a claim about.
 */
export const feedFetch = pgTable('feed_fetch', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  /** `FEED_BOARDS` key from `?board=`, or null for an untagged request. */
  board: text('board'),
  /** How many jobs the response carried. Zero is the signal worth alerting on. */
  jobCount: integer('job_count').notNull(),
  userAgent: text('user_agent'),
  /**
   * Crawler infrastructure, not a person — this endpoint serves aggregators,
   * never candidates. It is the only way to tell two fetchers apart when one
   * of them forgets its `?board=` tag.
   */
  ipAddress: text('ip_address'),
  /** Time spent building the feed, to catch it degrading before a board times out. */
  durationMs: integer('duration_ms'),
  fetchedAt: timestamp('fetched_at').notNull().defaultNow(),
}, (t) => ([
  // Serves the only read this table has: newest fetch per board.
  index('feed_fetch_board_fetched_at_idx').on(t.board, t.fetchedAt.desc()),
  index('feed_fetch_fetched_at_idx').on(t.fetchedAt.desc()),
]))

/**
 * Tracking links generated by recruiters to attribute candidate sources.
 * Each link produces a unique campaign code appended as `?ref=CODE` to the
 * public job page or global careers page. When a candidate applies through
 * a tracked link, the application records the source.
 */
export const trackingLink = pgTable('tracking_link', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  /** Optional — links may be org-wide (null) or scoped to a single job */
  jobId: text('job_id').references(() => job.id, { onDelete: 'cascade' }),
  /**
   * Set on an employee's personal referral link. Every application arriving
   * through it is attributed to that employee, so referral attribution reuses
   * the click/apply counters and reports this table already maintains rather
   * than growing a parallel set of its own.
   */
  referrerId: text('referrer_id').references(() => referrer.id, { onDelete: 'cascade' }),
  /** Canonical source channel */
  channel: sourceChannelEnum('channel').notNull().default('custom'),
  /** Human-readable label, e.g. "LinkedIn Spring Campaign" */
  name: text('name').notNull(),
  /** Unique short code used in ?ref=CODE — generated from crypto */
  code: text('code').notNull().unique(),
  /** Standard UTM parameters captured for external analytics */
  utmSource: text('utm_source'),
  utmMedium: text('utm_medium'),
  utmCampaign: text('utm_campaign'),
  utmTerm: text('utm_term'),
  utmContent: text('utm_content'),
  /** Aggregate counters (incremented on each click/application) */
  clickCount: integer('click_count').notNull().default(0),
  applicationCount: integer('application_count').notNull().default(0),
  /** Soft-disabled — deactivated links stop incrementing counts */
  isActive: boolean('is_active').notNull().default(true),
  createdById: text('created_by_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, (t) => ([
  index('tracking_link_organization_id_idx').on(t.organizationId),
  index('tracking_link_job_id_idx').on(t.jobId),
  index('tracking_link_code_idx').on(t.code),
  index('tracking_link_channel_idx').on(t.channel),
  index('tracking_link_referrer_id_idx').on(t.referrerId),
]))

/**
 * Per-application source attribution — records HOW a candidate discovered
 * and applied to a job. One row per application. Populated at apply time
 * from ?ref=, ?utm_*, or Referer header.
 */
export const applicationSource = pgTable('application_source', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  applicationId: text('application_id').notNull().references(() => application.id, { onDelete: 'cascade' }),
  /** Resolved channel — normalized from tracking link, UTM, or Referer */
  channel: sourceChannelEnum('channel').notNull().default('direct'),
  /** FK to tracking_link if the application came via a tracked link */
  trackingLinkId: text('tracking_link_id').references(() => trackingLink.id, { onDelete: 'set null' }),
  /** The employee this application is credited to, when it came from a referral */
  referrerId: text('referrer_id').references(() => referrer.id, { onDelete: 'set null' }),
  /** Raw UTM query params captured from the application URL */
  utmSource: text('utm_source'),
  utmMedium: text('utm_medium'),
  utmCampaign: text('utm_campaign'),
  utmTerm: text('utm_term'),
  utmContent: text('utm_content'),
  /** Cleaned Referer header (domain only — no path/query for privacy) */
  referrerDomain: text('referrer_domain'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
}, (t) => ([
  index('application_source_organization_id_idx').on(t.organizationId),
  index('application_source_application_id_idx').on(t.applicationId),
  index('application_source_channel_idx').on(t.channel),
  index('application_source_tracking_link_id_idx').on(t.trackingLinkId),
  index('application_source_referrer_id_idx').on(t.referrerId),
  uniqueIndex('application_source_application_idx').on(t.applicationId),
]))

// ─────────────────────────────────────────────
// AI Configuration & Scoring Tables
// ─────────────────────────────────────────────

/**
 * Per-organization AI provider configuration.
 * API keys are encrypted at rest using AES-256-GCM (same as calendar tokens).
 * Each org can configure their own provider, model, and API key.
 */
export const aiConfig = pgTable('ai_config', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  /** Friendly display name shown in the picker (e.g. "GPT-4o (production)"). */
  name: text('name').notNull().default('Default'),
  provider: text('provider').notNull().default('openai'),
  model: text('model').notNull().default('gpt-4o-mini'),
  /** AES-256-GCM encrypted API key — NEVER returned to client */
  apiKeyEncrypted: text('api_key_encrypted').notNull(),
  /** Optional base URL override (e.g. for Ollama or custom endpoints) */
  baseUrl: text('base_url'),
  maxTokens: integer('max_tokens').notNull().default(4096),
  /** Price per 1M input tokens in USD (e.g. "2.50") */
  inputPricePer1m: numeric('input_price_per_1m', { precision: 10, scale: 4 }),
  /** Price per 1M output tokens in USD (e.g. "10.00") */
  outputPricePer1m: numeric('output_price_per_1m', { precision: 10, scale: 4 }),
  /** When true, this configuration is used by the chatbot when no per-conversation override is set. At most one row per org. */
  isDefaultChatbot: boolean('is_default_chatbot').notNull().default(false),
  /** When true, this configuration is used for applicant analysis (manual + auto). At most one row per org. */
  isDefaultAnalysis: boolean('is_default_analysis').notNull().default(false),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, (t) => ([
  index('ai_config_organization_id_idx').on(t.organizationId),
  // Partial unique indexes enforce at most one default per purpose per org.
  uniqueIndex('ai_config_default_chatbot_idx').on(t.organizationId).where(sql`${t.isDefaultChatbot} = true`),
  uniqueIndex('ai_config_default_analysis_idx').on(t.organizationId).where(sql`${t.isDefaultAnalysis} = true`),
]))

/**
 * Per-organization overrides for the platform-paid OpenRouter fallback.
 * This deliberately does not store an API key: the key remains server-owned,
 * so analysis runs through this config stay `billingMode = platform`.
 */
export const platformAiConfig = pgTable('platform_ai_config', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  name: text('name').notNull().default('Platform (OpenRouter)'),
  provider: text('provider').notNull().default('openrouter'),
  model: text('model').notNull().default('openai/gpt-5.4-mini'),
  maxTokens: integer('max_tokens').notNull().default(4096),
  inputPricePer1m: numeric('input_price_per_1m', { precision: 10, scale: 4 }),
  outputPricePer1m: numeric('output_price_per_1m', { precision: 10, scale: 4 }),
  isDefaultAnalysis: boolean('is_default_analysis').notNull().default(true),
  /**
   * Whether the platform engine powers the assistant when the org has pinned no
   * BYOK chatbot config. Defaults true so a Solo org that never opens Settings →
   * AI still has a working assistant on our OpenRouter key.
   */
  isDefaultChatbot: boolean('is_default_chatbot').notNull().default(true),
  isEnabled: boolean('is_enabled').notNull().default(true),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, (t) => ([
  uniqueIndex('platform_ai_config_organization_id_idx').on(t.organizationId),
]))

/**
 * Per-job scoring criteria. Each criterion defines one dimension of evaluation.
 * Weights are user-adjustable via sliders and used to compute weighted composite scores.
 */
export const scoringCriterion = pgTable('scoring_criterion', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  jobId: text('job_id').notNull().references(() => job.id, { onDelete: 'cascade' }),
  key: text('key').notNull(),
  name: text('name').notNull(),
  description: text('description'),
  category: criterionCategoryEnum('category').notNull().default('custom'),
  maxScore: integer('max_score').notNull().default(10),
  /** Weight from 0–100, used by sliders. Default 50 = neutral. */
  weight: integer('weight').notNull().default(50),
  displayOrder: integer('display_order').notNull().default(0),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, (t) => ([
  index('scoring_criterion_organization_id_idx').on(t.organizationId),
  index('scoring_criterion_job_id_idx').on(t.jobId),
  uniqueIndex('scoring_criterion_job_key_idx').on(t.jobId, t.key),
]))

/**
 * Per-job automation rules that read a candidate's application-form answers and
 * automatically set the application status on submit ("knockout questions").
 *
 * `conditions` is a JSONB array of { questionId, operator, value }. The rule
 * fires when its conditions satisfy `matchType` (all = AND, any = OR); the first
 * enabled matching rule (by displayOrder) applies its `action`. See
 * shared/application-rules.ts for the operator catalogue and the evaluator.
 *
 * Condition `questionId`s are NOT enforced by a foreign key (they live inside
 * JSONB). Deleting a question leaves a dangling reference; the evaluator treats
 * an unknown question as non-matching and the builder UI surfaces it for cleanup.
 */
export const ruleMatchTypeEnum = pgEnum('rule_match_type', ['all', 'any'])

export const applicationRule = pgTable('application_rule', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  jobId: text('job_id').notNull().references(() => job.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  matchType: ruleMatchTypeEnum('match_type').notNull().default('all'),
  /**
   * Key of the pipeline stage a matching application is moved to. Tied to
   * `pipeline_stage` by the composite foreign key below; deleting a stage
   * re-points its rules in the same transaction (see pipeline-stages API).
   */
  action: text('action').notNull().default('rejected'),
  enabled: boolean('enabled').notNull().default(true),
  conditions: jsonb('conditions').$type<import('../../../shared/application-rules').RuleCondition[]>().notNull().default([]),
  displayOrder: integer('display_order').notNull().default(0),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, (t) => ([
  index('application_rule_organization_id_idx').on(t.organizationId),
  index('application_rule_job_id_idx').on(t.jobId),
  foreignKey({
    name: 'application_rule_stage_fk',
    columns: [t.organizationId, t.action],
    foreignColumns: [pipelineStage.organizationId, pipelineStage.key],
  }).onDelete('restrict').onUpdate('cascade'),
]))

/**
 * Individual criterion scores computed by AI for each application.
 * Stores the raw AI output including evidence and confidence.
 */
export const criterionScore = pgTable('criterion_score', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  applicationId: text('application_id').notNull().references(() => application.id, { onDelete: 'cascade' }),
  criterionKey: text('criterion_key').notNull(),
  maxScore: integer('max_score').notNull(),
  applicantScore: integer('applicant_score').notNull(),
  /** Confidence from 0 to 100 (%). */
  confidence: integer('confidence').notNull(),
  evidence: text('evidence').notNull(),
  strengths: jsonb('strengths').$type<string[]>(),
  gaps: jsonb('gaps').$type<string[]>(),
  createdAt: timestamp('created_at').notNull().defaultNow(),
}, (t) => ([
  index('criterion_score_organization_id_idx').on(t.organizationId),
  index('criterion_score_application_id_idx').on(t.applicationId),
  uniqueIndex('criterion_score_app_criterion_idx').on(t.applicationId, t.criterionKey),
]))

/**
 * Audit trail for each AI scoring run. Captures the rubric snapshot,
 * model used, token usage, and the raw LLM response for debugging.
 */
export const analysisRun = pgTable('analysis_run', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  applicationId: text('application_id').notNull().references(() => application.id, { onDelete: 'cascade' }),
  status: analysisRunStatusEnum('status').notNull().default('completed'),
  /** Provider + model used for this run */
  provider: text('provider').notNull(),
  model: text('model').notNull(),
  /** Snapshot of criteria at score time for audit trail */
  criteriaSnapshot: jsonb('criteria_snapshot').$type<Record<string, unknown>[]>(),
  /** Composite weighted score (0–100) */
  compositeScore: integer('composite_score'),
  /** Token usage for cost tracking */
  promptTokens: integer('prompt_tokens'),
  completionTokens: integer('completion_tokens'),
  /**
   * Frozen cost of this run in micro-dollars (1e-6 USD), computed at write time
   * from the central price table (utils/ai/pricing.ts). Null when the model is
   * unpriced. Summed by the budget gate; never recomputed from mutable config.
   */
  costUsdMicros: integer('cost_usd_micros'),
  /**
   * Who pays for this run: `platform` = our OpenRouter key (counts against the
   * org's monthly budget + the global daily kill-switch); `byok` = the org's own
   * API key (never budget-capped — it's their bill, we only track it).
   */
  billingMode: analysisBillingModeEnum('billing_mode').notNull().default('byok'),
  /**
   * Raw LLM response, for debugging. Currently written only by the seed script —
   * no production path populates it.
   *
   * NOTE: nothing sanitizes this column. It previously claimed "sanitized — no
   * PII stored", which was a comment, not a control: a model response quotes the
   * CV it was given, so any debug write here would persist candidate personal
   * data under a column asserting it holds none. If you start writing it, strip
   * the content first — and keep it in the Art. 15 export, which already covers
   * analysis runs.
   */
  rawResponse: jsonb('raw_response'),
  errorMessage: text('error_message'),
  scoredById: text('scored_by_id').references(() => user.id, { onDelete: 'cascade' }),
  createdAt: timestamp('created_at').notNull().defaultNow(),
}, (t) => ([
  index('analysis_run_organization_id_idx').on(t.organizationId),
  index('analysis_run_application_id_idx').on(t.applicationId),
  index('analysis_run_created_at_idx').on(t.createdAt),
]))

/**
 * Which product surface spent the tokens.
 *
 * Every platform-paid call that is not an analysis run needs a value here —
 * spend without a ledger row is spend the daily kill-switch cannot see. Add the
 * value before shipping the surface, not after.
 */
export const aiUsageFeatureEnum = pgEnum('ai_usage_feature', [
  'chatbot_message',
  'job_share_copy',
  'cv_contact_extraction',
  'screening_question_generation',
  'screening_question_import',
  'application_rule_generation',
  'scoring_criteria_generation',
  'career_page_generation',
])

/**
 * Spend ledger for platform-paid LLM calls that are NOT analysis runs.
 *
 * The budget gate (utils/ai/budget.ts) originally summed `analysisRun` alone,
 * which worked while every platform-paid call scored an application. The
 * assistant broke that assumption: its turns have no `applicationId` (a NOT NULL
 * FK on analysisRun), so they cannot be recorded there, and spend the gate can't
 * see is spend it can't cap. Every non-analysis platform call lands here instead
 * and the gate sums both tables.
 *
 * BYOK turns are written too — it's the org's own bill, so it never counts
 * against a cap, but the usage stays visible.
 */
export const aiUsageEvent = pgTable('ai_usage_event', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  userId: text('user_id').references(() => user.id, { onDelete: 'set null' }),
  feature: aiUsageFeatureEnum('feature').notNull(),
  provider: text('provider').notNull(),
  model: text('model').notNull(),
  promptTokens: integer('prompt_tokens'),
  completionTokens: integer('completion_tokens'),
  /** Frozen µ$ cost, same convention as analysisRun.costUsdMicros. */
  costUsdMicros: integer('cost_usd_micros'),
  /**
   * Frozen credit charge for an assistant turn — the customer-facing unit, and
   * what the chatbot allowance gate sums. Written at the same moment as
   * costUsdMicros and never recomputed, so retuning the µ$-per-credit rate
   * cannot restate anyone's past balance.
   *
   * Non-null for every chatbot turn: a row starts at the up-front estimate and
   * is reconciled to actual when the stream ends. Null only on non-chatbot
   * features, which are metered in dollars instead.
   */
  creditsCharged: integer('credits_charged'),
  billingMode: analysisBillingModeEnum('billing_mode').notNull().default('byok'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
}, (t) => ([
  // The budget gate's hot path: platform spend for one org since a timestamp.
  index('ai_usage_event_org_billing_created_idx')
    .on(t.organizationId, t.billingMode, t.createdAt),
  // The global daily kill-switch scans across all orgs.
  index('ai_usage_event_billing_created_idx').on(t.billingMode, t.createdAt),
  // The chatbot credit gate: one org's turns since a timestamp, any billing
  // mode (a free org's BYOK turns still spend its grant).
  index('ai_usage_event_org_feature_created_idx')
    .on(t.organizationId, t.feature, t.createdAt),
]))

// ─────────────────────────────────────────────
// Recruiter Notifications (outbox + preferences + suppression)
// ─────────────────────────────────────────────
//
// Reliable, long-term recruiter notification engine. Domain events are written
// to `notificationOutbox` (ideally in the same tx as the triggering write so an
// event is never lost), and a scheduled worker drains it, sends via Resend, and
// retries with backoff. See server/utils/notifications/.

/** Recruiter-facing events. New producers plug into the same engine. */
export const notificationTypeEnum = pgEnum('notification_type', [
  'candidate_replied', 'application_created', 'interview_response',
])
/** How a single outbox row is delivered — immediately, or rolled into a daily digest. */
export const notificationCadenceEnum = pgEnum('notification_cadence', ['instant', 'digest'])
/** Per-recipient, per-type choice. `off` suppresses the event entirely for that user. */
export const notificationChannelModeEnum = pgEnum('notification_channel_mode', ['instant', 'digest', 'off'])
/** Outbox lifecycle: pending → sent | skipped | dead (past max retries). */
export const notificationOutboxStatusEnum = pgEnum('notification_outbox_status', [
  'pending', 'sent', 'skipped', 'dead',
])
/** Why an address was suppressed — a hard bounce or a spam complaint. */
export const emailSuppressionReasonEnum = pgEnum('email_suppression_reason', ['bounce', 'complaint'])

/**
 * Durable, at-least-once notification queue. One row per recipient per event.
 *
 * `dedupeKey` is `<event-scoped key>:<recipientUserId>` so re-enqueuing the same
 * event is a no-op (unique index + onConflictDoNothing), while distinct recipients
 * each get their own row. The worker pulls `status='pending'` rows whose
 * `nextAttemptAt` has elapsed; `providerMessageId` links Resend delivery webhooks
 * back to the row.
 */
export const notificationOutbox = pgTable('notification_outbox', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  recipientUserId: text('recipient_user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  recipientEmail: text('recipient_email').notNull(),
  /**
   * Candidate whose personal data is embedded in `payload` (name, and for
   * replies a message preview). Nullable because not every notification type is
   * candidate-derived. `cascade` is deliberate: Art. 17 erasure must take the
   * queued email with it, and `eraseCandidates` also deletes these rows
   * explicitly so they appear in the erasure counts and dry-run output.
   */
  candidateId: text('candidate_id').references(() => candidate.id, { onDelete: 'cascade' }),
  type: notificationTypeEnum('type').notNull(),
  cadence: notificationCadenceEnum('cadence').notNull(),
  /** Idempotency key: `<event key>:<recipientUserId>`. Globally unique. */
  dedupeKey: text('dedupe_key').notNull(),
  /** Rendering context for the template (candidate name, job title, deep-link ids, …). */
  payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
  status: notificationOutboxStatusEnum('status').notNull().default('pending'),
  attempts: integer('attempts').notNull().default(0),
  nextAttemptAt: timestamp('next_attempt_at').notNull().defaultNow(),
  /** Digest grouping key (YYYY-MM-DD, recipient timezone-agnostic v1). NULL for instant rows. */
  digestBucket: text('digest_bucket'),
  /** Resend message id — set on send, used by the delivery webhook to update status. */
  providerMessageId: text('provider_message_id'),
  sentAt: timestamp('sent_at'),
  failedAt: timestamp('failed_at'),
  lastError: text('last_error'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, (t) => ([
  uniqueIndex('notification_outbox_dedupe_key_idx').on(t.dedupeKey),
  // Drives cadence-specific pending-row pulls without indexing terminal rows.
  index('notification_outbox_pull_idx').on(t.cadence, t.nextAttemptAt)
    .where(sql`${t.status} = 'pending'`),
  // Webhook lookup by provider message id (partial: only rows that have been sent).
  uniqueIndex('notification_outbox_provider_id_idx').on(t.providerMessageId).where(sql`${t.providerMessageId} is not null`),
  index('notification_outbox_organization_id_idx').on(t.organizationId),
  index('notification_outbox_candidate_id_idx').on(t.candidateId),
  index('notification_outbox_digest_idx').on(t.organizationId, t.recipientUserId, t.digestBucket),
]))

/**
 * Per-recipient, per-type delivery preference. Absent row = the sensible default
 * resolved in code (candidate_replied/interview_response -> instant,
 * application_created -> digest). See server/utils/notifications/recipients.ts.
 */
export const notificationPreference = pgTable('notification_preference', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  type: notificationTypeEnum('type').notNull(),
  channelMode: notificationChannelModeEnum('channel_mode').notNull(),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, (t) => ([
  uniqueIndex('notification_preference_user_org_type_idx').on(t.userId, t.organizationId, t.type),
  index('notification_preference_organization_id_idx').on(t.organizationId),
]))

/**
 * Addresses we must never send to again. Fed by hard-bounce / complaint webhooks
 * and checked at recipient resolution — protects long-term sender reputation.
 */
export const emailSuppression = pgTable('email_suppression', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  email: text('email').notNull(),
  reason: emailSuppressionReasonEnum('reason').notNull(),
  createdAt: timestamp('created_at').notNull().defaultNow(),
}, (t) => ([
  uniqueIndex('email_suppression_email_idx').on(sql`lower(${t.email})`),
]))

// ─────────────────────────────────────────────
// Relations
// ─────────────────────────────────────────────

export const onboardingSurveyResponseRelations = relations(onboardingSurveyResponse, ({ one }) => ({
  user: one(user, { fields: [onboardingSurveyResponse.userId], references: [user.id] }),
  organization: one(organization, { fields: [onboardingSurveyResponse.organizationId], references: [organization.id] }),
}))

export const jobRelations = relations(job, ({ one, many }) => ({
  organization: one(organization, { fields: [job.organizationId], references: [organization.id] }),
  departmentRef: one(department, { fields: [job.departmentId], references: [department.id] }),
  members: many(jobMember),
  applications: many(application),
  questions: many(jobQuestion),
  scoringCriteria: many(scoringCriterion),
  trackingLinks: many(trackingLink),
  openApplicationAlerts: many(openApplicationAlert),
}))

export const departmentRelations = relations(department, ({ one, many }) => ({
  organization: one(organization, { fields: [department.organizationId], references: [organization.id] }),
  parent: one(department, { fields: [department.parentId], references: [department.id], relationName: 'departmentTree' }),
  children: many(department, { relationName: 'departmentTree' }),
  members: many(departmentMember),
  jobs: many(job),
}))

export const departmentMemberRelations = relations(departmentMember, ({ one }) => ({
  department: one(department, { fields: [departmentMember.departmentId], references: [department.id] }),
  user: one(user, { fields: [departmentMember.userId], references: [user.id] }),
}))

export const jobMemberRelations = relations(jobMember, ({ one }) => ({
  job: one(job, { fields: [jobMember.jobId], references: [job.id] }),
  user: one(user, { fields: [jobMember.userId], references: [user.id] }),
}))

export const openApplicationAlertRelations = relations(openApplicationAlert, ({ one }) => ({
  organization: one(organization, { fields: [openApplicationAlert.organizationId], references: [organization.id] }),
  job: one(job, { fields: [openApplicationAlert.jobId], references: [job.id] }),
  candidate: one(candidate, { fields: [openApplicationAlert.candidateId], references: [candidate.id] }),
}))

export const candidateRelations = relations(candidate, ({ one, many }) => ({
  organization: one(organization, { fields: [candidate.organizationId], references: [organization.id] }),
  applications: many(application),
  documents: many(document),
  talentBankConsents: many(talentBankConsent),
}))

export const talentBankConsentRelations = relations(talentBankConsent, ({ one }) => ({
  organization: one(organization, { fields: [talentBankConsent.organizationId], references: [organization.id] }),
  candidate: one(candidate, { fields: [talentBankConsent.candidateId], references: [candidate.id] }),
  application: one(application, { fields: [talentBankConsent.applicationId], references: [application.id] }),
}))

export const applicationRelations = relations(application, ({ one, many }) => ({
  organization: one(organization, { fields: [application.organizationId], references: [organization.id] }),
  candidate: one(candidate, { fields: [application.candidateId], references: [candidate.id] }),
  job: one(job, { fields: [application.jobId], references: [job.id] }),
  responses: many(questionResponse),
  interviews: many(interview),
  criterionScores: many(criterionScore),
  analysisRuns: many(analysisRun),
  source: one(applicationSource),
  conversation: one(candidateConversation),
  views: many(applicationView),
  privacyNotice: one(applicationPrivacyNotice),
  scorecards: many(interviewScorecard),
}))

export const applicationViewRelations = relations(applicationView, ({ one }) => ({
  organization: one(organization, { fields: [applicationView.organizationId], references: [organization.id] }),
  application: one(application, { fields: [applicationView.applicationId], references: [application.id] }),
  user: one(user, { fields: [applicationView.userId], references: [user.id] }),
}))

export const applicationPrivacyNoticeRelations = relations(applicationPrivacyNotice, ({ one }) => ({
  organization: one(organization, { fields: [applicationPrivacyNotice.organizationId], references: [organization.id] }),
  application: one(application, { fields: [applicationPrivacyNotice.applicationId], references: [application.id] }),
  candidate: one(candidate, { fields: [applicationPrivacyNotice.candidateId], references: [candidate.id] }),
}))

export const documentRelations = relations(document, ({ one }) => ({
  organization: one(organization, { fields: [document.organizationId], references: [organization.id] }),
  candidate: one(candidate, { fields: [document.candidateId], references: [candidate.id] }),
}))

export const jobQuestionRelations = relations(jobQuestion, ({ one }) => ({
  organization: one(organization, { fields: [jobQuestion.organizationId], references: [organization.id] }),
  job: one(job, { fields: [jobQuestion.jobId], references: [job.id] }),
}))

export const questionResponseRelations = relations(questionResponse, ({ one }) => ({
  organization: one(organization, { fields: [questionResponse.organizationId], references: [organization.id] }),
  application: one(application, { fields: [questionResponse.applicationId], references: [application.id] }),
  question: one(jobQuestion, { fields: [questionResponse.questionId], references: [jobQuestion.id] }),
}))

export const propertyDefinitionRelations = relations(propertyDefinition, ({ one, many }) => ({
  organization: one(organization, { fields: [propertyDefinition.organizationId], references: [organization.id] }),
  job: one(job, { fields: [propertyDefinition.jobId], references: [job.id] }),
  values: many(propertyValue),
}))

export const propertyValueRelations = relations(propertyValue, ({ one }) => ({
  organization: one(organization, { fields: [propertyValue.organizationId], references: [organization.id] }),
  definition: one(propertyDefinition, { fields: [propertyValue.propertyDefinitionId], references: [propertyDefinition.id] }),
}))

export const commentRelations = relations(comment, ({ one }) => ({
  organization: one(organization, { fields: [comment.organizationId], references: [organization.id] }),
  author: one(user, { fields: [comment.authorId], references: [user.id] }),
}))

export const activityLogRelations = relations(activityLog, ({ one }) => ({
  organization: one(organization, { fields: [activityLog.organizationId], references: [organization.id] }),
  actor: one(user, { fields: [activityLog.actorId], references: [user.id] }),
}))

export const inviteLinkRelations = relations(inviteLink, ({ one }) => ({
  organization: one(organization, { fields: [inviteLink.organizationId], references: [organization.id] }),
  createdBy: one(user, { fields: [inviteLink.createdById], references: [user.id] }),
}))

export const joinRequestRelations = relations(joinRequest, ({ one }) => ({
  user: one(user, { fields: [joinRequest.userId], references: [user.id] }),
  organization: one(organization, { fields: [joinRequest.organizationId], references: [organization.id] }),
  reviewedBy: one(user, { fields: [joinRequest.reviewedById], references: [user.id] }),
}))

export const interviewRelations = relations(interview, ({ one, many }) => ({
  organization: one(organization, { fields: [interview.organizationId], references: [organization.id] }),
  application: one(application, { fields: [interview.applicationId], references: [application.id] }),
  createdBy: one(user, { fields: [interview.createdById], references: [user.id] }),
  messages: many(candidateMessage),
  bookingRequests: many(interviewBookingRequest),
  scorecards: many(interviewScorecard),
  scorecardTemplate: one(scorecardTemplate, { fields: [interview.scorecardTemplateId], references: [scorecardTemplate.id] }),
}))

export const scorecardTemplateRelations = relations(scorecardTemplate, ({ one, many }) => ({
  organization: one(organization, { fields: [scorecardTemplate.organizationId], references: [organization.id] }),
  job: one(job, { fields: [scorecardTemplate.jobId], references: [job.id] }),
  createdBy: one(user, { fields: [scorecardTemplate.createdById], references: [user.id] }),
  criteria: many(scorecardTemplateCriterion),
}))

export const scorecardTemplateCriterionRelations = relations(scorecardTemplateCriterion, ({ one }) => ({
  organization: one(organization, { fields: [scorecardTemplateCriterion.organizationId], references: [organization.id] }),
  template: one(scorecardTemplate, { fields: [scorecardTemplateCriterion.templateId], references: [scorecardTemplate.id] }),
}))

export const interviewScorecardRelations = relations(interviewScorecard, ({ one, many }) => ({
  organization: one(organization, { fields: [interviewScorecard.organizationId], references: [organization.id] }),
  interview: one(interview, { fields: [interviewScorecard.interviewId], references: [interview.id] }),
  application: one(application, { fields: [interviewScorecard.applicationId], references: [application.id] }),
  user: one(user, { fields: [interviewScorecard.userId], references: [user.id] }),
  ratings: many(scorecardRating),
}))

export const scorecardRatingRelations = relations(scorecardRating, ({ one }) => ({
  organization: one(organization, { fields: [scorecardRating.organizationId], references: [organization.id] }),
  scorecard: one(interviewScorecard, { fields: [scorecardRating.scorecardId], references: [interviewScorecard.id] }),
}))

export const interviewBookingRequestRelations = relations(interviewBookingRequest, ({ one, many }) => ({
  organization: one(organization, { fields: [interviewBookingRequest.organizationId], references: [organization.id] }),
  application: one(application, { fields: [interviewBookingRequest.applicationId], references: [application.id] }),
  createdBy: one(user, { fields: [interviewBookingRequest.createdById], references: [user.id] }),
  interview: one(interview, { fields: [interviewBookingRequest.interviewId], references: [interview.id] }),
  messages: many(candidateMessage),
}))

export const emailTemplateRelations = relations(emailTemplate, ({ one }) => ({
  organization: one(organization, { fields: [emailTemplate.organizationId], references: [organization.id] }),
  createdBy: one(user, { fields: [emailTemplate.createdById], references: [user.id] }),
}))

export const candidateConversationRelations = relations(candidateConversation, ({ one, many }) => ({
  organization: one(organization, { fields: [candidateConversation.organizationId], references: [organization.id] }),
  application: one(application, { fields: [candidateConversation.applicationId], references: [application.id] }),
  messages: many(candidateMessage),
}))

export const candidateMessageRelations = relations(candidateMessage, ({ one, many }) => ({
  organization: one(organization, { fields: [candidateMessage.organizationId], references: [organization.id] }),
  conversation: one(candidateConversation, { fields: [candidateMessage.conversationId], references: [candidateConversation.id] }),
  sentBy: one(user, { fields: [candidateMessage.sentById], references: [user.id] }),
  interview: one(interview, { fields: [candidateMessage.interviewId], references: [interview.id] }),
  bookingRequest: one(interviewBookingRequest, { fields: [candidateMessage.bookingRequestId], references: [interviewBookingRequest.id] }),
  attachments: many(candidateMessageAttachment),
}))

export const candidateMessageAttachmentRelations = relations(candidateMessageAttachment, ({ one }) => ({
  organization: one(organization, { fields: [candidateMessageAttachment.organizationId], references: [organization.id] }),
  message: one(candidateMessage, { fields: [candidateMessageAttachment.messageId], references: [candidateMessage.id] }),
}))

export const calendarIntegrationRelations = relations(calendarIntegration, ({ one }) => ({
  user: one(user, { fields: [calendarIntegration.userId], references: [user.id] }),
}))

// ─── AI Scoring Relations ──────────────────────────────────────────

export const aiConfigRelations = relations(aiConfig, ({ one }) => ({
  organization: one(organization, { fields: [aiConfig.organizationId], references: [organization.id] }),
}))

export const scoringCriterionRelations = relations(scoringCriterion, ({ one }) => ({
  organization: one(organization, { fields: [scoringCriterion.organizationId], references: [organization.id] }),
  job: one(job, { fields: [scoringCriterion.jobId], references: [job.id] }),
}))

export const applicationRuleRelations = relations(applicationRule, ({ one }) => ({
  organization: one(organization, { fields: [applicationRule.organizationId], references: [organization.id] }),
  job: one(job, { fields: [applicationRule.jobId], references: [job.id] }),
}))

export const criterionScoreRelations = relations(criterionScore, ({ one }) => ({
  organization: one(organization, { fields: [criterionScore.organizationId], references: [organization.id] }),
  application: one(application, { fields: [criterionScore.applicationId], references: [application.id] }),
}))

export const analysisRunRelations = relations(analysisRun, ({ one }) => ({
  organization: one(organization, { fields: [analysisRun.organizationId], references: [organization.id] }),
  application: one(application, { fields: [analysisRun.applicationId], references: [application.id] }),
  scoredBy: one(user, { fields: [analysisRun.scoredById], references: [user.id] }),
}))

// ─── Source Tracking Relations ─────────────────────────────────────

export const trackingLinkRelations = relations(trackingLink, ({ one, many }) => ({
  organization: one(organization, { fields: [trackingLink.organizationId], references: [organization.id] }),
  job: one(job, { fields: [trackingLink.jobId], references: [job.id] }),
  createdBy: one(user, { fields: [trackingLink.createdById], references: [user.id] }),
  referrer: one(referrer, { fields: [trackingLink.referrerId], references: [referrer.id] }),
  applicationSources: many(applicationSource),
}))

export const applicationSourceRelations = relations(applicationSource, ({ one }) => ({
  organization: one(organization, { fields: [applicationSource.organizationId], references: [organization.id] }),
  application: one(application, { fields: [applicationSource.applicationId], references: [application.id] }),
  trackingLink: one(trackingLink, { fields: [applicationSource.trackingLinkId], references: [trackingLink.id] }),
  referrer: one(referrer, { fields: [applicationSource.referrerId], references: [referrer.id] }),
}))

// ─── Employee Referral Relations ───────────────────────────────────

export const referrerRelations = relations(referrer, ({ one, many }) => ({
  organization: one(organization, { fields: [referrer.organizationId], references: [organization.id] }),
  user: one(user, { fields: [referrer.userId], references: [user.id] }),
  referrals: many(referral),
  trackingLinks: many(trackingLink),
}))

export const referralRelations = relations(referral, ({ one }) => ({
  organization: one(organization, { fields: [referral.organizationId], references: [organization.id] }),
  referrer: one(referrer, { fields: [referral.referrerId], references: [referrer.id] }),
  job: one(job, { fields: [referral.jobId], references: [job.id] }),
  candidate: one(candidate, { fields: [referral.candidateId], references: [candidate.id] }),
  application: one(application, { fields: [referral.applicationId], references: [application.id] }),
}))

export const orgSettingsRelations = relations(orgSettings, ({ one }) => ({
  organization: one(organization, { fields: [orgSettings.organizationId], references: [organization.id] }),
}))

export const pipelineStageRelations = relations(pipelineStage, ({ one }) => ({
  organization: one(organization, { fields: [pipelineStage.organizationId], references: [organization.id] }),
}))

export const retentionAuditRelations = relations(retentionAudit, ({ one }) => ({
  organization: one(organization, { fields: [retentionAudit.organizationId], references: [organization.id] }),
}))

// ─────────────────────────────────────────────
// Chatbot — per-user persisted state
// ─────────────────────────────────────────────
// Conversations, folders and custom AI agents are PRIVATE to the creating user
// (scoped by both organizationId AND userId). The chatbot itself runs against
// org-wide data via tool calls, but the chat history and user preferences
// (custom system prompts, folder organisation) never leak between users.

export const chatbotMessageRoleEnum = pgEnum('chatbot_message_role', ['user', 'assistant'])

/**
 * Custom AI agents — user-defined personas with their own system prompt.
 * Each user manages their own private list. isDefault marks the one that
 * gets pre-selected when starting a new conversation.
 */
export const chatbotAgent = pgTable('chatbot_agent', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  /** Short description shown next to the name in the picker. */
  description: text('description'),
  /** Lucide icon name (e.g. 'Sparkles'). Optional; UI falls back to a default. */
  icon: text('icon'),
  /** The custom system prompt appended/replacing the base assistant prompt. */
  systemPrompt: text('system_prompt').notNull(),
  /** Default temperature override (0..2). Null → use server default. */
  temperature: numeric('temperature', { precision: 3, scale: 2 }),
  isDefault: boolean('is_default').notNull().default(false),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, (t) => ([
  index('chatbot_agent_org_user_idx').on(t.organizationId, t.userId),
  // Enforce single default agent per (org, user) at the DB layer to backstop
  // the application-level clear-then-set logic against concurrent requests.
  uniqueIndex('chatbot_agent_default_per_user_idx')
    .on(t.organizationId, t.userId)
    .where(sql`${t.isDefault} = true`),
]))

/**
 * Per-user assistant preferences that outlive a single conversation.
 *
 * Separate from `chatbotConversation` because the two answer different
 * questions: the conversation records what a *past* chat ran on, this records
 * what the *next* one should start on. Folding the default into the newest
 * conversation's pin would make an experiment on one chat silently redefine the
 * default for every chat after it.
 *
 * A missing row means "no preference" and is equivalent to an all-null row, so
 * nothing has to be seeded when a user first opens the assistant.
 */
export const chatbotPreference = pgTable('chatbot_preference', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  /**
   * Starred catalogue model (`shared/chatbot-models.ts`), used for new chats.
   * Null means the org default. Unvalidated at the database layer: an id
   * later retired from the catalogue is ignored on read rather than blocking
   * the user's next chat.
   */
  defaultModel: text('default_model'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, (t) => ([
  // One row per user per org — the upsert target, and what keeps two concurrent
  // stars from creating rival preference rows.
  uniqueIndex('chatbot_preference_org_user_idx').on(t.organizationId, t.userId),
]))

/**
 * Folders for organising conversations in the sidebar. Per-user.
 */
export const chatbotFolder = pgTable('chatbot_folder', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  /** Lucide icon name. Optional. */
  icon: text('icon'),
  /** Manual sort order, ascending. */
  position: integer('position').notNull().default(0),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, (t) => ([
  index('chatbot_folder_org_user_idx').on(t.organizationId, t.userId),
]))

/**
 * A persisted chatbot conversation. Belongs to a user, optionally filed under
 * a folder, optionally bound to a specific custom agent.
 */
export const chatbotConversation = pgTable('chatbot_conversation', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  folderId: text('folder_id').references(() => chatbotFolder.id, { onDelete: 'set null' }),
  agentId: text('agent_id').references(() => chatbotAgent.id, { onDelete: 'set null' }),
  /** AI configuration last used for this conversation. Falls back to org chatbot default. */
  aiConfigId: text('ai_config_id').references(() => aiConfig.id, { onDelete: 'set null' }),
  /**
   * The platform ("Reqcore AI") engine is pinned to this conversation. It cannot
   * live in `aiConfigId` — that column is a real FK to ai_config and the platform
   * engine has no row there — so the choice needs its own flag. Mutually
   * exclusive with aiConfigId; the API clears one when setting the other.
   */
  usePlatformAi: boolean('use_platform_ai').notNull().default(false),
  /**
   * Model picked from the assistant catalogue (`shared/chatbot-models.ts`).
   * Only meaningful alongside `usePlatformAi` — a BYOK config supplies its own
   * model. Null means the platform default. Stored unvalidated by the database:
   * ids are checked on write, and an id later retired from the catalogue falls
   * back to the default at send time rather than breaking an old conversation.
   */
  chatbotModel: text('chatbot_model'),
  /** Human-friendly title. Auto-generated from the first user message if absent. */
  title: text('title').notNull().default('New chat'),
  /**
   * Scope at the time of last message: { kind: 'organization' }, { kind: 'job',
   * jobId } or { kind: 'general' }. 'general' reads no hiring data at all and is
   * the only scope allowed to reach the public web (see shared/chatbot.ts).
   */
  scope: jsonb('scope').notNull().$type<{ kind: 'organization' | 'job' | 'general'; jobId?: string }>(),
  /** Whether extended thinking was enabled for the most recent turn. */
  thinking: boolean('thinking').notNull().default(false),
  /** Pinned to the top of the sidebar list. */
  pinned: boolean('pinned').notNull().default(false),
  /** Cached preview of last message — avoids loading messages just for the list. */
  lastMessagePreview: text('last_message_preview'),
  lastMessageAt: timestamp('last_message_at'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, (t) => ([
  index('chatbot_conversation_org_user_idx').on(t.organizationId, t.userId),
  index('chatbot_conversation_folder_idx').on(t.folderId),
  index('chatbot_conversation_last_message_at_idx').on(t.userId, t.lastMessageAt),
]))

/**
 * Persisted message belonging to a conversation. We mirror the wire shape of
 * ChatbotMessage but normalize a few server-side fields (toolCalls, sources).
 */
export const chatbotMessage = pgTable('chatbot_message', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  conversationId: text('conversation_id').notNull().references(() => chatbotConversation.id, { onDelete: 'cascade' }),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  role: chatbotMessageRoleEnum('role').notNull(),
  content: text('content').notNull().default(''),
  reasoning: text('reasoning'),
  /** Persisted ChatbotToolCall[]. */
  toolCalls: jsonb('tool_calls').$type<unknown[]>(),
  /** Persisted ChatbotSource[] (jobs / candidates / applications referenced). */
  sources: jsonb('sources').$type<unknown[]>(),
  /** Attachment metadata snapshots (no raw file content). */
  attachments: jsonb('attachments').$type<unknown[]>(),
  createdAt: timestamp('created_at').notNull().defaultNow(),
}, (t) => ([
  index('chatbot_message_conversation_idx').on(t.conversationId, t.createdAt),
]))

export const chatbotAgentRelations = relations(chatbotAgent, ({ many }) => ({
  conversations: many(chatbotConversation),
}))

/**
 * Normalized entity references derived from tool results. These make subject
 * access and erasure deterministic without retaining raw tool output JSON.
 */
export const chatbotMessageEntityReference = pgTable('chatbot_message_entity_reference', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  messageId: text('message_id').notNull().references(() => chatbotMessage.id, { onDelete: 'cascade' }),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  entityType: text('entity_type').notNull().$type<'job' | 'candidate' | 'application' | 'document' | 'attachment'>(),
  entityId: text('entity_id').notNull(),
  createdAt: timestamp('created_at').notNull().defaultNow(),
}, (t) => ([
  uniqueIndex('chatbot_message_entity_reference_unique_idx')
    .on(t.messageId, t.entityType, t.entityId),
  index('chatbot_message_entity_reference_lookup_idx')
    .on(t.organizationId, t.entityType, t.entityId),
]))

export const chatbotFolderRelations = relations(chatbotFolder, ({ many }) => ({
  conversations: many(chatbotConversation),
}))

export const chatbotConversationRelations = relations(chatbotConversation, ({ one, many }) => ({
  organization: one(organization, { fields: [chatbotConversation.organizationId], references: [organization.id] }),
  user: one(user, { fields: [chatbotConversation.userId], references: [user.id] }),
  folder: one(chatbotFolder, { fields: [chatbotConversation.folderId], references: [chatbotFolder.id] }),
  agent: one(chatbotAgent, { fields: [chatbotConversation.agentId], references: [chatbotAgent.id] }),
  aiConfig: one(aiConfig, { fields: [chatbotConversation.aiConfigId], references: [aiConfig.id] }),
  messages: many(chatbotMessage),
}))

export const chatbotMessageRelations = relations(chatbotMessage, ({ one, many }) => ({
  conversation: one(chatbotConversation, { fields: [chatbotMessage.conversationId], references: [chatbotConversation.id] }),
  entityReferences: many(chatbotMessageEntityReference),
}))

export const chatbotMessageEntityReferenceRelations = relations(chatbotMessageEntityReference, ({ one }) => ({
  message: one(chatbotMessage, {
    fields: [chatbotMessageEntityReference.messageId],
    references: [chatbotMessage.id],
  }),
}))

// ─────────────────────────────────────────────
// Career Page
// ─────────────────────────────────────────────

/**
 * Per-organization branded career page configuration.
 *
 * Customization is deliberately guardrailed: the org supplies identity only —
 * its logo and name (already on `organization`), one accent color, an optional
 * headline and short description, and an on/off switch. Reqcore owns the
 * layout. No fonts, CSS, or layout controls are exposed. Custom domain is a
 * later paid upgrade, not this table.
 *
 * One row per organization — upserted on first edit. Absence of a row means the
 * org has never customized its page and defaults apply (accent = brand, headline
 * derived from the org name), including `enabled` = false: a page nobody has
 * published is not live. Every plan includes the `careerPage` feature, so going
 * live is never a billing question, only a publish (or an explicit toggle).
 */
export const careerPage = pgTable('career_page', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  /**
   * Optional custom public slug for the /career/:slug URL. NULL falls back to the
   * organization slug. Shares the /career namespace with organization slugs, so
   * uniqueness is enforced across both on save.
   */
  slug: text('slug'),
  /**
   * Master switch — when false the public career page shows an "unavailable"
   * state. Off by default: a page goes live when the org publishes it from the
   * builder (which sets this true), not when the row happens to be created by
   * a slug edit or a logo upload. The builder's Settings tab can flip it back
   * to take a live page down.
   */
  enabled: boolean('enabled').notNull().default(false),
  /** Single accent color as a hex string (e.g. "#4f46e5"). NULL falls back to the brand color. */
  accentColor: text('accent_color'),
  /** Optional hero headline. NULL -> "Open roles at {org name}". */
  headline: text('headline'),
  /** Optional short company intro shown under the headline. */
  description: text('description'),
  /**
   * S3 storage key for a career-page-specific logo. NULL falls back to the
   * organization logo. Served publicly via /api/public/career-page/:slug/asset.
   */
  logoStorageKey: text('logo_storage_key'),
  /**
   * How the logo is shown wherever the site names the company (top bar, hero,
   * job page, application form) — see CAREER_LOGO_STYLES in shared/career-site.ts.
   * `mark-name`: square mark + name; `wordmark`: the image alone; `name`: text only.
   */
  logoStyle: text('logo_style').$type<CareerLogoStyle>().notNull().default('mark-name'),
  /**
   * Logo size as a percentage of each slot's default, 50–200 (100 = default).
   * Logos fill their canvas very differently, so one fixed size does not fit all.
   */
  logoScale: integer('logo_scale').notNull().default(100),
  /**
   * Whether to draw a plate behind the logo. On by default so dark logos
   * stay legible on photo heroes; off lets transparent logos sit on the page.
   */
  logoBackdrop: boolean('logo_backdrop').notNull().default(true),
  /**
   * Which plate to draw when `logoBackdrop` is on: a preset keyword
   * (auto/white/dark/accent/glass) or a custom `#rrggbb` colour. `auto` is the
   * page's own surface — what every page rendered before this column existed.
   */
  logoBackdropStyle: text('logo_backdrop_style').$type<CareerLogoBackdropStyle>().notNull().default('auto'),
  /**
   * The language this org's recruiter-authored candidate-facing content is
   * written in — the career page and job ads, and the emails a candidate gets
   * back. See shared/content-language.ts for why this is separate from the
   * visitor's UI locale.
   *
   * NULL means never chosen. The public page then falls back to the request
   * locale (what it did before this column existed) and emails to English;
   * both are guesses, which is why the builder asks for it explicitly rather
   * than defaulting the column.
   */
  contentLanguage: text('content_language').$type<ContentLanguage>(),
  /**
   * S3 storage key for the hero banner image. NULL renders the plain accent
   * hero. Served publicly via /api/public/career-page/:slug/asset.
   */
  bannerStorageKey: text('banner_storage_key'),
  /**
   * Vertical focal point for the hero banner, 0–100 (percent). Controls the CSS
   * object-position so admins can reposition which slice of a wide image shows.
   * 50 = centered (default).
   */
  bannerPosition: integer('banner_position').notNull().default(50),
  /**
   * Builder content — the published theme and ordered section list (see
   * shared/career-site.ts). NULL means the org has never published from the
   * builder; the public page then derives a hero + roles page from the flat
   * headline/description/accent columns above, which stay in sync with the
   * builder's hero on every publish for the job page and SEO consumers.
   */
  theme: jsonb('theme').$type<CareerTheme>(),
  sections: jsonb('sections').$type<CareerSection[]>(),
  /**
   * Unpublished builder state, autosaved as the org edits. NULL when the draft
   * matches what is live. Publishing copies it into `theme`/`sections`.
   */
  draft: jsonb('draft').$type<CareerSiteContent & { savedAt: string }>(),
  publishedAt: timestamp('published_at'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, (t) => ([
  uniqueIndex('career_page_organization_id_idx').on(t.organizationId),
  // Nullable unique: Postgres allows many NULLs, so orgs without a custom slug coexist.
  uniqueIndex('career_page_slug_idx').on(t.slug),
]))

export const careerPageRelations = relations(careerPage, ({ one, many }) => ({
  organization: one(organization, { fields: [careerPage.organizationId], references: [organization.id] }),
  assets: many(careerPageAsset),
}))

/**
 * The org's own domain for its career site — see shared/career-domain.ts for
 * the URL model and the status lifecycle, server/utils/careerDomain/ for the
 * verification engine, and server/middleware/career-domain.ts for how a
 * request on the domain is routed.
 *
 * One row per organization; connecting a different domain replaces it. The
 * hostname is unique across the instance, so two orgs can never claim the
 * same site.
 */
export const careerDomain = pgTable('career_domain', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  /** Lowercase ASCII (punycode) hostname, e.g. `jobs.example.com`. */
  hostname: text('hostname').notNull(),
  status: text('status').$type<CareerDomainStatus>().notNull().default('pending'),
  /** Who terminates TLS and routes the host: Railway's edge via its API, or the operator's own proxy. */
  provider: text('provider').$type<CareerDomainProviderKind>().notNull(),
  /** The provider's id for this domain (Railway's custom-domain id). NULL for the manual provider. */
  providerDomainId: text('provider_domain_id'),
  /** Random token the manual provider asks the org to publish in a TXT record. */
  verificationToken: text('verification_token').notNull(),
  /** The DNS records the org has to create, with the status the last check saw. */
  dnsRecords: jsonb('dns_records').$type<CareerDnsRecord[]>().notNull().default([]),
  /** Where TLS stands after the last check, in provider-neutral terms. */
  tlsState: text('tls_state').$type<CareerDomainTlsState>().notNull().default('unknown'),
  /** Whether the last check found every DNS record in place. */
  dnsOk: boolean('dns_ok').notNull().default(false),
  /** Why the last check did not verify, for the settings page. NULL when it did. */
  lastError: text('last_error'),
  lastCheckedAt: timestamp('last_checked_at'),
  verifiedAt: timestamp('verified_at'),
  /** Failed checks in a row while active; `error` once it reaches the threshold. */
  consecutiveFailures: integer('consecutive_failures').notNull().default(0),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, (t) => ([
  uniqueIndex('career_domain_organization_id_idx').on(t.organizationId),
  uniqueIndex('career_domain_hostname_idx').on(t.hostname),
]))

export const careerDomainRelations = relations(careerDomain, ({ one }) => ({
  organization: one(organization, { fields: [careerDomain.organizationId], references: [organization.id] }),
}))

/**
 * Career-page media library: images the builder's sections reference by id
 * (about photo, gallery, testimonial portraits). The hero image and logo keep
 * their dedicated slots on `career_page`. Every image is normalized to WebP
 * before storage and served publicly via
 * /api/public/career-page/:slug/assets/:id.
 */
export const careerPageAsset = pgTable('career_page_asset', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  storageKey: text('storage_key').notNull(),
  mimeType: text('mime_type').notNull(),
  width: integer('width'),
  height: integer('height'),
  sizeBytes: integer('size_bytes').notNull(),
  /** Original filename, trimmed — shown in the library and used as the alt-text fallback. */
  fileName: text('file_name').notNull(),
  /**
   * Author-supplied alternative text, set once per image in the media library
   * and reused everywhere the image appears.
   *
   * NULL means the uploader never wrote one and the renderer falls back to the
   * filename (`altFromFileName`). That fallback exists so an image is never
   * missing the attribute entirely, but it is not a substitute: "IMG 4821"
   * describes nothing, and WCAG 1.1.1 (Level A) — binding in Norway through
   * forskrift om universell utforming av IKT-løsninger § 4 — asks for a text
   * alternative that serves the same purpose as the image. Decorative images
   * are marked by saving an empty string, which renders `alt=""` and hides the
   * image from assistive technology instead of reading a filename aloud.
   */
  alt: text('alt'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
}, (t) => ([
  index('career_page_asset_org_idx').on(t.organizationId, t.createdAt),
]))

export const careerPageAssetRelations = relations(careerPageAsset, ({ one }) => ({
  organization: one(organization, { fields: [careerPageAsset.organizationId], references: [organization.id] }),
}))

// ─────────────────────────────────────────────
// Bulk Candidate Import
// ─────────────────────────────────────────────
//
// The import pipeline is deliberately staged: an upload becomes an `importJob`
// whose rows land in `importRow` as raw + normalized JSON. Nothing touches the
// `candidate` table until the user reviews the preview and commits. Raw data is
// never discarded, so re-mapping columns re-normalizes from source without a
// re-upload, and a crashed commit is safely resumable (each row is idempotent
// via `dedupeHash`). See PRODUCT.md → "Bulk import" for the wider design.

export const importSourceEnum = pgEnum('import_source', [
  // Tabular exports (columns exist, just mislabeled) share one normalizer.
  'csv', 'xlsx',
  // Unstructured resume dumps run through the resume-parser + AI-extract path.
  'resume_zip',
])

export const importJobStatusEnum = pgEnum('import_job_status', [
  // Rows are being parsed/normalized into staging.
  'processing',
  // Staged and classified; awaiting the user's mapping confirmation + commit.
  'previewing',
  // Commit in progress (ready rows being written to `candidate`).
  'committing',
  // All ready rows committed.
  'completed',
  // Unrecoverable job-level failure (bad file, parse crash).
  'failed',
])

export const importRowStatusEnum = pgEnum('import_row_status', [
  // Normalized and valid — will be created on commit.
  'ready',
  // Matches an existing candidate (by dedupeHash); commit policy decides fate.
  'duplicate',
  // A duplicate of an earlier row within this same file.
  'duplicate_in_file',
  // Failed validation (missing/invalid required fields); surfaced in preview.
  'error',
  // Written to `candidate` (or intentionally skipped) during commit.
  'committed',
  'skipped',
])

/**
 * One bulk-import upload. Tracks progress and the confirmed column mapping so
 * the job can be polled, resumed, and audited. `mapping` is a source-column →
 * candidate-field map (null until the user confirms in the preview step).
 */
export const importJob = pgTable('import_job', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  createdBy: text('created_by').notNull().references(() => user.id, { onDelete: 'cascade' }),
  source: importSourceEnum('source').notNull(),
  status: importJobStatusEnum('status').notNull().default('processing'),
  /** Original uploaded filename, for display in the import history. */
  filename: text('filename').notNull(),
  /** Detected header columns from the source file (tabular sources). */
  columns: jsonb('columns').$type<string[]>(),
  /** Confirmed source-column → candidate-field mapping. NULL until confirmed. */
  mapping: jsonb('mapping').$type<Record<string, string>>(),
  /**
   * When set, committed rows are also linked to this job as applications — i.e.
   * "import these people as applicants to role X". NULL = add to the pool only.
   */
  targetJobId: text('target_job_id').references(() => job.id, { onDelete: 'set null' }),
  totalRows: integer('total_rows').notNull().default(0),
  /** Rows written during commit — drives the progress bar and resumability. */
  committedRows: integer('committed_rows').notNull().default(0),
  /** Populated when status = 'failed'. */
  errorMessage: text('error_message'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, (t) => ([
  index('import_job_organization_id_idx').on(t.organizationId),
  index('import_job_status_idx').on(t.organizationId, t.status),
]))

/**
 * One candidate-to-be. `rawData` is the untouched source record (keyed by the
 * file's own column names); `normalizedData` is the mapped candidate shape.
 * `dedupeHash` (org + normalized email) makes commit idempotent and powers
 * duplicate detection against both existing candidates and earlier rows.
 */
export const importRow = pgTable('import_row', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  jobId: text('job_id').notNull().references(() => importJob.id, { onDelete: 'cascade' }),
  /** 0-based position in the source file, for stable ordering + error display. */
  rowIndex: integer('row_index').notNull(),
  rawData: jsonb('raw_data').$type<Record<string, string>>().notNull(),
  normalizedData: jsonb('normalized_data').$type<Record<string, unknown>>(),
  status: importRowStatusEnum('status').notNull().default('ready'),
  /** Deterministic idempotency key: null when no email could be normalized. */
  dedupeHash: text('dedupe_hash'),
  /** Existing candidate this row matched, when status = 'duplicate'. */
  matchedCandidateId: text('matched_candidate_id').references(() => candidate.id, { onDelete: 'set null' }),
  /** Candidate created from this row, when status = 'committed'. */
  createdCandidateId: text('created_candidate_id').references(() => candidate.id, { onDelete: 'set null' }),
  /** Human-readable validation failure, when status = 'error'. */
  errorMessage: text('error_message'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
}, (t) => ([
  index('import_row_job_id_idx').on(t.jobId),
  index('import_row_job_status_idx').on(t.jobId, t.status),
  index('import_row_dedupe_idx').on(t.organizationId, t.dedupeHash),
]))

export const importJobRelations = relations(importJob, ({ one, many }) => ({
  organization: one(organization, { fields: [importJob.organizationId], references: [organization.id] }),
  createdByUser: one(user, { fields: [importJob.createdBy], references: [user.id] }),
  targetJob: one(job, { fields: [importJob.targetJobId], references: [job.id] }),
  rows: many(importRow),
}))

export const importRowRelations = relations(importRow, ({ one }) => ({
  organization: one(organization, { fields: [importRow.organizationId], references: [organization.id] }),
  job: one(importJob, { fields: [importRow.jobId], references: [importJob.id] }),
  matchedCandidate: one(candidate, { fields: [importRow.matchedCandidateId], references: [candidate.id] }),
  createdCandidate: one(candidate, { fields: [importRow.createdCandidateId], references: [candidate.id] }),
}))

// ─────────────────────────────────────────────
// Member profiles — see shared/member-profile.ts
// ─────────────────────────────────────────────

/**
 * A member's public profile in one organization: the portrait, title, story
 * and links that the career page's team section and the person's own page
 * under /career/:slug/team/:handle show.
 *
 * Keyed by (organization, user) rather than by user: the same account can be
 * a member of several workspaces and should be able to present itself
 * differently in each. Rows outlive a membership only until the user is
 * deleted; readers join `member` so a removed colleague disappears from the
 * public page at once, and the row is reused if they are invited back.
 */
export const memberProfile = pgTable('member_profile', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  /** URL segment under the career site, unique per organization. */
  handle: text('handle').notNull(),
  /** Job title as the person wants it shown, e.g. "Head of People". */
  title: text('title'),
  /** Markdown. Rendered through the same sanitised pipeline as job descriptions. */
  about: text('about'),
  links: jsonb('links').$type<MemberProfileLink[]>().notNull().default([]),
  /** S3 key of the square WebP portrait; NULL falls back to the account image, then initials. */
  avatarStorageKey: text('avatar_storage_key'),
  /** Off takes the person off the career page and their page returns 404. */
  visible: boolean('visible').notNull().default(true),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, (t) => ([
  uniqueIndex('member_profile_org_user_idx').on(t.organizationId, t.userId),
  uniqueIndex('member_profile_org_handle_idx').on(t.organizationId, t.handle),
]))

export const memberProfileRelations = relations(memberProfile, ({ one }) => ({
  organization: one(organization, { fields: [memberProfile.organizationId], references: [organization.id] }),
  user: one(user, { fields: [memberProfile.userId], references: [user.id] }),
}))

// ─────────────────────────────────────────────
// Founder console audit trail
// ─────────────────────────────────────────────

/**
 * Append-only record of every action taken through the founder console
 * (/founder): creating demo workspaces, changing plans, starting pilots,
 * inviting prospects and handing over ownership.
 *
 * The console acts *across* organizations, so this cannot live in the
 * org-scoped `activity_log`. `organizationId` deliberately has no foreign key:
 * the trail must outlive a deleted workspace, since "who provisioned this and
 * when" is exactly the question asked after something goes wrong.
 * `actorEmail` is copied for the same reason — the actor's user row may go.
 */
export const founderAuditLog = pgTable('founder_audit_log', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  actorUserId: text('actor_user_id').references(() => user.id, { onDelete: 'set null' }),
  actorEmail: text('actor_email').notNull(),
  action: text('action').notNull(),
  organizationId: text('organization_id'),
  organizationName: text('organization_name'),
  targetEmail: text('target_email'),
  metadata: jsonb('metadata').$type<Record<string, unknown>>(),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
}, (t) => ([
  index('founder_audit_log_created_at_idx').on(t.createdAt),
  index('founder_audit_log_organization_id_idx').on(t.organizationId),
]))

// ─────────────────────────────────────────────
// Awards — agreements, payment schedule, reports, closeout
// ─────────────────────────────────────────────
// What follows a "yes": a grant award in a grants workspace, an offer in a
// recruiting one. One award per application. Rules live in shared/awards.ts.
//
// Reqcore never moves money: `award_payment` is a schedule that people mark
// paid after paying from their own systems. No bank details are stored.

export const awardStatusEnum = pgEnum('award_status', AWARD_STATUSES)
export const awardPaymentStatusEnum = pgEnum('award_payment_status', AWARD_PAYMENT_STATUSES)
export const awardAgreementKindEnum = pgEnum('award_agreement_kind', AWARD_AGREEMENT_KINDS)
export const awardAgreementStatusEnum = pgEnum('award_agreement_status', AWARD_AGREEMENT_STATUSES)
export const awardReportKindEnum = pgEnum('award_report_kind', AWARD_REPORT_KINDS)
export const awardReportStatusEnum = pgEnum('award_report_status', AWARD_REPORT_STATUSES)

export const award = pgTable('award', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  applicationId: text('application_id').notNull().references(() => application.id, { onDelete: 'cascade' }),
  jobId: text('job_id').notNull().references(() => job.id, { onDelete: 'cascade' }),
  candidateId: text('candidate_id').notNull().references(() => candidate.id, { onDelete: 'cascade' }),
  status: awardStatusEnum('status').notNull().default('draft'),
  title: text('title').notNull(),
  /** Integer minor units (øre, cents). Never a float. */
  amountMinor: bigint('amount_minor', { mode: 'number' }).notNull().default(0),
  currency: text('currency').notNull().default('NOK'),
  /** Set when the award first becomes active. */
  awardedAt: timestamp('awarded_at'),
  startDate: date('start_date'),
  endDate: date('end_date'),
  purpose: text('purpose'),
  /** The organisation the person applied on behalf of, when there is one. */
  recipientOrganization: text('recipient_organization'),
  /** Where portal links and reminders go. NULL uses the candidate's email. */
  contactEmail: text('contact_email'),
  /**
   * Who to greet in award emails when someone other than the applicant looks
   * after the award (a finance contact, a project lead). NULL greets the
   * applicant, or uses a neutral greeting when the contact email is someone
   * else's (see awardGreetingName).
   */
  contactName: text('contact_name'),
  closeoutChecklist: jsonb('closeout_checklist').$type<CloseoutChecklistItem[]>().notNull().default([]),
  closeoutNote: text('closeout_note'),
  closedAt: timestamp('closed_at'),
  closedById: text('closed_by_id').references(() => user.id, { onDelete: 'set null' }),
  /**
   * Bumped to revoke every portal link handed out so far. The token carries
   * the version it was minted with and must match.
   */
  portalTokenVersion: integer('portal_token_version').notNull().default(1),
  createdById: text('created_by_id').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, (t) => ([
  uniqueIndex('award_application_id_idx').on(t.applicationId),
  index('award_organization_status_idx').on(t.organizationId, t.status),
  index('award_job_id_idx').on(t.jobId),
  index('award_candidate_id_idx').on(t.candidateId),
]))

export const awardReport = pgTable('award_report', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  awardId: text('award_id').notNull().references(() => award.id, { onDelete: 'cascade' }),
  kind: awardReportKindEnum('kind').notNull().default('interim'),
  title: text('title').notNull(),
  instructions: text('instructions'),
  dueDate: date('due_date').notNull(),
  questions: jsonb('questions').$type<AwardReportQuestion[]>().notNull().default([]),
  /** Saved as the grantee types; frozen once submitted until changes are requested. */
  answers: jsonb('answers').$type<AwardReportAnswers>().notNull().default({}),
  status: awardReportStatusEnum('status').notNull().default('upcoming'),
  submittedAt: timestamp('submitted_at'),
  submittedByName: text('submitted_by_name'),
  /** Staff note to the grantee when requesting changes, or on approval. */
  reviewNote: text('review_note'),
  reviewedById: text('reviewed_by_id').references(() => user.id, { onDelete: 'set null' }),
  reviewedAt: timestamp('reviewed_at'),
  /** Reminder steps already passed — see dueReminderStep in shared/awards.ts. */
  remindersSent: integer('reminders_sent').notNull().default(0),
  lastReminderAt: timestamp('last_reminder_at'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, (t) => ([
  index('award_report_award_id_idx').on(t.awardId, t.dueDate),
  index('award_report_status_due_idx').on(t.status, t.dueDate),
  index('award_report_organization_id_idx').on(t.organizationId),
]))

export const awardPayment = pgTable('award_payment', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  awardId: text('award_id').notNull().references(() => award.id, { onDelete: 'cascade' }),
  label: text('label').notNull(),
  amountMinor: bigint('amount_minor', { mode: 'number' }).notNull(),
  dueDate: date('due_date'),
  status: awardPaymentStatusEnum('status').notNull().default('scheduled'),
  /** When set, the payment can't be approved or marked paid until this report is approved or waived. */
  requiresReportId: text('requires_report_id').references(() => awardReport.id, { onDelete: 'set null' }),
  paidAt: timestamp('paid_at'),
  /** The reference from the org's own bank or accounting system. */
  paidReference: text('paid_reference'),
  note: text('note'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, (t) => ([
  index('award_payment_award_id_idx').on(t.awardId),
  index('award_payment_organization_id_idx').on(t.organizationId),
]))

/**
 * An agreement or amendment. The body is frozen when sent and its SHA-256 is
 * stored; signing requires the signer's page to send back the same hash, so
 * nobody signs text that changed under them. The signature evidence (typed
 * name, time, IP, user agent) is stored with the row it signs.
 */
export const awardAgreement = pgTable('award_agreement', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  awardId: text('award_id').notNull().references(() => award.id, { onDelete: 'cascade' }),
  kind: awardAgreementKindEnum('kind').notNull().default('agreement'),
  version: integer('version').notNull(),
  title: text('title').notNull(),
  body: text('body').notNull(),
  bodyHash: text('body_hash'),
  status: awardAgreementStatusEnum('status').notNull().default('draft'),
  sentAt: timestamp('sent_at'),
  signedAt: timestamp('signed_at'),
  signerName: text('signer_name'),
  signerEmail: text('signer_email'),
  signerIp: text('signer_ip'),
  signerUserAgent: text('signer_user_agent'),
  countersignedById: text('countersigned_by_id').references(() => user.id, { onDelete: 'set null' }),
  countersignedName: text('countersigned_name'),
  countersignedAt: timestamp('countersigned_at'),
  voidedAt: timestamp('voided_at'),
  voidReason: text('void_reason'),
  createdById: text('created_by_id').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, (t) => ([
  uniqueIndex('award_agreement_award_version_idx').on(t.awardId, t.version),
  index('award_agreement_organization_id_idx').on(t.organizationId),
]))

/**
 * A file a grantee attached to a report. Stored under the candidate's prefix
 * and deleted by candidate/application erasure (server/utils/erasure.ts).
 */
export const awardReportFile = pgTable('award_report_file', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  reportId: text('report_id').notNull().references(() => awardReport.id, { onDelete: 'cascade' }),
  storageKey: text('storage_key').notNull(),
  filename: text('filename').notNull(),
  mimeType: text('mime_type').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  createdAt: timestamp('created_at').notNull().defaultNow(),
}, (t) => ([
  index('award_report_file_report_id_idx').on(t.reportId),
  index('award_report_file_organization_id_idx').on(t.organizationId),
]))

export const awardRelations = relations(award, ({ one, many }) => ({
  organization: one(organization, { fields: [award.organizationId], references: [organization.id] }),
  application: one(application, { fields: [award.applicationId], references: [application.id] }),
  job: one(job, { fields: [award.jobId], references: [job.id] }),
  candidate: one(candidate, { fields: [award.candidateId], references: [candidate.id] }),
  payments: many(awardPayment),
  agreements: many(awardAgreement),
  reports: many(awardReport),
}))

export const awardPaymentRelations = relations(awardPayment, ({ one }) => ({
  award: one(award, { fields: [awardPayment.awardId], references: [award.id] }),
}))

export const awardAgreementRelations = relations(awardAgreement, ({ one }) => ({
  award: one(award, { fields: [awardAgreement.awardId], references: [award.id] }),
}))

export const awardReportRelations = relations(awardReport, ({ one, many }) => ({
  award: one(award, { fields: [awardReport.awardId], references: [award.id] }),
  files: many(awardReportFile),
}))

export const awardReportFileRelations = relations(awardReportFile, ({ one }) => ({
  report: one(awardReport, { fields: [awardReportFile.reportId], references: [awardReport.id] }),
}))
