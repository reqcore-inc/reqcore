<script setup lang="ts">
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Download,
  Plus,
  Trash2,
  ChevronRight,
  Link2,
  Rocket,
  FileEdit,
  ExternalLink,
  PartyPopper,
  Eye,
  Briefcase,
  FileText,
  MessageSquare,
  Brain,
  Sparkles,
  Loader2,
  SlidersHorizontal,
  Globe2,
  CircleSlash,
  FlaskConical,
  Banknote,
  CalendarDays,
  Users,
  EyeOff, Globe, Lock } from 'lucide-vue-next'
import { z } from 'zod'
import type { LocationSelection } from '~/components/LocationCombobox.vue'
import { toDepartmentOptions } from '~/utils/departmentCombobox'
import { formatJobLocation, isValidPostalCode, normalizePostalCode, POSTAL_CODE_MAX_LENGTH } from '~~/shared/job-location'
import { FINN_URL_EXAMPLE, parseFinnAdId } from '~~/shared/finn-import'
import {
  JOB_TYPES,
  SALARY_UNITS,
  EXPERIENCE_LEVELS,
  JOB_VISIBILITIES,
  OPENINGS_MIN,
  OPENINGS_MAX,
  POSITION_PERCENTAGE_MIN,
  POSITION_PERCENTAGE_MAX,
  DEPARTMENT_MAX_LENGTH,
  type JobType,
  type SalaryUnit,
  type ExperienceLevel,
  type JobVisibility,
} from '~~/shared/job-types'
import { descriptionLength, missingPublishRequirements, MIN_DESCRIPTION_CHARS } from '~~/shared/job-publish'
import { slugifyJobBase } from '~~/shared/job-slug'
import { sampleFixtureFor } from '~~/shared/sample-grant'

definePageMeta({
  layout: 'dashboard',
  middleware: ['auth', 'require-org'],
  fullbleed: true,
})

const { t, locale } = useI18n()
const { tw, mode: workspaceMode } = useAwardTerms()
/**
 * A grants workspace runs programmes, not roles: employment type, experience
 * level, workplace, postal code, start date, position size and pay unit mean
 * nothing there, so they are hidden (and keep their defaults).
 */
const isGrants = computed(() => workspaceMode.value === 'grants')

useSeoMeta({
  title: () => tw('dashboard.jobs.new.seoTitle'),
  description: () => tw('dashboard.jobs.new.seoDescription'),
})

const localePath = useLocalePath()
const route = useRoute()
const { createJob } = useJobs()
const { track } = useTrack()
const toast = useToast()

// Only owners/admins can change billing — drives the upgrade CTA in the
// active-role limit upsell modal (server enforces this too).

// Shown when opening the role would pass the plan's cap on roles open at once.
// `limitUpsellMax` comes from the server's 402 so the modal names the real cap.
const showLimitUpsell = ref(false)
const limitUpsellMax = ref(1)

type QuestionType =
  | 'short_text'
  | 'long_text'
  | 'single_select'
  | 'multi_select'
  | 'number'
  | 'date'
  | 'url'
  | 'checkbox'
  | 'file_upload'
  | 'ranking'

type DraftQuestion = {
  id: string
  label: string
  type: QuestionType
  description?: string | null
  required: boolean
  options?: string[] | null
  showIf?: import('~~/shared/question-conditions').QuestionCondition | null
  fileKinds?: import('~~/shared/applicant-file-kinds').ApplicantFileKind[] | null
}

// Wizard state
const currentStep = ref<1 | 2 | 3 | 4>(1)
const wizardEditor = useTemplateRef<HTMLElement>('wizardEditor')
const allSteps = computed(() => [
  { id: 1, title: tw('dashboard.jobs.new.steps.details'), description: t('dashboard.jobs.new.steps.detailsDesc'), optional: false },
  { id: 2, title: t('dashboard.jobs.new.steps.form'), description: tw('dashboard.jobs.new.steps.formDesc'), optional: false },
  { id: 3, title: tw('dashboard.jobs.new.steps.scoring'), description: t('dashboard.jobs.new.steps.scoringDesc'), optional: true },
  { id: 4, title: t('dashboard.jobs.new.steps.publish'), description: t('dashboard.jobs.new.steps.publishDesc'), optional: false },
])
/**
 * Step 3 (candidate scoring) only exists to feed AI scoring, so AI-Free mode
 * drops it. Step ids stay 1/2/4 so saved drafts and the step sections keep
 * working; only the visible numbering (`stepNumber`) closes the gap.
 */
const scoringStepEnabled = computed(() => aiFeature('applicationScoring'))
const steps = computed(() => allSteps.value.filter(step => step.id !== 3 || scoringStepEnabled.value))
const currentStepMeta = computed(() => steps.value.find(step => step.id === currentStep.value))
function stepNumber(id: number) {
  return steps.value.findIndex(step => step.id === id) + 1
}

// Step 1: Job details (API-supported fields)
function emptyForm() {
  return {
    title: '',
    description: '',
    // Structured location. The free-text `job.location` display string is derived
    // from these server-side, so the wizard never sends one.
    locationCity: null as string | null,
    locationRegion: null as string | null,
    locationCountry: null as string | null,
    locationPostalCode: null as string | null,
    type: 'full_time' as JobType,
    // Null rather than a default level: a shop-floor or seasonal role has no
    // seniority ladder, and a forced "mid-level" is a wrong answer on every
    // board it reaches.
    experienceLevel: null as ExperienceLevel | null,
    remoteStatus: undefined as 'remote' | 'hybrid' | 'onsite' | undefined,
    // Compensation. Optional, but the single biggest lever on how a listing
    // performs once it reaches the boards — Google Jobs surfaces a pay range and
    // most aggregators sort or filter on one.
    salaryMin: null as number | null,
    salaryMax: null as number | null,
    salaryCurrency: null as string | null,
    salaryUnit: 'YEAR' as SalaryUnit | null,
    salaryNegotiable: false,
    // Role details. All optional, folded away like compensation. Dates are
    // kept as YYYY-MM-DD strings, which is what a date input hands back.
    // `department` is the display name; `departmentId` points at the org tree
    // when the org has one, and the name then follows the picked row.
    department: null as string | null,
    departmentId: null as string | null,
    /** Application deadline. Null means applications stay open until the role is closed. */
    validThrough: null as string | null,
    openings: 1,
    /** Share of a full-time position, 1–100. Null when not stated. */
    positionPercentage: null as number | null,
    /** Earliest start. Null reads as "as soon as possible". */
    startDate: null as string | null,
  }
}
const form = ref(emptyForm())

// ─────────────────────────────────────────────
// Department picker
// ─────────────────────────────────────────────

const { departments, createDepartment } = useDepartments()
const { hasFeature: hasPlanFeature } = usePlanFeature()
const { allowed: canCreateDepartment } = usePermission({ department: ['create'] })

/** The org tree in path order, with depth and ancestor names for the picker. */
const departmentOptions = computed(() => toDepartmentOptions(departments.value))
const hasDepartments = computed(() => departmentOptions.value.length > 0)

/**
 * The picker is the front door to departments, so on a plan that includes
 * them it shows before the first one exists: typing a new name creates it.
 * A plan without departments keeps the free-text field (the server stores the
 * text as-is) unless a tree is already there — backfilled by migration, or
 * left from a downgrade — which it can still pick from but not extend.
 */
// Departments are managed in the Enterprise Edition; a Community build keeps the free-text field.
const { isEnterprise } = useEdition()
const showDepartmentPicker = computed(() => (isEnterprise && hasPlanFeature('departments')) || hasDepartments.value)
const canAddDepartment = computed(() => isEnterprise && hasPlanFeature('departments') && canCreateDepartment.value)

/** Creates a top-level department; the picker selects it once the tree has refreshed. */
function addDepartment(name: string) {
  return createDepartment({ name })
}

/** The picker's value. Picking a row also sets the display name the listing shows. */
const departmentSelection = computed<string | null>({
  get: () => form.value.departmentId,
  set: (id) => {
    form.value.departmentId = id
    form.value.department = departmentOptions.value.find(d => d.id === id)?.name ?? null
  },
})

/**
 * A range and "negotiable" are two different answers to the same question, so
 * turning negotiable on drops the range rather than leaving a hidden one behind
 * to reappear if it is turned back off.
 */
watch(() => form.value.salaryNegotiable, (negotiable) => {
  if (!negotiable) return
  form.value.salaryMin = null
  form.value.salaryMax = null
})

/**
 * Compensation is folded away by default: most roles are filled in without it,
 * and it sits between the title and the description, which are the two fields
 * everyone is here to write.
 *
 * It opens itself whenever there is something to see or fix — a restored draft
 * that states pay, and any salary problem, since a blocker hidden inside a
 * closed panel is a disabled Next button with no visible cause.
 */
const showCompensation = ref(false)

const hasSalaryDetails = computed(() =>
  form.value.salaryNegotiable || form.value.salaryMin != null || form.value.salaryMax != null,
)

/**
 * Deadline, start date, headcount, position percentage and department. Same
 * treatment as compensation: folded away, because most roles never state
 * them, and opened whenever a restored draft already has one filled in.
 */
const showRoleDetails = ref(false)

const hasRoleDetails = computed(() =>
  !!form.value.department
  || !!form.value.validThrough
  || !!form.value.startDate
  || (form.value.openings as number | string) !== 1
  || form.value.positionPercentage != null,
)

/** "30 Sep 2026" from a YYYY-MM-DD string, read as a calendar day, not an instant. */
function formatDay(day: string): string {
  return new Date(`${day}T00:00:00`).toLocaleDateString(locale.value, { day: 'numeric', month: 'short', year: 'numeric' })
}

/**
 * A deadline is a day, and the boards read it as an instant: the last moment
 * of that day, so "apply by 30 September" still accepts on 30 September.
 */
function endOfDayUtc(day: string): Date {
  return new Date(`${day}T23:59:59.999Z`)
}

/** The collapsed header's one-line summary of what is filled in. */
const roleDetailsSummary = computed(() => {
  const parts: string[] = []
  if (form.value.validThrough) parts.push(t('dashboard.jobs.new.summaryApplyBy', { date: formatDay(form.value.validThrough) }))
  if (form.value.startDate && !isGrants.value) parts.push(t('dashboard.jobs.new.summaryStarts', { date: formatDay(form.value.startDate) }))
  const openings = Number(form.value.openings)
  if (openings > 1) parts.push(tw('dashboard.jobs.new.summaryOpenings', { count: openings.toLocaleString() }))
  if (form.value.positionPercentage != null && !isGrants.value) parts.push(t('dashboard.jobs.new.summaryPositionPct', { percent: form.value.positionPercentage }))
  if (form.value.department) parts.push(form.value.department)
  return parts.length ? parts.join(' · ') : null
})

/** Adapter between the three flat form fields and the picker's single value. */
const locationSelection = computed<LocationSelection | null>({
  get: () => form.value.locationCountry
    ? { city: form.value.locationCity, region: form.value.locationRegion, country: form.value.locationCountry }
    : null,
  set: (value) => {
    form.value.locationCity = value?.city ?? null
    form.value.locationRegion = value?.region ?? null
    form.value.locationCountry = value?.country ?? null
    // A postal code belongs to the place that was just replaced, so it cannot
    // survive the change — "0150" under a newly picked Berlin is worse than
    // nothing.
    form.value.locationPostalCode = null
  },
})

const locationDisplay = computed(() => formatJobLocation(locationSelection.value))

// ─────────────────────────────────────────────
// Import from FINN
// ─────────────────────────────────────────────

/**
 * Fill step 1 from an ad the recruiter already published on FINN.
 *
 * Almost every Norwegian role in our market is written once, on FINN, before it
 * ever reaches an ATS — so for a new workspace the blank description below is
 * not a blank page, it is a copy-paste job they have already done once. Pasting
 * the link is the shortest path from "signed up" to "has a role with a real
 * description in it", which is the step most workspaces never take.
 *
 * The result is filled into the form rather than saved: it is a starting point
 * the recruiter reviews and edits, and it is the ordinary create flow that
 * makes the job.
 */
interface FinnImportResponse {
  adUrl: string
  /** True when the ad's logo filled the org's empty career-page logo slot. */
  logoImported: boolean
  draft: {
    title: string
    description: string
    locationCity: string | null
    locationRegion: string | null
    locationCountry: string | null
    locationPostalCode: string | null
    type: JobType
    remoteStatus: 'remote' | 'hybrid' | 'onsite' | null
    salaryMin: number | null
    salaryMax: number | null
    salaryCurrency: string | null
    salaryUnit: SalaryUnit | null
    validThrough: string | null
    openings: number | null
    companyName: string | null
  }
}

const finnUrl = ref('')
const finnImportState = ref<'idle' | 'running'>('idle')
const finnImportError = ref<string | null>(null)
/** Asks before an import overwrites work already in the form. */
const showFinnOverwriteConfirm = ref(false)
/** What the last import produced, for the summary line under the field. */
const finnImportSummary = ref<{ adUrl: string, companyName: string | null, filled: string[] } | null>(null)

/** Whether there is anything in step 1 an import would destroy. */
const step1HasContent = computed(() =>
  !!form.value.title.trim() || !!form.value.description.trim() || !!form.value.locationCountry,
)

function applyFinnDraft(result: FinnImportResponse) {
  const { draft } = result

  form.value = {
    ...form.value,
    title: draft.title,
    description: draft.description,
    locationCity: draft.locationCity,
    locationRegion: draft.locationRegion,
    locationCountry: draft.locationCountry,
    locationPostalCode: draft.locationPostalCode,
    type: draft.type,
    remoteStatus: draft.remoteStatus ?? undefined,
    salaryMin: draft.salaryMin,
    salaryMax: draft.salaryMax,
    salaryCurrency: draft.salaryCurrency,
    salaryUnit: draft.salaryUnit,
    // FINN has no "negotiable" flag, and an imported range is a stated range.
    salaryNegotiable: false,
    // The ad's søknadsfrist and "antall stillinger". Both are left alone when
    // the ad does not state them, rather than overwritten with a blank.
    validThrough: draft.validThrough ?? form.value.validThrough,
    openings: draft.openings ?? form.value.openings,
  }

  // Same rule as a restored draft: what is filled in is not something to go
  // hunting for behind a collapsed header.
  showCompensation.value = hasSalaryDetails.value
  showRoleDetails.value = hasRoleDetails.value
  // The form the recruiter is looking at is not the one those errors were about.
  errors.value = {}

  finnImportSummary.value = {
    adUrl: result.adUrl,
    companyName: draft.companyName,
    filled: [
      'title',
      'description',
      draft.locationCountry ? 'location' : null,
      'employment type',
      draft.remoteStatus ? 'workplace' : null,
      draft.salaryMin || draft.salaryMax ? 'pay' : null,
      draft.validThrough ? 'deadline' : null,
      draft.openings && draft.openings > 1 ? 'openings' : null,
      // Not a job field, but the most visible thing the import changed: the
      // logo candidates now see on every job page and application form.
      result.logoImported ? 'company logo' : null,
    ].filter((label): label is string => !!label),
  }
}

/**
 * `force` is the answer to the overwrite prompt. The prompt comes before the
 * request rather than after it so a recruiter who changes their mind has not
 * already cost FINN a page load.
 */
// FINN only carries Norwegian ads, so the importer is offered to users who
// picked Norway at onboarding — and to nobody else, including anyone whose
// country is still unanswered (the rule is `strict`).
const { hasCountryFeature } = useUserCountry()
const canImportFromFinn = computed(() => hasCountryFeature('finnImport'))

async function importFromFinn(force = false) {
  if (finnImportState.value === 'running') return

  finnImportError.value = null

  // Checked here as well as on the server so an obvious mistake — a link to a
  // car, a search page, the FINN front page — is answered instantly.
  if (!parseFinnAdId(finnUrl.value)) {
    finnImportError.value = t('dashboard.jobs.new.finnBadUrl', { example: FINN_URL_EXAMPLE })
    return
  }

  if (!force && step1HasContent.value) {
    showFinnOverwriteConfirm.value = true
    return
  }

  showFinnOverwriteConfirm.value = false
  finnImportState.value = 'running'
  finnImportSummary.value = null

  try {
    const result = await $fetch<FinnImportResponse>('/api/jobs/import-finn', {
      method: 'POST',
      body: { url: finnUrl.value },
    })
    applyFinnDraft(result)
    track('finn_import_completed', { job_type: result.draft.type })
    toast.success(t('dashboard.jobs.new.finnImported'), t('dashboard.jobs.new.finnImportedBody'))
  }
  catch (err: any) {
    finnImportError.value = err?.data?.statusMessage
      ?? err?.statusMessage
      ?? t('dashboard.jobs.new.finnImportFailed')
  }
  finally {
    finnImportState.value = 'idle'
  }
}

// Step 2: Application form (client-only for now)
const applicationForm = ref({
  phoneRequirement: 'optional' as 'hidden' | 'optional' | 'required',
  resumeRequirement: 'required' as 'hidden' | 'optional' | 'required',
  requireCoverLetter: false,
  pageDesign: 'classic' as 'classic' | 'premium',
  // Premium hero photo, picked from the career page's media library. The image
  // itself is stored the moment it is uploaded; only the choice of which one
  // rides along with the job on create.
  heroAssetId: null as string | null,
  heroPosition: 50,
  questions: [] as DraftQuestion[],
})

const aiQuestionGenerationState = ref<'idle' | 'running' | 'done' | 'failed' | 'unavailable'>('idle')
const aiQuestionGenerationError = ref<string | null>(null)
const questionsBeforeAiGeneration = ref<DraftQuestion[] | null>(null)
/** Persist the recruiter's opt-out so returning to this step does not recreate removed drafts. */
const skipAutomaticQuestionGeneration = ref(false)
/**
 * The ad the current AI drafts were written from, and the drafts as handed over.
 *
 * Questions are drafted once, when step 2 first opens. A recruiter who then goes
 * back and rewrites the ad — or picks up a saved draft and makes it a different
 * role — kept the old questions, so the published form asked about one job while
 * the ad described another. These two let the wizard tell "the ad has moved on"
 * apart from "the recruiter has been editing these", and redraft only in the
 * first case. See `maybeDraftAiQuestions`.
 */
const aiQuestionSource = ref<string | null>(null)
const aiDraftedQuestions = ref<DraftQuestion[] | null>(null)
const aiQuestionImportState = ref<'idle' | 'running' | 'done' | 'failed' | 'unavailable'>('idle')
const aiQuestionImportError = ref<string | null>(null)

// Step 3: AI scoring criteria
const { categoryLabels, categoryColorClasses, templates: scoringTemplates } = useScoringCriteria()

const scoringCriteria = ref<ScoringCriterionDraft[]>([])
const scoringMode = ref<'none' | 'premade' | 'ai' | 'custom'>('none')
const selectedTemplate = ref<'standard' | 'technical' | 'non_technical'>('standard')
const isGeneratingCriteria = ref(false)
const showCustomForm = ref(false)
const showAdvanced = ref(false)
const editingCriterion = ref<ScoringCriterionDraft | null>(null)
/**
 * Ranking every applicant is the reason the criteria exist, so it is on unless
 * it is turned off. It still costs nothing on a job with no criteria: the
 * submit below only sends it when there is a rubric to score against, and the
 * scorer itself bails on a job with none.
 */
// Off by default: enabling it sends every applicant's CV to an LLM from the
// public apply form. Opt-in, not opt-out. See server/database/schema/app.ts.
const autoScoreOnApply = ref(false)
const { aiFeature } = useAiFeatures()

/** What the job will actually be saved with — auto-scoring needs criteria to
 * score against. The preview uses this for the automated-analysis disclosure. */
const willAutoScoreOnApply = computed(() => scoringCriteria.value.length > 0 && autoScoreOnApply.value && aiFeature('applicationScoring'))

const customCriterionForm = ref({
  key: '',
  name: '',
  description: '',
  category: 'custom' as ScoringCriterionDraft['category'],
  maxScore: 10,
  weight: 50,
})

// Recommend a template from the job title so the default path needs zero decisions.
const TECHNICAL_TITLE_RE = /\b(engineer|developer|programmer|software|data|devops|back[\s-]?end|front[\s-]?end|full[\s-]?stack|sysadmin|sre|architect|scientist|machine learning|ml|ai|qa|security|cloud|infrastructure)\b/i
const recommendedTemplate = computed<'standard' | 'technical' | 'non_technical'>(() =>
  TECHNICAL_TITLE_RE.test(form.value.title) ? 'technical' : 'standard',
)
const recommendedCriteria = computed(() => scoringTemplates.value[recommendedTemplate.value])

function loadPremadeCriteria(template: 'standard' | 'technical' | 'non_technical') {
  // Clone so per-job weight edits never mutate the shared template objects.
  scoringCriteria.value = scoringTemplates.value[template].map(c => ({ ...c }))
  scoringMode.value = 'premade'
}

function useRecommendedScoring() {
  selectedTemplate.value = recommendedTemplate.value
  loadPremadeCriteria(recommendedTemplate.value)
}

function skipScoring() {
  scoringCriteria.value = []
  scoringMode.value = 'none'
  showAdvanced.value = false
  nextStep()
}

async function generateAiCriteria() {
  if (!form.value.title) {
    toast.warning(tw('dashboard.jobs.new.toastTitleRequired'), tw('dashboard.jobs.new.toastTitleRequiredBody'))
    return
  }
  if (!form.value.description) {
    toast.warning(tw('dashboard.jobs.new.toastDescRequired'), tw('dashboard.jobs.new.toastDescRequiredBody'))
    return
  }
  isGeneratingCriteria.value = true
  try {
    const result = await $fetch('/api/ai-config/generate-criteria', {
      method: 'POST',
      body: {
        title: form.value.title,
        description: form.value.description,
      },
    })
    scoringCriteria.value = (result.criteria ?? []).map((c: any) => ({
      key: c.key,
      name: c.name,
      description: c.description ?? '',
      category: c.category ?? 'custom',
      maxScore: c.maxScore ?? 10,
      weight: c.weight ?? 50,
    }))
    scoringMode.value = 'ai'
    toast.success(t('dashboard.jobs.new.toastCriteriaGenerated'), tw('dashboard.jobs.new.toastCriteriaGeneratedBody', { count: scoringCriteria.value.length }))
  } catch (err: any) {
    const statusCode = err?.data?.statusCode ?? err?.statusCode
    const statusMessage = err?.data?.statusMessage ?? ''
    if (statusCode === 422 && statusMessage.includes('AI provider not configured')) {
      toast.add({
        type: 'warning',
        title: t('dashboard.jobs.new.aiNotConfigured'),
        message: t('dashboard.jobs.new.toastAiSetupBody'),
        link: { label: t('dashboard.jobs.new.goToAiSettingsShort'), href: '/dashboard/settings/ai' },
        duration: 10000,
      })
    } else {
      toast.error(t('dashboard.jobs.new.toastCriteriaFailed'), {
        message: t('dashboard.jobs.new.toastCriteriaFailedBody'),
        details: statusMessage || t('dashboard.jobs.new.errServerNoDetail', { code: statusCode ?? t('dashboard.jobs.new.unknown') }),
        statusCode,
      })
    }
  } finally {
    isGeneratingCriteria.value = false
  }
}

/**
 * The criteria this role gets written for it before anyone asks.
 *
 * Step 3 used to open on a choice between a canned template, an AI pass and
 * skipping — a decision nobody has a basis for making about a feature they have
 * not yet seen work. A finished rubric they can read and edit sells the scoring;
 * a button offering to write one does not.
 *
 * It runs at most once per visit to the wizard. Clearing the list to get back to
 * the options is a request for the other paths, not for a rewrite.
 */
const autoCriteriaState = ref<'idle' | 'running' | 'done' | 'failed'>('idle')

/**
 * The writing happens while the user is still on step 2, so without this the
 * finished rubric is simply sitting there when step 3 opens, with nothing to
 * say it was read out of their job description. The list fades in card by card
 * on that first arrival instead of appearing whole.
 */
const criteriaRevealPending = ref(false)
const criteriaRevealing = ref(false)

async function autoGenerateCriteria() {
  if (autoCriteriaState.value !== 'idle') return
  // A restored draft, the sample role, or a set already chosen all arrive with
  // criteria in hand — there is nothing left to write.
  if (scoringCriteria.value.length > 0) return
  // The walkthrough ships its own criteria so the sample shortlist matches them.
  if (isTestMode.value) return
  if (!isAiConfigured.value) return
  if (!aiFeature('criteriaGeneration')) return

  const { title, description } = form.value
  if (!title || !description) return

  autoCriteriaState.value = 'running'
  try {
    const result = await $fetch('/api/ai-config/generate-criteria', {
      method: 'POST',
      body: { title, description },
    })
    const generated: ScoringCriterionDraft[] = (result.criteria ?? []).map((c: any) => ({
      key: c.key,
      name: c.name,
      description: c.description ?? '',
      category: c.category ?? 'custom',
      maxScore: c.maxScore ?? 10,
      weight: c.weight ?? 50,
    }))

    // Empty is a failure wearing a 200, and the user may well have picked a
    // template by hand while this was in flight. Either way, leave the step
    // showing what it would have shown without us.
    if (generated.length === 0 || scoringCriteria.value.length > 0) {
      autoCriteriaState.value = 'failed'
      return
    }

    scoringCriteria.value = generated
    scoringMode.value = 'ai'
    autoCriteriaState.value = 'done'
    criteriaRevealPending.value = true
    track('ai_criteria_generated', { criteria_count: generated.length, auto: true })
  } catch {
    // Nobody asked for this, so nothing is said about it failing. Step 3 falls
    // back to the recommended template — the screen it had before.
    autoCriteriaState.value = 'failed'
  }
}

/**
 * Started on the way out of step 1 rather than on arrival at step 3, so the
 * wait hides behind the application-form step instead of being a spinner the
 * user sits and watches.
 *
 * A restored draft sitting past step 3 with an empty list is the one case to
 * leave alone: that user reached the scoring step and chose to skip it, and
 * writing criteria back in would overturn the answer they gave.
 */
watch(currentStep, (step) => {
  if (step >= 2 && step <= 3) autoGenerateCriteria()
})

/** Plays the fade-in once, whenever step 3 is first opened with written criteria. */
watch([currentStep, criteriaRevealPending], () => {
  if (currentStep.value !== 3 || !criteriaRevealPending.value) return
  criteriaRevealPending.value = false
  if (import.meta.client && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  criteriaRevealing.value = true
  setTimeout(() => { criteriaRevealing.value = false }, 1200)
}, { flush: 'post' })

function addCustomCriterion() {
  const f = customCriterionForm.value
  if (scoringCriteria.value.length >= 20) {
    toast.warning(t('dashboard.jobs.new.toastCriteriaLimit'), t('dashboard.jobs.new.toastCriteriaLimitBody'))
    return
  }

  const parsed = scoringCriterionDraftSchema.safeParse({
    ...f,
    key: f.key.trim(),
    name: f.name.trim(),
    description: f.description.trim(),
  })
  if (!parsed.success) {
    toast.warning(t('dashboard.jobs.new.toastCriterionInvalid'), parsed.error.issues[0]?.message ?? t('dashboard.jobs.new.toastCriterionInvalidBody'))
    return
  }

  const keyExists = scoringCriteria.value.some(c => c.key === parsed.data.key)
  if (keyExists) {
    toast.warning(t('dashboard.jobs.new.toastCriterionDuplicate'), t('dashboard.jobs.new.toastCriterionDuplicateBody', { key: parsed.data.key }))
    return
  }

  scoringCriteria.value.push(parsed.data)
  customCriterionForm.value = { key: '', name: '', description: '', category: 'custom', maxScore: 10, weight: 50 }
  showCustomForm.value = false
  if (scoringMode.value === 'none') scoringMode.value = 'custom'
}

function removeCriterion(key: string) {
  scoringCriteria.value = scoringCriteria.value.filter(c => c.key !== key)
}

function autoGenerateKey(name: string): string {
  return name.toLowerCase().trim()
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, '_')
    .slice(0, 50)
}

const isSubmitting = ref(false)
/** Covers the gap between "job created" and the shortlist being ready to show. */
const isPopulatingSample = ref(false)
const errors = ref<Record<string, string>>({})
const linkCopied = ref(false)

/**
 * One end of a pay range.
 *
 * An emptied number input hands back `''`, and `z.coerce.number()` reads that as
 * 0 — which would quietly advertise the role at zero. So blank in every form it
 * arrives in is mapped to "not stated" before any coercion happens.
 */
const salaryAmountSchema = z.preprocess(
  value => (value === '' || value === null || value === undefined || (typeof value === 'number' && Number.isNaN(value))
    ? null
    : value),
  z.coerce.number()
    .int(t('dashboard.jobs.new.errWholeNumber'))
    .min(0, tw('dashboard.jobs.new.errSalaryNegative'))
    .max(100_000_000, tw('dashboard.jobs.new.errSalaryTooHigh'))
    .nullable()
    .default(null),
)

/**
 * Blank in every form an emptied input hands back, mapped to "not stated"
 * before the inner schema sees it — the same reason `salaryAmountSchema`
 * exists: a cleared number input yields `''`, which coerces to 0.
 */
function blankToNull<T extends z.ZodTypeAny>(schema: T) {
  return z.preprocess(
    value => (value === '' || value === null || value === undefined || (typeof value === 'number' && Number.isNaN(value))
      ? null
      : value),
    schema,
  )
}

/** What a date input produces. Validated as a real date server-side. */
const calendarDaySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, t('dashboard.jobs.new.errPickDate'))

const formSchema = z.object({
  title: z.string().trim().min(1, t('dashboard.jobs.new.errTitleRequired')).max(200, t('dashboard.jobs.new.errTitleTooLong')),
  description: z.string().trim().max(100_000, t('dashboard.jobs.new.errDescriptionTooLong')),
  // Optional here on purpose: a draft may be half-filled. Publishing is what
  // requires a placeable location — see `validatePublishLocation`.
  locationCity: z.string().trim().max(120).nullable().default(null),
  locationRegion: z.string().trim().max(120).nullable().default(null),
  locationCountry: z.string().trim().length(2).nullable().default(null),
  locationPostalCode: z.string().trim()
    .max(POSTAL_CODE_MAX_LENGTH, t('dashboard.jobs.new.errPostalTooLong', { max: POSTAL_CODE_MAX_LENGTH }))
    .refine(value => !value || isValidPostalCode(value), t('dashboard.jobs.new.errPostalInvalid'))
    .transform(normalizePostalCode)
    .nullable()
    .default(null),
  type: z.enum(JOB_TYPES),
  experienceLevel: blankToNull(z.enum(EXPERIENCE_LEVELS).nullable().default(null)),
  remoteStatus: z.enum(['remote', 'hybrid', 'onsite']).optional(),
  // Per-field only. Whether the parts add up to a range a board can read is
  // checked in `salaryBlockers`, for the same reason the publish requirements
  // live there: this schema also gates draft restore, and a draft caught
  // mid-typing must still come back.
  salaryMin: salaryAmountSchema,
  salaryMax: salaryAmountSchema,
  salaryCurrency: z.preprocess(
    value => (typeof value === 'string' && value.trim() ? value.trim().toUpperCase() : null),
    z.string().regex(/^[A-Z]{3}$/, t('dashboard.jobs.new.errCurrencyCode')).nullable().default(null),
  ),
  salaryUnit: z.preprocess(
    value => (value === '' ? null : value),
    z.enum(SALARY_UNITS).nullable().default(null),
  ),
  salaryNegotiable: z.boolean().default(false),
  department: blankToNull(
    z.string().trim().max(DEPARTMENT_MAX_LENGTH, t('dashboard.jobs.new.errDepartmentTooLong', { max: DEPARTMENT_MAX_LENGTH })).nullable().default(null),
  ),
  departmentId: blankToNull(z.string().uuid().nullable().default(null)),
  validThrough: blankToNull(calendarDaySchema.nullable().default(null)),
  // Blank means one: a cleared field is not a role hiring nobody.
  openings: z.preprocess(
    value => (value === '' || value === null || value === undefined ? 1 : value),
    z.coerce.number()
      .int(t('dashboard.jobs.new.errWholeNumber'))
      .min(OPENINGS_MIN, tw('dashboard.jobs.new.errOpeningsMin'))
      .max(OPENINGS_MAX, t('dashboard.jobs.new.errOpeningsMax', { max: OPENINGS_MAX.toLocaleString() })),
  ),
  positionPercentage: blankToNull(
    z.coerce.number()
      .int(t('dashboard.jobs.new.errWholeNumber'))
      .min(POSITION_PERCENTAGE_MIN, t('dashboard.jobs.new.errPositionMin'))
      .max(POSITION_PERCENTAGE_MAX, t('dashboard.jobs.new.errPositionMax'))
      .nullable()
      .default(null),
  ),
  startDate: blankToNull(calendarDaySchema.nullable().default(null)),
})

const draftQuestionSchema = z.object({
  id: z.string().min(1),
  label: z.string().trim().min(1).max(500),
  type: z.enum(['short_text', 'long_text', 'single_select', 'multi_select', 'number', 'date', 'url', 'checkbox', 'file_upload', 'ranking']),
  description: z.string().trim().max(1000).nullish(),
  required: z.boolean(),
  options: z.array(z.string().trim().min(1).max(200)).max(50).nullish(),
  showIf: z.object({ questionId: z.string().min(1), values: z.array(z.string()).min(1) }).nullish(),
  fileKinds: z.array(z.enum(['documents', 'spreadsheets', 'images', 'audio', 'video'])).nullish(),
})

/**
 * A restored step-2 draft. `z.preprocess` reads the CV field's old boolean
 * shape: a draft saved before it had three states would otherwise fail the
 * parse outright, and the recruiter would come back to find the whole of step 2
 * — screening questions included — reset to defaults.
 */
const applicationFormSchema = z.preprocess(
  (value) => {
    if (!value || typeof value !== 'object') return value
    const draft = value as Record<string, unknown>
    if ('resumeRequirement' in draft || !('requireResume' in draft)) return value
    const { requireResume, ...rest } = draft
    return { ...rest, resumeRequirement: requireResume ? 'required' : 'optional' }
  },
  z.object({
    phoneRequirement: z.enum(['hidden', 'optional', 'required']),
    resumeRequirement: z.enum(['hidden', 'optional', 'required']),
    requireCoverLetter: z.boolean(),
    pageDesign: z.enum(['classic', 'premium']).default('classic'),
    heroAssetId: z.string().uuid().nullable().default(null),
    heroPosition: z.number().int().min(0).max(100).default(50),
    questions: z.array(draftQuestionSchema).max(50),
  }),
)

const scoringCriterionDraftSchema = z.object({
  key: z.string().trim().min(1).max(100).regex(/^[a-z][a-z0-9_]*$/),
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().max(1000),
  category: z.enum(['technical', 'experience', 'soft_skills', 'education', 'culture', 'custom']),
  maxScore: z.number().int().min(1).max(100),
  weight: z.number().int().min(0).max(100),
})

// Check if at least one AI provider is configured with a valid API key.
// /api/ai-config returns an array of configurations now (multi-config era).
interface AiConfigCheckRow { hasApiKey: boolean }
const { data: aiConfigData } = useFetch<AiConfigCheckRow[]>('/api/ai-config', { key: 'ai-config-check', headers: useRequestHeaders(['cookie']) })
const isAiConfigured = computed(() => {
  return Array.isArray(aiConfigData.value) && aiConfigData.value.some((c) => c.hasApiKey)
})

type GeneratedQuestionResponse = {
  questions: Array<{
    label: string
    type: QuestionType
    description: string | null
    required: boolean
    options: string[] | null
  }>
  emptyReason?: 'insufficient_description' | 'no_grounded_questions' | 'no_gaps' | null
}

type AiQuestionGenerationMode = 'fill_gaps' | 'replace'

/** What the drafts are grounded in: the ad the model was actually shown. */
function jobSourceFingerprint() {
  return `${form.value.title.trim()}\n\n${form.value.description.trim()}`
}

function questionsFingerprint(questions: DraftQuestion[]) {
  return JSON.stringify(questions.map(question => [
    question.label.trim(), question.type, question.description?.trim() ?? '',
    !!question.required, question.options ?? [],
  ]))
}

/** True while the form still holds exactly what the last draft produced. */
const aiDraftsUntouched = computed(() =>
  !!aiDraftedQuestions.value
  && questionsFingerprint(aiDraftedQuestions.value) === questionsFingerprint(applicationForm.value.questions))

/** True once the ad has been edited since those drafts were written. */
const aiQuestionsFromOldAd = computed(() =>
  aiQuestionSource.value !== null && aiQuestionSource.value !== jobSourceFingerprint())

/**
 * Draft the application questions once, while step 2 is open. Existing or
 * restored questions always win: a background AI response must never replace
 * work the recruiter has already done.
 */
async function generateAiQuestions(
  mode: AiQuestionGenerationMode = 'replace',
  showFailure = true,
  { redraft = false }: { redraft?: boolean } = {},
) {
  if (aiQuestionGenerationState.value === 'running' || aiQuestionImportState.value === 'running') return

  if (applicationForm.value.questions.length > 0) {
    // Automatic drafting must never overwrite restored or recruiter-written
    // questions. A deliberate click chooses whether to add gaps or replace —
    // and `redraft` is the one automatic case that may, because what it
    // replaces is untouched drafts written from an ad that has since changed.
    if (!showFailure && !redraft) return
  }

  const { title, description } = form.value
  if (!title || !description) return

  aiQuestionGenerationState.value = 'running'
  aiQuestionGenerationError.value = null
  const questionsBeforeGeneration = applicationForm.value.questions.map(question => ({
    ...question,
    options: question.options ? [...question.options] : question.options,
  }))
  try {
    const existingQuestions = applicationForm.value.questions.map(question => ({
      label: question.label,
      type: question.type,
      description: question.description ?? null,
      required: question.required,
      options: question.options ?? null,
    }))
    const hadExistingQuestions = existingQuestions.length > 0
    const result = await $fetch<GeneratedQuestionResponse>('/api/ai-config/generate-questions', {
      method: 'POST',
      body: {
        title,
        description,
        mode,
        existingQuestions: mode === 'fill_gaps' ? existingQuestions : [],
      },
    })

    const generated = result.questions.map(question => ({
      id: crypto.randomUUID(),
      label: question.label,
      type: question.type,
      description: question.description,
      required: question.required,
      options: question.options,
    }))

    // Recorded even for an empty result: the model has now seen this ad, and
    // reopening step 2 must not ask it the same question again.
    aiQuestionSource.value = jobSourceFingerprint()

    if (generated.length === 0) {
      aiQuestionGenerationState.value = 'done'
      if (result.emptyReason === 'insufficient_description') {
        aiQuestionGenerationError.value = tw('dashboard.jobs.new.aiNoDetail')
        toast.info(tw('dashboard.jobs.new.qNotEnoughDetail'), t('dashboard.jobs.new.qNotEnoughDetailBody'))
      }
      else if (mode === 'fill_gaps') {
        aiQuestionGenerationError.value = t('dashboard.jobs.new.aiAlreadyCovered')
        toast.info(t('dashboard.jobs.new.qNoMissing'), tw('dashboard.jobs.new.qNoMissingBody'))
      }
      else {
        aiQuestionGenerationError.value = tw('dashboard.jobs.new.aiNotSupported')
        toast.info(t('dashboard.jobs.new.qNoGrounded'), tw('dashboard.jobs.new.qNoGroundedBody'))
      }
      return
    }

    let appliedQuestionCount = generated.length
    if (mode === 'fill_gaps') {
      const existingLabels = new Set(applicationForm.value.questions.map(question =>
        question.label.trim().toLocaleLowerCase().replace(/\s+/g, ' '),
      ))
      const additions = generated.filter(question =>
        !existingLabels.has(question.label.trim().toLocaleLowerCase().replace(/\s+/g, ' ')),
      ).slice(0, Math.max(0, 50 - applicationForm.value.questions.length))
      applicationForm.value.questions = [...applicationForm.value.questions, ...additions]
      appliedQuestionCount = additions.length
      if (additions.length > 0) {
        questionsBeforeAiGeneration.value = questionsBeforeGeneration
        skipAutomaticQuestionGeneration.value = false
        toast.success(t('dashboard.jobs.new.qMissingAdded', additions.length))
      }
      else {
        toast.info(t('dashboard.jobs.new.qNoMissing'), tw('dashboard.jobs.new.qNoMissingBody'))
      }
    }
    else {
      applicationForm.value.questions = generated
      questionsBeforeAiGeneration.value = questionsBeforeGeneration
      skipAutomaticQuestionGeneration.value = false
      if (showFailure) {
        toast.success(
          hadExistingQuestions ? t('dashboard.jobs.new.qReplaced') : t('dashboard.jobs.new.qGenerated'),
          tw('dashboard.jobs.new.qGeneratedBody', { count: generated.length }),
        )
      }
    }
    aiQuestionGenerationState.value = 'done'
    aiDraftedQuestions.value = applicationForm.value.questions.map(question => ({
      ...question,
      options: question.options ? [...question.options] : question.options,
    }))
    if (redraft) {
      toast.info(t('dashboard.jobs.new.qRedrafted'), t('dashboard.jobs.new.qRedraftedBody'))
    }
    track('ai_screening_questions_generated', {
      question_count: appliedQuestionCount, auto: !showFailure, mode, redraft,
    })
  }
  catch (err: any) {
    const statusCode = err?.data?.statusCode ?? err?.statusCode
    const statusMessage = err?.data?.statusMessage ?? err?.statusMessage ?? err?.message
    const providerUnavailable = statusCode === 422 && /provider|openrouter|ai is not available|removed/i.test(statusMessage ?? '')
    aiQuestionGenerationState.value = providerUnavailable ? 'unavailable' : 'failed'
    aiQuestionGenerationError.value = providerUnavailable
      ? t('dashboard.jobs.new.qNoProvider')
      : t('dashboard.jobs.new.qNoneAdded')
    if (showFailure) {
      toast.error(t('dashboard.jobs.new.qGenerateFailed'), {
        message: aiQuestionGenerationError.value,
        details: statusMessage || t('dashboard.jobs.new.errServerNoDetail', { code: statusCode ?? t('dashboard.jobs.new.unknown') }),
        statusCode,
      })
    }
  }
}

function undoAiQuestionGeneration() {
  const previousQuestions = questionsBeforeAiGeneration.value
  if (!previousQuestions) return

  applicationForm.value.questions = previousQuestions.map(question => ({
    ...question,
    options: question.options ? [...question.options] : question.options,
  }))
  questionsBeforeAiGeneration.value = null
  aiQuestionSource.value = null
  aiDraftedQuestions.value = null
  skipAutomaticQuestionGeneration.value = true
  aiQuestionGenerationState.value = 'idle'
  aiQuestionGenerationError.value = null
  track('ai_screening_questions_generation_undone', { restored_question_count: previousQuestions.length })
  toast.info(
    previousQuestions.length > 0 ? t('dashboard.jobs.new.qRestored') : t('dashboard.jobs.new.qRemoved'),
  )
}

async function importAiQuestions(sourceText: string) {
  if (aiQuestionImportState.value === 'running' || aiQuestionGenerationState.value === 'running') return

  aiQuestionImportState.value = 'running'
  aiQuestionImportError.value = null

  try {
    const result = await $fetch<GeneratedQuestionResponse>('/api/ai-config/import-questions', {
      method: 'POST',
      body: { sourceText },
    })
    const imported = result.questions.map(question => ({
      id: crypto.randomUUID(),
      label: question.label,
      type: question.type,
      description: question.description,
      required: question.required,
      options: question.options,
    }))

    if (imported.length === 0) throw new Error(t('dashboard.jobs.new.qNoneInPaste'))
    applicationForm.value.questions = imported
    questionsBeforeAiGeneration.value = null
    aiQuestionGenerationState.value = 'idle'
    aiQuestionGenerationError.value = null
    aiQuestionImportState.value = 'done'
    track('ai_screening_questions_imported', { question_count: imported.length })
    toast.success(t('dashboard.jobs.new.qImported', imported.length))
  }
  catch (err: any) {
    const statusCode = err?.data?.statusCode ?? err?.statusCode
    const statusMessage = err?.data?.statusMessage ?? err?.statusMessage ?? err?.message
    const providerUnavailable = statusCode === 422 && /provider|openrouter|ai is not available|removed/i.test(statusMessage ?? '')
    aiQuestionImportState.value = providerUnavailable ? 'unavailable' : 'failed'
    aiQuestionImportError.value = providerUnavailable
      ? t('dashboard.jobs.new.qNoProvider')
      : t('dashboard.jobs.new.qNoneChanged')
    toast.error(t('dashboard.jobs.new.qImportFailed'), {
      message: aiQuestionImportError.value,
      details: statusMessage || t('dashboard.jobs.new.errServerNoDetail', { code: statusCode ?? t('dashboard.jobs.new.unknown') }),
      statusCode,
    })
  }
}

/**
 * Draft the questions when step 2 opens — and redraft them when the ad they
 * were written from is no longer the ad being published, as long as nobody has
 * edited them since. Recruiter-written or recruiter-edited questions are never
 * touched automatically; those are what the "regenerate" and "fill gaps"
 * buttons are for.
 */
function maybeDraftAiQuestions() {
  if (currentStep.value !== 2 || skipAutomaticQuestionGeneration.value) return
  if (!aiFeature('screeningQuestionGeneration')) return
  if (aiQuestionGenerationState.value === 'idle') {
    generateAiQuestions('replace', false)
    return
  }
  if (aiQuestionGenerationState.value === 'done' && aiQuestionsFromOldAd.value && aiDraftsUntouched.value) {
    generateAiQuestions('replace', false, { redraft: true })
  }
}

watch(currentStep, () => maybeDraftAiQuestions(), { immediate: true, flush: 'post' })

/**
 * Whether publishing also syndicates this role to the external job boards.
 *
 * Chosen on step 4 but declared here, with the rest of the persisted wizard
 * state, so the autosave below can read it. Defaults on: free distribution is
 * why most people publish at all. What it buys is the ability to say no *before*
 * the role goes out — a confidential or internal-only search cannot be un-sent
 * once the aggregators have picked it up.
 *
 * Off by default — and hidden — where the deployment has no feed to put the
 * role into: a developer's machine or a PR preview. The server refuses those
 * either way, so offering the choice would only be a promise it breaks.
 */
const { canSyndicateToBoards, syndicationBlockReason } = useBoardSyndication()
const distributeToBoards = ref(canSyndicateToBoards.value)

/**
 * Public, or reachable by link only. Unlisted takes the role off the career
 * page, the public board, the sitemap and the feed regardless of the toggle
 * above — the toggle only decides between "career page and boards" and
 * "career page only". See JOB_VISIBILITIES.
 */
const visibility = ref<JobVisibility>('public')
const isUnlisted = computed(() => visibility.value === 'unlisted')
/**
 * Internal: no page, no apply link, no feed. A pipeline the team fills by hand
 * from the talent bank, a CV import or a manual entry. Skips the board
 * completeness rules on publish for the same reason a test role does.
 */
const isInternal = computed(() => visibility.value === 'internal')
const visibilityChoices = computed(() => ([
  { value: 'public' as const, label: tw('dashboard.jobs.new.visibilityPublic'), body: tw('dashboard.jobs.new.visibilityPublicBody'), icon: Globe },
  { value: 'unlisted' as const, label: t('dashboard.jobs.new.unlisted'), body: tw('dashboard.jobs.new.unlistedBody'), icon: EyeOff },
  { value: 'internal' as const, label: t('dashboard.jobs.new.internal'), body: tw('dashboard.jobs.new.internalBody'), icon: Lock },
]))

/**
 * Whether this visit is the test-job walkthrough rather than a real role.
 * Declared here because the autosave below keys off it.
 */
const isTestMode = computed(() => route.query.mode === 'test')

// Auto-save to localStorage
//
// The walkthrough saves under its own key. It shares this page with the real
// wizard, so with one key the sample role would overwrite a half-finished real
// draft — and then come back in its place the next time someone starts a
// genuine role.
const AUTO_SAVE_KEY = 'reqcore-job-draft'
const TEST_AUTO_SAVE_KEY = 'reqcore-job-draft-test'
const autoSaveKey = computed(() => (isTestMode.value ? TEST_AUTO_SAVE_KEY : AUTO_SAVE_KEY))

function saveFormToStorage() {
  if (!import.meta.client) return
  try {
    const data = {
      form: form.value,
      applicationForm: applicationForm.value,
      questionsBeforeAiGeneration: questionsBeforeAiGeneration.value,
      aiQuestionSource: aiQuestionSource.value,
      aiDraftedQuestions: aiDraftedQuestions.value,
      skipAutomaticQuestionGeneration: skipAutomaticQuestionGeneration.value,
      scoringCriteria: scoringCriteria.value,
      scoringMode: scoringMode.value,
      autoScoreOnApply: autoScoreOnApply.value,
      distributeToBoards: distributeToBoards.value,
      visibility: visibility.value,
      currentStep: currentStep.value,
    }
    localStorage.setItem(autoSaveKey.value, JSON.stringify(data))
  } catch { /* storage full or unavailable */ }
}

function openDraftPreview() {
  saveFormToStorage()
  // The mode travels with the link so the preview reads the same key we just wrote.
  const path = localePath(isTestMode.value
    ? { path: '/dashboard/jobs/preview', query: { mode: 'test' } }
    : '/dashboard/jobs/preview')
  window.open(path, '_blank', 'noopener,noreferrer')
}

function restoreFormFromStorage() {
  if (!import.meta.client) return
  try {
    const raw = localStorage.getItem(autoSaveKey.value)
    if (!raw) return
    const data = z.object({
      form: z.unknown().optional(),
      applicationForm: z.unknown().optional(),
      questionsBeforeAiGeneration: z.unknown().optional(),
      aiQuestionSource: z.unknown().optional(),
      aiDraftedQuestions: z.unknown().optional(),
      skipAutomaticQuestionGeneration: z.unknown().optional(),
      scoringCriteria: z.unknown().optional(),
      scoringMode: z.unknown().optional(),
      autoScoreOnApply: z.unknown().optional(),
      distributeToBoards: z.unknown().optional(),
      visibility: z.unknown().optional(),
      currentStep: z.unknown().optional(),
    }).parse(JSON.parse(raw))

    const storedForm = formSchema.safeParse(data.form)
    if (storedForm.success) {
      form.value = {
        ...storedForm.data,
        remoteStatus: storedForm.data.remoteStatus,
      }
    }

    const storedApplicationForm = applicationFormSchema.safeParse(data.applicationForm)
    if (storedApplicationForm.success) applicationForm.value = storedApplicationForm.data

    const storedQuestionsBeforeAiGeneration = z.array(draftQuestionSchema).max(50).safeParse(data.questionsBeforeAiGeneration)
    if (storedQuestionsBeforeAiGeneration.success) {
      questionsBeforeAiGeneration.value = storedQuestionsBeforeAiGeneration.data
      aiQuestionGenerationState.value = 'done'
    }

    // What the restored drafts were written from. A draft saved before this
    // existed restores without it, and is then left exactly as it was: with no
    // provenance there is nothing to compare the ad against.
    const storedAiQuestionSource = z.string().max(200_000).safeParse(data.aiQuestionSource)
    if (storedAiQuestionSource.success) aiQuestionSource.value = storedAiQuestionSource.data

    const storedAiDraftedQuestions = z.array(draftQuestionSchema).max(50).safeParse(data.aiDraftedQuestions)
    if (storedAiDraftedQuestions.success) aiDraftedQuestions.value = storedAiDraftedQuestions.data

    const storedSkipAutomaticQuestionGeneration = z.boolean().safeParse(data.skipAutomaticQuestionGeneration)
    if (storedSkipAutomaticQuestionGeneration.success) {
      skipAutomaticQuestionGeneration.value = storedSkipAutomaticQuestionGeneration.data
    }

    const storedCriteria = z.array(scoringCriterionDraftSchema).max(20).safeParse(data.scoringCriteria)
    if (storedCriteria.success) scoringCriteria.value = storedCriteria.data

    const storedMode = z.enum(['none', 'premade', 'ai', 'custom']).safeParse(data.scoringMode)
    if (storedMode.success) scoringMode.value = storedMode.data

    const storedAutoScore = z.boolean().safeParse(data.autoScoreOnApply)
    if (storedAutoScore.success) autoScoreOnApply.value = storedAutoScore.data

    // A draft saved before this deployment lost the ability to syndicate — or
    // on another machine entirely — must not restore an opt-in that cannot hold.
    const storedDistribute = z.boolean().safeParse(data.distributeToBoards)
    if (storedDistribute.success) distributeToBoards.value = storedDistribute.data && canSyndicateToBoards.value

    const storedVisibility = z.enum(JOB_VISIBILITIES).safeParse(data.visibility)
    if (storedVisibility.success) visibility.value = storedVisibility.data

    const storedStep = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]).safeParse(data.currentStep)
    currentStep.value = storedStep.success && storedForm.success ? storedStep.data : 1
  } catch { /* corrupted data, ignore */ }
}

function clearFormStorage() {
  if (!import.meta.client) return
  try { localStorage.removeItem(autoSaveKey.value) } catch { /* ignore */ }
}

// ─────────────────────────────────────────────
// Test mode (?mode=test)
// ─────────────────────────────────────────────

/**
 * The walkthrough for someone evaluating Reqcore rather than hiring.
 *
 * They are taken through the real wizard on purpose — trying the create-a-job
 * flow is usually the thing they came to do, so replacing it with a canned
 * preview would skip the tour. What they are spared is the blank page: every
 * step arrives filled in with a believable role they can read, edit or click
 * straight past. That is the step people were faking their way through when
 * they typed "asdf" into the title to get to the end.
 *
 * The `?mode=test` flag itself is declared up with the autosave, which keys off it.
 */

/** Which steps have played their reveal, so going back doesn't replay it. */
const revealedSteps = ref(new Set<number>())
const isRevealing = ref(false)

function applySampleContent() {
  // A grants workspace walks through a sample grant programme instead of a
  // support-desk role; the server seeds the matching applicants.
  const sample = sampleFixtureFor(workspaceMode.value)
  form.value = { ...emptyForm(), ...sample.form }
  applicationForm.value = {
    phoneRequirement: 'optional',
    resumeRequirement: 'required',
    requireCoverLetter: false,
    pageDesign: 'classic',
    heroAssetId: null,
    heroPosition: 50,
    questions: sample.questions.map(q => ({ id: crypto.randomUUID(), ...q })),
  }
  scoringCriteria.value = sample.criteria.map(c => ({ ...c }))
  scoringMode.value = 'custom'
  autoScoreOnApply.value = false
}

/**
 * Fades the step's newly-filled content in rather than having it appear
 * instantly, so it reads as the wizard filling itself in for you. Skipped
 * entirely under `prefers-reduced-motion`, and it never gates interaction —
 * the fields are live throughout, the animation is only opacity.
 */
async function revealStep(step: number) {
  if (!isTestMode.value || revealedSteps.value.has(step)) return
  revealedSteps.value.add(step)

  if (import.meta.client && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

  isRevealing.value = true
  await nextTick()
  setTimeout(() => { isRevealing.value = false }, 480)
}

watch(currentStep, step => revealStep(step))

/**
 * Fills the wizard for whichever mode the URL asks for.
 *
 * The walkthrough always starts from the sample role, never from its own saved
 * copy, so it reads the same on every visit. The real wizard picks up whatever
 * draft was left behind — which is only the recruiter's own work, since the
 * walkthrough writes to a separate key.
 */
function loadForMode() {
  if (isTestMode.value) {
    applySampleContent()
    revealStep(1)
    track('sample_job_started')
  }
  else {
    restoreFormFromStorage()
  }
  // Pay that is already filled in is not something to go hunting for behind a
  // collapsed header.
  showCompensation.value = hasSalaryDetails.value
  showRoleDetails.value = hasRoleDetails.value
}

onMounted(loadForMode)

/**
 * The workspace's wording can arrive after mount (org settings still loading
 * on a client-side navigation). If the sample was filled in for the other
 * vocabulary and nobody has edited the title yet, swap it for the right one.
 */
watch(workspaceMode, (mode, previous) => {
  if (!isTestMode.value || mode === previous) return
  if (form.value.title !== sampleFixtureFor(previous).form.title) return
  applySampleContent()
  showCompensation.value = hasSalaryDetails.value
  showRoleDetails.value = hasRoleDetails.value
})

/**
 * Both modes live on this one page, so switching between them (New Job in the
 * top bar, a link back to the real wizard) changes the query without
 * remounting. Without this the sample role would sit in the fields of what is
 * now a real role, waiting to be deleted by hand.
 */
watch(isTestMode, () => {
  resetFormState()
  revealedSteps.value.clear()
  loadForMode()
})

// Reset all wizard state to initial values (called when user clicks "New Job" again)
function resetState() {
  resetFormState()
  clearFormStorage()
}

/** The field reset on its own — leaves whatever is in storage alone. */
function resetFormState() {
  currentStep.value = 1
  form.value = emptyForm()
  showCompensation.value = false
  showRoleDetails.value = false
  applicationForm.value = {
    phoneRequirement: 'optional',
    resumeRequirement: 'required',
    requireCoverLetter: false,
    pageDesign: 'classic',
    heroAssetId: null,
    heroPosition: 50,
    questions: [],
  }
  aiQuestionGenerationState.value = 'idle'
  aiQuestionGenerationError.value = null
  questionsBeforeAiGeneration.value = null
  aiQuestionSource.value = null
  aiDraftedQuestions.value = null
  skipAutomaticQuestionGeneration.value = false
  aiQuestionImportState.value = 'idle'
  aiQuestionImportError.value = null
  scoringCriteria.value = []
  scoringMode.value = 'none'
  autoScoreOnApply.value = false
  autoCriteriaState.value = 'idle'
  distributeToBoards.value = canSyndicateToBoards.value
  visibility.value = 'public'
  isPublished.value = false
  createdJobId.value = ''
  createdJobSlug.value = ''
  finalApplicationLink.value = ''
  finalCopyState.value = 'idle'
  errors.value = {}
}

// Shared signal incremented by AppTopBar when the user is already on this page
const newJobResetSignal = useState('new-job-reset-signal', () => 0)
watch(newJobResetSignal, (next, prev) => {
  if (next > prev) resetState()
})

// Auto-save when step changes or form data changes
watch([currentStep, form, applicationForm, questionsBeforeAiGeneration, aiQuestionSource, aiDraftedQuestions, skipAutomaticQuestionGeneration, scoringCriteria, scoringMode, autoScoreOnApply, distributeToBoards, visibility], () => {
  saveFormToStorage()
}, { deep: true })


// Step 4: Publish & Distribute
const publishChoice = ref<'publish' | 'draft'>('publish')
const isPublished = ref(false)
const createdJobSlug = ref('')
const createdJobId = ref('')
const finalApplicationLink = ref('')
/**
 * Whether the auto-copy on publish actually landed. The button promises a copy,
 * so the success screen has to say which of the two happened — a blocked
 * clipboard (insecure context, denied permission) otherwise sends the recruiter
 * away believing they hold the link.
 */
const finalCopyState = ref<'idle' | 'copied' | 'failed'>('idle')

function validateStep1(): boolean {
  const result = formSchema.safeParse(form.value)
  if (!result.success) {
    errors.value = {}
    for (const issue of result.error.issues) {
      const field = issue.path[0]?.toString()
      if (field) errors.value[field] = issue.message
    }
    return false
  }
  errors.value = {}
  return true
}

// Pure check with no side-effects so it never populates errors on its own
const isStep1Valid = computed(() => formSchema.safeParse(form.value).success)

/**
 * What the job boards need before this role can go live: a placeable location
 * and a description that isn't a stub. A role published without them is live
 * but invisible, so the wizard asks for them here rather than letting the
 * recruiter find out from a rejected upload.
 *
 * "Save & exit" is the escape hatch — a draft is allowed to be incomplete.
 */
// An internal role has no page for anyone to read, so the board completeness
// rules are not requirements for it — the server skips them on the same
// condition (see server/api/jobs/index.post.ts).
// A grants workspace's programs never go to job boards (server/routes/jobs.xml.ts).
const publishBlockers = computed(() => isInternal.value || workspaceMode.value === 'grants' ? [] : missingPublishRequirements({
  description: form.value.description,
  locationCountry: form.value.locationCountry,
  remoteStatus: form.value.remoteStatus,
  // A deadline that has already passed would publish a role no board shows.
  validThrough: form.value.validThrough && calendarDaySchema.safeParse(form.value.validThrough).success
    ? endOfDayUtc(form.value.validThrough)
    : null,
}))

const descriptionChars = computed(() => descriptionLength(form.value.description))

/**
 * Whether publishing is currently barred. This is the only place the board
 * rules stop anyone: the wizard is otherwise free to move, and "Save & exit"
 * writes a draft regardless.
 *
 * Mirrors the server, which runs `assertPublishable` for every visibility
 * except internal (server/api/jobs/index.post.ts) — unlisted included. The
 * step 4 notice used to hide itself for unlisted roles, so those failed the
 * publish call with a 422 the recruiter was never warned about.
 */
const isPublishBlocked = computed(() => publishBlockers.value.length > 0)

/**
 * What a stated pay range still needs before it means anything.
 *
 * A bare pair of numbers is worse than no salary at all — the boards render it
 * against whatever currency they assume, so "50000–70000" can reach candidates
 * as dollars in a role that pays kroner. Only checked once the recruiter has
 * actually typed an amount: saying nothing about pay stays free.
 */
const salaryBlockers = computed<{ field: string, reason: string }[]>(() => {
  const { salaryMin, salaryMax, salaryCurrency, salaryUnit, salaryNegotiable } = form.value
  if (salaryNegotiable) return []
  if (salaryMin == null && salaryMax == null) return []

  const blockers: { field: string, reason: string }[] = []
  if (salaryMin != null && salaryMax != null && salaryMax < salaryMin) {
    blockers.push({ field: 'salaryMax', reason: tw('dashboard.jobs.new.errSalaryMaxBelowMin') })
  }
  if (!salaryCurrency) {
    blockers.push({ field: 'salaryCurrency', reason: t('dashboard.jobs.new.errCurrencyMissing') })
  }
  if (!salaryUnit) {
    blockers.push({ field: 'salaryUnit', reason: t('dashboard.jobs.new.errUnitMissing') })
  }
  return blockers
})

function validateSalary(): boolean {
  if (salaryBlockers.value.length === 0) return true
  // Never leave the reason folded away — this is what the Next button is
  // waiting on, and submit bounces the user back to this step for it.
  showCompensation.value = true
  for (const blocker of salaryBlockers.value) {
    errors.value = { ...errors.value, [blocker.field]: blocker.reason }
  }
  return false
}

/**
 * Blur handler for the pay fields. The per-field rules live in the schema and
 * the cross-field ones in `salaryBlockers`, so both have to run to get a
 * complete answer — and `validateStep1` wipes `errors`, so it has to run first.
 */
function validateSalaryFields() {
  validateStep1()
  validateSalary()
}

function validatePublishRequirements(): boolean {
  if (publishBlockers.value.length === 0) return true
  for (const blocker of publishBlockers.value) {
    errors.value = { ...errors.value, [blocker.field]: blocker.reason }
  }
  return false
}

/**
 * Everything Job details has to have before the wizard moves past it.
 *
 * Board readiness is deliberately *not* part of this. The publish requirements
 * gate publishing, which is the moment they actually matter; gating Next on
 * them instead stranded a recruiter who had a title and two lines of
 * description but wanted to set up screening questions and scoring first. The
 * bar itself is unchanged — see `publishBlockers` and the step 4 publish gate.
 *
 * What stays here is what must be true for the wizard's own state to be
 * coherent: the schema, and a pay range that isn't half-typed.
 */
function validateJobDetails(): boolean {
  // Order matters: `validateStep1` clears `errors`, so it has to run first.
  const schemaValid = validateStep1()
  const salaryReady = validateSalary()
  return schemaValid && salaryReady
}

const canGoNext = computed(() => {
  if (currentStep.value === 1) {
    return isStep1Valid.value && salaryBlockers.value.length === 0
  }
  return true
})

function goToStep(step: 1 | 2 | 3 | 4) {
  if (step === currentStep.value) return
  // Validate step 1 before leaving it
  if (currentStep.value === 1 && step > 1 && !validateJobDetails()) return
  currentStep.value = step
}

function nextStep() {
  if (currentStep.value < 4) {
    if (currentStep.value === 1 && !validateJobDetails()) return
    currentStep.value = (currentStep.value === 2 && !scoringStepEnabled.value ? 4 : currentStep.value + 1) as typeof currentStep.value
  }
}

function prevStep() {
  if (currentStep.value > 1) {
    currentStep.value = (currentStep.value === 4 && !scoringStepEnabled.value ? 2 : currentStep.value - 1) as typeof currentStep.value
  }
}

// AI-Free mode: never land on the scoring step (e.g. from a restored draft),
// and never save the job with AI scoring criteria.
// Watches the step too, because a restored draft sets step and criteria after
// setup has run.
watch([scoringStepEnabled, currentStep], ([enabled]) => {
  if (enabled) return
  if (currentStep.value === 3) currentStep.value = 4
  scoringCriteria.value = []
  scoringMode.value = 'none'
}, { immediate: true })

watch(currentStep, async () => {
  await nextTick()
  // The step column scrolls on wide screens; the page itself on narrow ones.
  wizardEditor.value?.scrollTo({ top: 0, behavior: 'auto' })
  wizardEditor.value?.parentElement?.scrollTo({ top: 0, behavior: 'auto' })
})

const requestUrl = useRequestURL()
// Preview only — the wizard never sends a slug, so the server derives the real
// one from the title on create. Shares `slugifyJobBase` with it so what is shown
// here is what gets minted; the suffix is drawn server-side, hence the xs.
const applicationLink = computed(() => {
  const base = `${requestUrl.protocol}//${requestUrl.host}`
  const slugBase = form.value.title.trim() ? slugifyJobBase(form.value.title) : 'new-job'
  return `${base}/jobs/${slugBase}-xxxxxxxx/apply`
})

async function copyApplicationLink() {
  try {
    await navigator.clipboard.writeText(applicationLink.value)
    linkCopied.value = true
    setTimeout(() => {
      linkCopied.value = false
    }, 2000)
  } catch {
    // ignore clipboard issues silently
  }
}

// ─────────────────────────────────────────────
// Career page integration (Step 4)
// A published role is automatically listed on the org's branded career page.
// Surface that page as the primary distribution destination.
// ─────────────────────────────────────────────
// The career page link itself is rendered by JobPromotePanel; this flag only
// drives the upgrade nudge shown to orgs whose plan doesn't include it.
const canUseCareerPage = computed(() => hasPlanFeature('careerPage'))

async function handleSubmit(mode: 'publish' | 'draft' = publishChoice.value) {
  if (isSubmitting.value) return

  // Ensure step 1 is valid before submit
  if (!validateStep1()) {
    currentStep.value = 1
    return
  }

  if (mode === 'publish' && !validatePublishRequirements()) {
    currentStep.value = 1
    return
  }

  // Applies to drafts too: a half-stated range is the kind of thing that gets
  // published later without ever being looked at again.
  if (!validateSalary()) {
    currentStep.value = 1
    return
  }

  const normalizedForm = formSchema.parse(form.value)
  isSubmitting.value = true
  try {
    const created = await createJob({
      title: normalizedForm.title,
      description: normalizedForm.description || undefined,
      locationCity: normalizedForm.locationCity,
      locationRegion: normalizedForm.locationRegion,
      locationCountry: normalizedForm.locationCountry,
      locationPostalCode: normalizedForm.locationPostalCode,
      type: normalizedForm.type,
      experienceLevel: normalizedForm.experienceLevel,
      remoteStatus: normalizedForm.remoteStatus,
      department: normalizedForm.department,
      // A restored draft may name a department that has since been deleted.
      departmentId: departmentOptions.value.some(d => d.id === normalizedForm.departmentId) ? normalizedForm.departmentId : null,
      validThrough: normalizedForm.validThrough ? endOfDayUtc(normalizedForm.validThrough) : null,
      openings: normalizedForm.openings,
      positionPercentage: normalizedForm.positionPercentage,
      startDate: normalizedForm.startDate,
      visibility: visibility.value,
      // "Negotiable" and a range are mutually exclusive on the public listing,
      // so only one of them is ever sent.
      salaryNegotiable: normalizedForm.salaryNegotiable,
      salaryMin: normalizedForm.salaryNegotiable ? null : normalizedForm.salaryMin,
      salaryMax: normalizedForm.salaryNegotiable ? null : normalizedForm.salaryMax,
      salaryCurrency: normalizedForm.salaryNegotiable ? null : normalizedForm.salaryCurrency,
      salaryUnit: normalizedForm.salaryNegotiable ? null : normalizedForm.salaryUnit,
      phoneRequirement: applicationForm.value.phoneRequirement,
      resumeRequirement: applicationForm.value.resumeRequirement,
      requireCoverLetter: applicationForm.value.requireCoverLetter,
      pageDesign: applicationForm.value.pageDesign,
      // Only the premium layout has a hero, so a photo picked and then switched
      // away from is not carried onto a classic page.
      heroAssetId: applicationForm.value.pageDesign === 'premium'
        ? applicationForm.value.heroAssetId
        : null,
      heroPosition: applicationForm.value.heroPosition,
      autoScoreOnApply: willAutoScoreOnApply.value,
      status: mode === 'publish' ? 'open' : 'draft',
      distributeToBoards: distributeToBoards.value,
      isTest: isTestMode.value,
      questions: applicationForm.value.questions.map((question, index) => ({
        label: question.label,
        type: question.type,
        description: question.description || undefined,
        required: question.required,
        options: question.options || undefined,
        displayOrder: index,
        // The draft id lets a rule name its trigger before either has a real id.
        ref: question.id,
        showIf: question.showIf ?? undefined,
        fileKinds: question.type === 'file_upload' ? (question.fileKinds ?? undefined) : undefined,
      })),
      criteria: scoringCriteria.value.map((criterion, index) => ({
        key: criterion.key,
        name: criterion.name,
        description: criterion.description || undefined,
        category: criterion.category,
        maxScore: criterion.maxScore,
        weight: criterion.weight,
        displayOrder: index,
      })),
    })

    track('job_created')

    if (mode === 'publish' && created?.id) {
      // Build the real application link
      const base = `${requestUrl.protocol}//${requestUrl.host}`
      const slug = created.slug || created.id
      finalApplicationLink.value = applicationForm.value.pageDesign === 'premium'
        ? `${base}/jobs/${slug}`
        : `${base}/jobs/${slug}/apply`
      createdJobSlug.value = slug
      createdJobId.value = created.id

      track('job_published')

      // The payoff. A walkthrough that ends on an empty pipeline has shown a
      // form, not a product — so the test role arrives already holding a ranked
      // shortlist, and we take them straight to it rather than to a share link
      // they have nobody to send.
      if (isTestMode.value) {
        isPopulatingSample.value = true
        try {
          await $fetch(`/api/jobs/${created.id}/sample-applicants`, { method: 'POST' })
          track('sample_job_published')
          await navigateTo(localePath(`/dashboard/jobs/${created.id}`))
          return
        } catch {
          // The job itself is real and saved; only its sample applicants failed.
          // Send them to it anyway rather than stranding them in the wizard.
          toast.add({
            type: 'warning',
            title: tw('dashboard.jobs.new.toastTestJobCreated'),
            message: t('dashboard.jobs.new.toastSampleFailed'),
          })
          await navigateTo(localePath(`/dashboard/jobs/${created.id}`))
          return
        } finally {
          isPopulatingSample.value = false
          clearFormStorage()
        }
      }

      // Auto-copy to clipboard. Either outcome is reported on the success
      // screen below; the copy is a convenience, never a reason to fail the
      // publish that already succeeded.
      try {
        await navigator.clipboard.writeText(finalApplicationLink.value)
        finalCopyState.value = 'copied'
      } catch {
        finalCopyState.value = 'failed'
      }

      isPublished.value = true
    } else {
      // Saved as draft — go to jobs list
      await navigateTo(localePath('/dashboard/jobs'))
    }
    clearFormStorage()
  } catch (err: any) {
    // Opening the role would pass a plan cap — offer a demo instead of a
    // dead-end toast. Their work is auto-saved, so they can book the call or
    // save as draft without losing anything.
    if (err?.data?.data?.code === 'ACTIVE_ROLE_LIMIT') {
      limitUpsellMax.value = err.data.data.limit ?? 1
      showLimitUpsell.value = true
      track('job_limit_upsell_shown')
      return
    }
    // The publish guard names the field that fixes it, so send the recruiter
    // back to Job details with the message on that input.
    const blockedField = err?.data?.data?.field
    if (blockedField) {
      errors.value = { ...errors.value, [blockedField]: err.data.statusMessage }
      currentStep.value = 1
    }
    const statusMessage = err?.data?.statusMessage ?? tw('dashboard.jobs.new.errCreateGeneric')
    toast.error(tw('dashboard.jobs.new.toastCreateFailed'), {
      message: statusMessage,
      statusCode: err?.data?.statusCode,
    })
  } finally {
    isSubmitting.value = false
  }
}

// From the upsell modal: keep the user's work by saving the role as a draft
// (drafts don't count against the active-role cap) and head to the jobs list.
async function saveAsDraftFromUpsell() {
  showLimitUpsell.value = false
  await handleSubmit('draft')
}

/** The pay line on the step 4 review, or nothing when pay was left unstated. */
const salarySummary = computed(() => {
  const { salaryMin, salaryMax, salaryCurrency, salaryUnit, salaryNegotiable } = form.value
  if (salaryNegotiable) return tw('dashboard.jobs.new.negotiableShort')
  if (salaryMin == null && salaryMax == null) return null

  const amounts = [salaryMin, salaryMax].filter((value): value is number => value != null)
  const unit = salaryUnit && !isGrants.value ? ` ${t('dashboard.jobs.new.perUnit', { unit: salaryUnitLabels.value[salaryUnit].toLowerCase() })}` : ''
  return `${salaryCurrency ?? ''} ${amounts.map(value => value.toLocaleString()).join(' – ')}${unit}`.trim()
})

/** Suggestions only — any ISO 4217 code can still be typed. */
const COMMON_CURRENCIES = ['NOK', 'SEK', 'DKK', 'EUR', 'GBP', 'USD', 'CHF', 'PLN', 'CAD', 'AUD']

/**
 * Pay amounts are grouped as they are typed — "3,000,000" rather than
 * "3000000", where a missing or extra zero is genuinely hard to see.
 *
 * Commas regardless of locale, and every non-digit stripped on the way back in.
 * A locale-aware separator would be the obvious alternative, but `nb-NO` groups
 * with a non-breaking space, which is invisible in an input and does not survive
 * being pasted back out.
 */
const SALARY_MAX_DIGITS = 9

function groupDigits(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

function formatSalaryInput(value: number | null): string {
  return value == null ? '' : groupDigits(String(value))
}

const salaryMinDisplay = computed(() => formatSalaryInput(form.value.salaryMin))
const salaryMaxDisplay = computed(() => formatSalaryInput(form.value.salaryMax))

/**
 * Reads the digits out of whatever was typed and writes the grouped form back.
 *
 * The caret is placed by counting digits rather than characters: inserting a
 * comma shifts every position after it, so restoring the raw offset would drop
 * the caret a place backwards on each group boundary the user types past.
 *
 * The field itself stays `number | null`. A cleared input hands back `''`, and
 * `'' != null`, so an empty string left in state would read as a stated salary
 * and start demanding a currency for it.
 */
function onSalaryInput(field: 'salaryMin' | 'salaryMax', event: Event) {
  const input = event.target as HTMLInputElement
  const digitsBeforeCaret = (input.value.slice(0, input.selectionStart ?? input.value.length).match(/\d/g) ?? []).length

  const digits = input.value.replace(/\D/g, '').slice(0, SALARY_MAX_DIGITS).replace(/^0+(?=\d)/, '')
  form.value[field] = digits ? Number.parseInt(digits, 10) : null

  const formatted = groupDigits(digits)
  input.value = formatted

  // Walk forward past `digitsBeforeCaret` digits, so the caret lands in the
  // same place in the number even though the separators have moved.
  let caret = 0
  let seen = 0
  while (caret < formatted.length && seen < digitsBeforeCaret) {
    if (/\d/.test(formatted[caret]!)) seen++
    caret++
  }
  input.setSelectionRange(caret, caret)
}

function onCurrencyInput(event: Event) {
  const raw = (event.target as HTMLInputElement).value.trim().toUpperCase()
  // Uppercased in state, not just in CSS: the feed writes whatever is stored,
  // and a lowercase code is not a currency to an aggregator.
  form.value.salaryCurrency = raw || null
}

// Read from the shared list rather than restated here, so the wizard offers
// exactly what the create endpoint accepts — and so a FINN import that lands on
// `temporary` or `apprenticeship` has an option to land in.
const {
  typeOptions,
  salaryUnitOptions,
  salaryUnitLabels,
  experienceOptions: experienceLevelOptions,
} = useJobLabels()
</script>

<template>
  <div class="flex h-full w-full flex-col overflow-y-auto lg:min-h-0 lg:flex-row lg:overflow-hidden">
    <!--
      Step navigation lives in a sidebar: each step gets a title *and* a line
      about what it is for, which the old single-row stepper had no room for.
    -->
    <aside class="hidden shrink-0 flex-col border-r border-surface-200 bg-surface-50/60 px-5 py-6 dark:border-surface-800 dark:bg-surface-900/40 lg:flex lg:w-64 lg:min-h-0 lg:overflow-y-auto xl:w-72">
      <NuxtLink
        :to="$localePath('/dashboard/jobs')"
        class="inline-flex w-fit items-center gap-1.5 rounded-md text-xs font-medium text-surface-500 transition-colors hover:text-surface-900 dark:text-surface-400 dark:hover:text-surface-100"
      >
        <ArrowLeft class="size-3.5" />
        {{ tw('dashboard.jobs.new.back') }}
      </NuxtLink>

      <ol class="mt-5 space-y-1">
        <li v-for="step in steps" :key="step.id">
          <button
            type="button"
            class="group flex w-full items-start gap-3 rounded-lg px-2.5 py-2.5 text-left transition-colors disabled:cursor-default"
            :class="currentStep === step.id
              ? 'bg-white shadow-sm ring-1 ring-surface-200 dark:bg-surface-800 dark:ring-surface-700'
              : 'hover:bg-surface-100 dark:hover:bg-surface-800/60'"
            :aria-current="currentStep === step.id ? 'step' : undefined"
            :disabled="isPublished"
            @click="goToStep(step.id as typeof currentStep)"
          >
            <span
              class="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full border text-2xs font-semibold transition-colors"
              :class="currentStep === step.id
                ? 'border-brand-600 bg-brand-600 text-white'
                : currentStep > step.id
                  ? 'border-brand-200 bg-brand-50 text-brand-700 dark:border-brand-800 dark:bg-brand-950/60 dark:text-brand-300'
                  : 'border-surface-300 bg-white text-surface-400 dark:border-surface-700 dark:bg-surface-900 dark:text-surface-500'"
            >
              <!-- Step 3 is being written in the background while you fill in step 2. -->
              <Loader2
                v-if="step.id === 3 && currentStep !== 3 && autoCriteriaState === 'running'"
                class="size-3 animate-spin text-brand-500 dark:text-brand-400"
              />
              <Check v-else-if="currentStep > step.id" class="size-3" />
              <span v-else>{{ stepNumber(step.id) }}</span>
            </span>
            <span class="min-w-0">
              <span
                class="flex items-center gap-1.5 text-sm font-medium"
                :class="currentStep >= step.id ? 'text-surface-900 dark:text-surface-100' : 'text-surface-500 dark:text-surface-400'"
              >
                {{ step.title }}
                <span
                  v-if="step.optional"
                  class="rounded bg-surface-100 px-1.5 py-px text-3xs font-medium text-surface-500 dark:bg-surface-800 dark:text-surface-400"
                >{{ $t('dashboard.jobs.new.optional') }}</span>
              </span>
              <span class="mt-0.5 block text-xs leading-snug text-surface-500 dark:text-surface-400">{{ step.description }}</span>
            </span>
          </button>
        </li>
      </ol>

      <div v-if="!isPublished" class="mt-auto space-y-1 border-t border-surface-200 pt-5 dark:border-surface-800">
        <button
          type="button"
          class="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs font-medium text-surface-600 transition-colors hover:bg-surface-100 hover:text-surface-900 dark:text-surface-400 dark:hover:bg-surface-800 dark:hover:text-surface-100"
          @click="openDraftPreview"
        >
          <Eye class="size-3.5" />
          {{ $t('dashboard.jobs.new.viewPreview') }}
        </button>
        <button
          type="button"
          class="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs font-medium text-surface-600 transition-colors hover:bg-surface-100 hover:text-surface-900 disabled:opacity-50 dark:text-surface-400 dark:hover:bg-surface-800 dark:hover:text-surface-100"
          :disabled="isSubmitting"
          @click="handleSubmit('draft')"
        >
          <FileEdit class="size-3.5" />
          {{ $t('dashboard.jobs.new.saveAndExit') }}
        </button>
      </div>
    </aside>

    <!-- Compact step bar for narrow screens, where the sidebar is hidden. -->
    <div class="flex items-center gap-3 border-b border-surface-200 bg-white px-4 py-3 dark:border-surface-800 dark:bg-surface-900 sm:px-6 lg:hidden">
      <NuxtLink
        :to="$localePath('/dashboard/jobs')"
        class="inline-flex shrink-0 items-center rounded-md p-1 text-surface-500 transition-colors hover:bg-surface-100 hover:text-surface-900 dark:text-surface-400 dark:hover:bg-surface-800 dark:hover:text-surface-100"
        :aria-label="tw('dashboard.jobs.new.back')"
      >
        <ArrowLeft class="size-4" />
      </NuxtLink>
      <div class="min-w-0 flex-1">
        <p class="truncate text-sm font-medium text-surface-900 dark:text-surface-100">{{ currentStepMeta?.title }}</p>
        <div class="mt-1.5 flex items-center gap-1">
          <button
            v-for="step in steps"
            :key="step.id"
            type="button"
            class="h-1.5 flex-1 rounded-full transition-colors"
            :class="currentStep >= step.id ? 'bg-brand-600' : 'bg-surface-200 dark:bg-surface-700'"
            :aria-label="`Step ${stepNumber(step.id)}: ${step.title}`"
            :aria-current="currentStep === step.id ? 'step' : undefined"
            :disabled="isPublished"
            @click="goToStep(step.id as typeof currentStep)"
          />
        </div>
      </div>
      <div v-if="!isPublished" class="flex shrink-0 items-center gap-1">
        <button
          type="button"
          class="rounded-md p-1.5 text-surface-500 transition-colors hover:bg-surface-100 hover:text-surface-900 dark:text-surface-400 dark:hover:bg-surface-800 dark:hover:text-surface-100"
          :aria-label="$t('dashboard.jobs.new.viewPreview')"
          @click="openDraftPreview"
        >
          <Eye class="size-4" />
        </button>
        <button
          type="button"
          class="rounded-md px-2 py-1 text-xs font-medium text-surface-600 transition-colors hover:bg-surface-100 hover:text-surface-900 disabled:opacity-50 dark:text-surface-400 dark:hover:bg-surface-800 dark:hover:text-surface-100"
          :disabled="isSubmitting"
          @click="handleSubmit('draft')"
        >
          {{ $t('dashboard.jobs.new.saveAndExit') }}
        </button>
      </div>
    </div>

    <!-- Current step -->
    <div
      ref="wizardEditor"
      class="min-w-0 flex-1 px-4 py-5 sm:px-6 lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain lg:px-10 lg:py-8"
    >
      <div class="mx-auto w-full max-w-3xl space-y-5">

        <!--
          Test-mode framing. Stated once, up front, so nothing further down has
          to keep re-explaining why the fields are already filled in.
        -->
        <div
          v-if="isTestMode"
          class="flex items-start gap-3 rounded-xl border border-brand-200 bg-brand-50/70 p-4 dark:border-brand-900 dark:bg-brand-950/30"
        >
          <span class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-brand-100 text-brand-700 dark:bg-brand-900/60 dark:text-brand-300">
            <FlaskConical class="size-4" />
          </span>
          <div class="min-w-0 text-sm">
            <p class="font-semibold text-surface-900 dark:text-surface-100">{{ tw('dashboard.jobs.new.testJobTitle') }}</p>
            <p class="mt-1 leading-relaxed text-surface-600 dark:text-surface-300">
              {{ tw('dashboard.jobs.new.testJobBody') }}
            </p>
          </div>
        </div>

        <div class="card shadow-sm overflow-hidden">
          <form
            @submit.prevent="() => handleSubmit()"
            class="p-5 md:p-6"
            :class="isRevealing ? 'sample-reveal' : ''"
          >
            <!-- Step 1: Job details -->
            <section v-if="currentStep === 1" class="space-y-6">
              <div>
                <h2 class="text-lg font-semibold text-surface-900 dark:text-surface-100">{{ tw('dashboard.jobs.new.detailsTitle') }}</h2>
                <p class="text-sm text-surface-500 dark:text-surface-400 mt-1">
                  {{ tw('dashboard.jobs.new.detailsSubtitle') }}
                </p>
              </div>

              <!-- Import from FINN.
                   Norway only: FINN is a Norwegian job board, so the box would
                   never match an ad a recruiter elsewhere has posted, and an
                   unconfirmed country does not count as Norway.
                   Hidden in the walkthrough too: those fields arrive filled
                   with the sample role, so an import box there is an offer to
                   replace content the user did not ask for. -->
              <div
                v-if="!isTestMode && canImportFromFinn"
                class="rounded-xl border border-brand-200 dark:border-brand-900 bg-brand-50/50 dark:bg-brand-950/20 p-5"
              >
                <div class="flex items-start gap-3">
                  <Download class="mt-0.5 size-4 shrink-0 text-brand-600 dark:text-brand-400" />
                  <div class="min-w-0 flex-1">
                    <p class="text-sm font-semibold text-surface-800 dark:text-surface-200">
                      {{ $t('dashboard.jobs.new.finnTitle') }}
                    </p>
                    <p class="mt-0.5 text-xs text-surface-500 dark:text-surface-400">
                      {{ $t('dashboard.jobs.new.finnBody') }}
                    </p>

                    <div class="mt-3 flex flex-col gap-2 sm:flex-row">
                      <!-- Deliberately not type="url": a paste without a scheme
                           is normal and still parses, and browser constraint
                           validation on it would block the wizard's own form
                           submit from the step this field sits on. -->
                      <input
                        id="finn-url"
                        v-model="finnUrl"
                        type="text"
                        inputmode="url"
                        maxlength="2000"
                        autocomplete="off"
                        :placeholder="FINN_URL_EXAMPLE"
                        :disabled="finnImportState === 'running'"
                        :aria-label="$t('dashboard.jobs.new.ariaFinnLink')"
                        class="w-full rounded-lg border px-3 py-2 text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-900 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors disabled:opacity-60"
                        :class="finnImportError ? 'border-danger-300 ring-1 ring-danger-100' : 'border-surface-300 dark:border-surface-700'"
                        @keydown.enter.prevent="importFromFinn()"
                        @input="finnImportError = null"
                      />
                      <button
                        type="button"
                        :disabled="!finnUrl.trim() || finnImportState === 'running'"
                        class="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-brand-700 disabled:opacity-50"
                        @click="importFromFinn()"
                      >
                        <Loader2 v-if="finnImportState === 'running'" class="size-4 animate-spin" />
                        {{ finnImportState === 'running' ? $t('dashboard.jobs.new.finnReading') : $t('dashboard.jobs.new.finnImport') }}
                      </button>
                    </div>

                    <p v-if="finnImportError" class="mt-2 text-xs font-medium text-danger-600 dark:text-danger-400">
                      {{ finnImportError }}
                    </p>

                    <!-- Asked before the request, so declining costs nothing. -->
                    <div
                      v-else-if="showFinnOverwriteConfirm"
                      class="mt-3 rounded-lg border border-warning-200 dark:border-warning-900 bg-warning-50 dark:bg-warning-950/30 p-3"
                    >
                      <p class="text-xs text-warning-800 dark:text-warning-200">
                        {{ $t('dashboard.jobs.new.finnReplaceWarning') }}
                      </p>
                      <div class="mt-2 flex gap-2">
                        <button
                          type="button"
                          class="rounded-md bg-warning-600 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-warning-700"
                          @click="importFromFinn(true)"
                        >
                          {{ $t('dashboard.jobs.new.finnReplace') }}
                        </button>
                        <button
                          type="button"
                          class="rounded-md px-3 py-1.5 text-xs font-medium text-surface-600 dark:text-surface-300 transition-colors hover:bg-surface-100 dark:hover:bg-surface-800"
                          @click="showFinnOverwriteConfirm = false"
                        >
                          {{ $t('dashboard.jobs.new.finnKeep') }}
                        </button>
                      </div>
                    </div>

                    <p v-else-if="finnImportSummary" class="mt-2 flex flex-wrap items-center gap-1 text-xs text-success-700 dark:text-success-400">
                      <Check class="size-3.5 shrink-0" />
                      <span>
                        <template v-if="finnImportSummary.companyName">
                          {{ $t('dashboard.jobs.new.finnFilledFrom', { fields: finnImportSummary.filled.join(', '), company: finnImportSummary.companyName }) }}
                        </template>
                        <template v-else>
                          {{ $t('dashboard.jobs.new.finnFilled', { fields: finnImportSummary.filled.join(', ') }) }}
                        </template>
                      </span>
                    </p>
                  </div>
                </div>
              </div>

              <!-- Title -->
              <div>
                <label for="title" class="block text-sm font-medium text-surface-700 dark:text-surface-300 mb-1.5">
                  {{ tw('dashboard.jobs.new.jobTitle') }} <span class="text-danger-500">*</span>
                </label>
                <input
                  id="title"
                  v-model="form.title"
                  type="text"
                  maxlength="200"
                  :placeholder="tw('dashboard.jobs.new.phJobTitle')"
                  class="w-full rounded-lg border px-3 py-2.5 text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-900 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
                  :class="errors.title ? 'border-danger-300 ring-1 ring-danger-100' : 'border-surface-300 dark:border-surface-700'"
                  @blur="validateStep1"
                />
                <p v-if="errors.title" class="mt-1.5 text-xs text-danger-600 dark:text-danger-400 font-medium">{{ errors.title }}</p>
              </div>

              <!-- Description -->
              <div>
                <label id="description-label" class="block text-sm font-medium text-surface-700 dark:text-surface-300 mb-1.5">
                  {{ $t('dashboard.jobs.new.description') }} <span class="text-danger-500">*</span>
                </label>
                <MarkdownEditor
                  id="description"
                  labelledby="description-label"
                  v-model="form.description"
                  :min-rows="8"
                  :placeholder="tw('dashboard.jobs.new.descriptionPlaceholder')"
                  :status="errors.description ? 'invalid' : null"
                  @blur="validateStep1"
                />
                <div class="mt-1.5 flex items-start justify-between gap-3">
                  <p v-if="errors.description" class="text-xs text-danger-600 dark:text-danger-400 font-medium">{{ errors.description }}</p>
                  <p v-else class="text-xs text-surface-500">{{ $t('dashboard.jobs.new.descriptionHint') }}</p>
                  <span
                    class="shrink-0 text-xs tabular-nums"
                    :title="tw('dashboard.jobs.new.descriptionFloorHint', { min: MIN_DESCRIPTION_CHARS })"
                    :class="descriptionChars < MIN_DESCRIPTION_CHARS ? 'text-surface-400 dark:text-surface-500' : 'text-success-600 dark:text-success-400'"
                  >
                    {{ Math.min(descriptionChars, MIN_DESCRIPTION_CHARS) }} / {{ MIN_DESCRIPTION_CHARS }}
                  </span>
                </div>
                <!--
                  The counter is a publish requirement, not a gate on Next. Said
                  out loud, because a bare "47 / 200" reads as a wall and is the
                  point a half-written role gets abandoned.
                -->
                <p
                  v-if="descriptionChars < MIN_DESCRIPTION_CHARS"
                  class="mt-1.5 text-xs text-surface-500 dark:text-surface-400"
                >
                  {{ tw('dashboard.jobs.new.descriptionFloorHint', { min: MIN_DESCRIPTION_CHARS }) }}
                </p>
              </div>

              <!-- Location + postal code -->
              <div class="grid grid-cols-1 md:grid-cols-3 gap-5">
                <div class="md:col-span-2">
                  <label for="location" class="block text-sm font-medium text-surface-700 dark:text-surface-300 mb-1.5">
                    {{ $t('dashboard.jobs.new.location') }} <span class="text-danger-500">*</span>
                  </label>
                  <LocationCombobox
                    id="location"
                    v-model="locationSelection"
                    :invalid="!!errors.locationCountry"
                  />
                  <p v-if="errors.locationCountry" class="mt-1.5 text-xs text-danger-600 dark:text-danger-400 font-medium">
                    {{ errors.locationCountry }}
                  </p>
                  <p v-else class="mt-1.5 text-xs text-surface-500">{{ tw('dashboard.jobs.new.locationHint') }}</p>
                </div>
                <!-- Always on the row so the field is never missing, but inert
                     until a place is picked: the API drops a postal code with no
                     country, so accepting one first would silently lose it. -->
                <div v-if="!isGrants">
                  <label for="location-postal-code" class="block text-sm font-medium text-surface-700 dark:text-surface-300 mb-1.5">
                    {{ $t('dashboard.jobs.new.postalCode') }} <span class="font-normal text-surface-400">{{ $t('dashboard.jobs.new.optionalParen') }}</span>
                  </label>
                  <input
                    id="location-postal-code"
                    v-model="form.locationPostalCode"
                    type="text"
                    :maxlength="POSTAL_CODE_MAX_LENGTH"
                    :disabled="!form.locationCountry"
                    autocomplete="postal-code"
                    placeholder="e.g. 0150"
                    class="w-full rounded-lg border px-3 py-2.5 text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-900 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors disabled:opacity-60"
                    :class="errors.locationPostalCode ? 'border-danger-300 ring-1 ring-danger-100' : 'border-surface-300 dark:border-surface-700'"
                    @blur="validateStep1"
                  />
                  <p v-if="errors.locationPostalCode" class="mt-1.5 text-xs text-danger-600 dark:text-danger-400 font-medium">
                    {{ errors.locationPostalCode }}
                  </p>
                  <p v-else-if="!form.locationCountry" class="mt-1.5 text-xs text-surface-500">{{ $t('dashboard.jobs.new.pickLocationFirst') }}</p>
                  <p v-else class="mt-1.5 text-xs text-surface-500">{{ tw('dashboard.jobs.new.postalCodeHint') }}</p>
                </div>
              </div>

              <!-- Employment type + experience + remote (not for grant programmes) -->
              <div v-if="!isGrants" class="grid grid-cols-1 md:grid-cols-3 gap-5">
                <div>
                  <label for="type" class="block text-sm font-medium text-surface-700 dark:text-surface-300 mb-1.5">
                    {{ tw('dashboard.jobs.new.employmentType') }}
                  </label>
                  <select
                    id="type"
                    v-model="form.type"
                    class="w-full rounded-lg border px-3 py-2.5 text-sm text-surface-900 dark:text-surface-100 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors bg-white dark:bg-surface-900 border-surface-300 dark:border-surface-700"
                  >
                    <option v-for="opt in typeOptions" :key="opt.value" :value="opt.value">
                      {{ opt.label }}
                    </option>
                  </select>
                </div>
                <div>
                  <label for="experienceLevel" class="block text-sm font-medium text-surface-700 dark:text-surface-300 mb-1.5">{{ $t('dashboard.jobs.new.experienceLevel') }}</label>
                  <select
                    id="experienceLevel"
                    v-model="form.experienceLevel"
                    class="w-full rounded-lg border px-3 py-2.5 text-sm bg-white dark:bg-surface-900 text-surface-900 dark:text-surface-100 border-surface-300 dark:border-surface-700 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
                  >
                    <option :value="null">{{ $t('dashboard.jobs.new.notSpecified') }}</option>
                    <option v-for="opt in experienceLevelOptions" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
                  </select>
                </div>
                <div>
                  <label for="remoteStatus" class="block text-sm font-medium text-surface-700 dark:text-surface-300 mb-1.5">{{ $t('dashboard.jobs.new.workplace') }}</label>
                  <select
                    id="remoteStatus"
                    v-model="form.remoteStatus"
                    class="w-full rounded-lg border px-3 py-2.5 text-sm bg-white dark:bg-surface-900 text-surface-900 dark:text-surface-100 border-surface-300 dark:border-surface-700 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
                  >
                    <option :value="undefined">{{ $t('dashboard.jobs.new.notSpecified') }}</option>
                    <option value="remote">{{ $t('career.remote.remote') }}</option>
                    <option value="hybrid">{{ $t('career.remote.hybrid') }}</option>
                    <option value="onsite">{{ $t('career.remote.onsite') }}</option>
                  </select>
                </div>
              </div>

              <!-- Role details: deadline, start, headcount, percentage, department -->
              <div class="rounded-xl border border-surface-200 dark:border-surface-800 bg-surface-50/60 dark:bg-surface-900/50">
                <button
                  type="button"
                  class="flex w-full items-center gap-3 p-5 text-left"
                  :aria-expanded="showRoleDetails"
                  aria-controls="role-details-panel"
                  @click="showRoleDetails = !showRoleDetails"
                >
                  <ChevronRight
                    class="size-4 shrink-0 text-surface-400 transition-transform"
                    :class="showRoleDetails && 'rotate-90'"
                  />
                  <span class="min-w-0 flex-1">
                    <span class="flex items-center gap-2">
                      <span class="text-sm font-semibold text-surface-800 dark:text-surface-200">{{ tw('dashboard.jobs.new.roleDetailsTitle') }}</span>
                      <span class="inline-flex items-center rounded-md bg-surface-100 dark:bg-surface-800 px-2 py-0.5 text-3xs font-medium text-surface-500 dark:text-surface-400">{{ $t('dashboard.jobs.new.optional') }}</span>
                    </span>
                    <span v-if="!showRoleDetails" class="mt-0.5 block truncate text-xs text-surface-500 dark:text-surface-400">
                      {{ roleDetailsSummary ?? tw('dashboard.jobs.new.roleDetailsSummaryEmpty') }}
                    </span>
                  </span>
                </button>

                <div v-if="showRoleDetails" id="role-details-panel" class="px-5 pb-5 space-y-5">
                  <div class="grid grid-cols-1 md:grid-cols-2 gap-5">
                    <div>
                      <label for="valid-through" class="block text-xs font-medium text-surface-700 dark:text-surface-300 mb-1">{{ $t('dashboard.jobs.new.applicationDeadline') }}</label>
                      <input
                        id="valid-through"
                        v-model="form.validThrough"
                        type="date"
                        class="w-full rounded-lg border px-3 py-2.5 text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-900 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
                        :class="errors.validThrough ? 'border-danger-300 ring-1 ring-danger-100' : 'border-surface-300 dark:border-surface-700'"
                        @blur="validateStep1"
                      />
                      <p v-if="errors.validThrough" class="mt-1.5 text-xs text-danger-600 dark:text-danger-400 font-medium">{{ errors.validThrough }}</p>
                      <p v-else class="mt-1.5 text-xs text-surface-500">{{ tw('dashboard.jobs.new.deadlineHint') }}</p>
                    </div>
                    <div v-if="!isGrants">
                      <label for="start-date" class="block text-xs font-medium text-surface-700 dark:text-surface-300 mb-1">{{ $t('dashboard.jobs.new.startDate') }}</label>
                      <input
                        id="start-date"
                        v-model="form.startDate"
                        type="date"
                        class="w-full rounded-lg border px-3 py-2.5 text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-900 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
                        :class="errors.startDate ? 'border-danger-300 ring-1 ring-danger-100' : 'border-surface-300 dark:border-surface-700'"
                        @blur="validateStep1"
                      />
                      <p v-if="errors.startDate" class="mt-1.5 text-xs text-danger-600 dark:text-danger-400 font-medium">{{ errors.startDate }}</p>
                      <p v-else class="mt-1.5 text-xs text-surface-500">{{ $t('dashboard.jobs.new.startDateHint') }}</p>
                    </div>
                  </div>
                  <div class="grid grid-cols-1 md:grid-cols-3 gap-5">
                    <div>
                      <label for="openings" class="block text-xs font-medium text-surface-700 dark:text-surface-300 mb-1">{{ tw('dashboard.jobs.new.openings') }}</label>
                      <input
                        id="openings"
                        v-model.number="form.openings"
                        type="number"
                        inputmode="numeric"
                        :min="OPENINGS_MIN"
                        :max="OPENINGS_MAX"
                        step="1"
                        class="w-full rounded-lg border px-3 py-2.5 text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-900 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
                        :class="errors.openings ? 'border-danger-300 ring-1 ring-danger-100' : 'border-surface-300 dark:border-surface-700'"
                        @blur="validateStep1"
                      />
                      <p v-if="errors.openings" class="mt-1.5 text-xs text-danger-600 dark:text-danger-400 font-medium">{{ errors.openings }}</p>
                      <p v-else class="mt-1.5 text-xs text-surface-500">{{ tw('dashboard.jobs.new.openingsHint') }}</p>
                    </div>
                    <div v-if="!isGrants">
                      <label for="position-percentage" class="block text-xs font-medium text-surface-700 dark:text-surface-300 mb-1">{{ $t('dashboard.jobs.new.positionPercentage') }}</label>
                      <div class="relative">
                        <input
                          id="position-percentage"
                          v-model.number="form.positionPercentage"
                          type="number"
                          inputmode="numeric"
                          :min="POSITION_PERCENTAGE_MIN"
                          :max="POSITION_PERCENTAGE_MAX"
                          step="1"
                          placeholder="100"
                          class="w-full rounded-lg border px-3 py-2.5 text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-900 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
                          :class="errors.positionPercentage ? 'border-danger-300 ring-1 ring-danger-100' : 'border-surface-300 dark:border-surface-700'"
                          @blur="validateStep1"
                        />
                        <span class="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-surface-400">%</span>
                      </div>
                      <p v-if="errors.positionPercentage" class="mt-1.5 text-xs text-danger-600 dark:text-danger-400 font-medium">{{ errors.positionPercentage }}</p>
                      <p v-else class="mt-1.5 text-xs text-surface-500">{{ $t('dashboard.jobs.new.positionPercentageHint') }}</p>
                    </div>
                    <div>
                      <label for="department" class="block text-xs font-medium text-surface-700 dark:text-surface-300 mb-1">{{ $t('dashboard.jobs.new.department') }}</label>
                      <DepartmentCombobox
                        v-if="showDepartmentPicker"
                        id="department"
                        v-model="departmentSelection"
                        :options="departmentOptions"
                        :can-create="canAddDepartment"
                        :create="addDepartment"
                        :invalid="!!errors.departmentId"
                        input-class="py-2.5 bg-white dark:bg-surface-900"
                      />
                      <input
                        v-else
                        id="department"
                        v-model="form.department"
                        type="text"
                        :maxlength="DEPARTMENT_MAX_LENGTH"
                        :placeholder="$t('dashboard.jobs.new.phDepartment')"
                        class="w-full rounded-lg border px-3 py-2.5 text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-900 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
                        :class="errors.department ? 'border-danger-300 ring-1 ring-danger-100' : 'border-surface-300 dark:border-surface-700'"
                        @blur="validateStep1"
                      />
                      <p v-if="errors.department" class="mt-1.5 text-xs text-danger-600 dark:text-danger-400 font-medium">{{ errors.department }}</p>
                      <p v-else class="mt-1.5 text-xs text-surface-500">{{ $t(canAddDepartment ? 'dashboard.jobs.new.departmentCreateHint' : 'dashboard.jobs.new.departmentHint') }}</p>
                    </div>
                  </div>
                </div>
              </div>

              <!-- Compensation -->
              <div class="rounded-xl border border-surface-200 dark:border-surface-800 bg-surface-50/60 dark:bg-surface-900/50">
                <button
                  type="button"
                  class="flex w-full items-center gap-3 p-5 text-left"
                  :aria-expanded="showCompensation"
                  aria-controls="compensation-panel"
                  @click="showCompensation = !showCompensation"
                >
                  <ChevronRight
                    class="size-4 shrink-0 text-surface-400 transition-transform"
                    :class="showCompensation && 'rotate-90'"
                  />
                  <span class="min-w-0 flex-1">
                    <span class="flex items-center gap-2">
                      <span class="text-sm font-semibold text-surface-800 dark:text-surface-200">{{ tw('dashboard.jobs.new.compensation') }}</span>
                      <span class="inline-flex items-center rounded-md bg-surface-100 dark:bg-surface-800 px-2 py-0.5 text-3xs font-medium text-surface-500 dark:text-surface-400">{{ $t('dashboard.jobs.new.optional') }}</span>
                    </span>
                    <!-- Collapsed, the header is the only thing saying what is
                         inside — so it carries the value rather than the pitch. -->
                    <span v-if="!showCompensation" class="mt-0.5 block truncate text-xs text-surface-500 dark:text-surface-400">
                      {{ salarySummary ?? tw('dashboard.jobs.new.salarySummaryEmpty') }}
                    </span>
                  </span>
                </button>

                <div v-if="showCompensation" id="compensation-panel" class="px-5 pb-5">
                  <p class="text-xs text-surface-500 dark:text-surface-400">
                    {{ tw('dashboard.jobs.new.compensationHint') }}
                  </p>

                <label class="mt-4 flex cursor-pointer items-center gap-3">
                  <input
                    v-model="form.salaryNegotiable"
                    type="checkbox"
                    class="size-4 shrink-0 rounded border-surface-300 dark:border-surface-600 text-brand-600 focus:ring-brand-500"
                  />
                  <span class="text-sm text-surface-700 dark:text-surface-300">
                    {{ tw('dashboard.jobs.new.negotiable') }}
                  </span>
                </label>

                <div v-if="!form.salaryNegotiable" class="mt-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
                  <div>
                    <label for="salary-min" class="block text-xs font-medium text-surface-700 dark:text-surface-300 mb-1">{{ tw('dashboard.jobs.new.salaryMin') }}</label>
                    <input
                      id="salary-min"
                      :value="salaryMinDisplay"
                      type="text"
                      inputmode="numeric"
                      autocomplete="off"
                      placeholder="e.g. 500,000"
                      @input="onSalaryInput('salaryMin', $event)"
                      class="w-full rounded-lg border px-3 py-2 text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-900 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
                      :class="errors.salaryMin ? 'border-danger-300 ring-1 ring-danger-100' : 'border-surface-300 dark:border-surface-700'"
                      @blur="validateSalaryFields"
                    />
                    <p v-if="errors.salaryMin" class="mt-1 text-xs font-medium text-danger-600 dark:text-danger-400">{{ errors.salaryMin }}</p>
                  </div>
                  <div>
                    <label for="salary-max" class="block text-xs font-medium text-surface-700 dark:text-surface-300 mb-1">{{ tw('dashboard.jobs.new.salaryMax') }}</label>
                    <input
                      id="salary-max"
                      :value="salaryMaxDisplay"
                      type="text"
                      inputmode="numeric"
                      autocomplete="off"
                      placeholder="e.g. 650,000"
                      @input="onSalaryInput('salaryMax', $event)"
                      class="w-full rounded-lg border px-3 py-2 text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-900 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
                      :class="errors.salaryMax ? 'border-danger-300 ring-1 ring-danger-100' : 'border-surface-300 dark:border-surface-700'"
                      @blur="validateSalaryFields"
                    />
                    <p v-if="errors.salaryMax" class="mt-1 text-xs font-medium text-danger-600 dark:text-danger-400">{{ errors.salaryMax }}</p>
                  </div>
                  <div>
                    <label for="salary-currency" class="block text-xs font-medium text-surface-700 dark:text-surface-300 mb-1">{{ $t('dashboard.jobs.new.currency') }}</label>
                    <input
                      id="salary-currency"
                      :value="form.salaryCurrency"
                      list="salary-currency-options"
                      type="text"
                      maxlength="3"
                      autocomplete="off"
                      placeholder="NOK"
                      class="w-full rounded-lg border px-3 py-2 text-sm uppercase text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-900 placeholder:text-surface-400 placeholder:normal-case focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
                      :class="errors.salaryCurrency ? 'border-danger-300 ring-1 ring-danger-100' : 'border-surface-300 dark:border-surface-700'"
                      @input="onCurrencyInput"
                      @blur="validateSalaryFields"
                    />
                    <!-- A list, not a select: the common codes are one keystroke
                         away without shutting out the other 150. -->
                    <datalist id="salary-currency-options">
                      <option v-for="code in COMMON_CURRENCIES" :key="code" :value="code" />
                    </datalist>
                    <p v-if="errors.salaryCurrency" class="mt-1 text-xs font-medium text-danger-600 dark:text-danger-400">{{ errors.salaryCurrency }}</p>
                  </div>
                  <div v-if="!isGrants">
                    <label for="salary-unit" class="block text-xs font-medium text-surface-700 dark:text-surface-300 mb-1">{{ $t('dashboard.jobs.new.per') }}</label>
                    <select
                      id="salary-unit"
                      v-model="form.salaryUnit"
                      class="w-full rounded-lg border px-3 py-2 text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-900 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
                      :class="errors.salaryUnit ? 'border-danger-300 ring-1 ring-danger-100' : 'border-surface-300 dark:border-surface-700'"
                      @change="validateSalaryFields"
                    >
                      <option :value="null">{{ $t('dashboard.jobs.new.notSpecified') }}</option>
                      <option v-for="opt in salaryUnitOptions" :key="opt.value" :value="opt.value">
                        {{ opt.label }}
                      </option>
                    </select>
                    <p v-if="errors.salaryUnit" class="mt-1 text-xs font-medium text-danger-600 dark:text-danger-400">{{ errors.salaryUnit }}</p>
                  </div>
                </div>
                </div>
              </div>

            </section>

            <!-- Step 2: Application form -->
            <!-- Step 2: Application form (live builder) -->
            <section v-else-if="currentStep === 2" class="space-y-6">
              <div>
                <h2 class="text-lg font-semibold text-surface-900 dark:text-surface-100">{{ $t('dashboard.jobs.new.formTitle') }}</h2>
                <p class="text-sm text-surface-500 dark:text-surface-400 mt-1">
                  {{ $t('dashboard.jobs.new.formSubtitle') }}
                </p>
              </div>

              <ApplicationBuilder
                v-model="applicationForm"
                :job-title="form.title"
                :show-preview="false"
                show-page-design
                :ai-question-generation-state="isTestMode ? undefined : aiQuestionGenerationState"
                :ai-question-generation-error="aiQuestionGenerationError"
                :can-undo-ai-question-generation="questionsBeforeAiGeneration !== null"
                :ai-question-import-state="aiQuestionImportState"
                :ai-question-import-error="aiQuestionImportError"
                @generate-ai-questions="generateAiQuestions($event, true)"
                @undo-ai-question-generation="undoAiQuestionGeneration"
                @import-ai-questions="importAiQuestions"
              />

              <!--
                One line, no card: the scoring step is being written from the job
                description while this step is open, so it does not arrive
                unexplained.
              -->
              <p
                v-if="autoCriteriaState === 'running' || autoCriteriaState === 'done'"
                class="mt-8 flex items-center gap-2 text-xs text-surface-500 dark:text-surface-400"
              >
                <template v-if="autoCriteriaState === 'running'">
                  <Loader2 class="size-3.5 shrink-0 animate-spin text-brand-500 dark:text-brand-400" />
                  {{ tw('dashboard.jobs.new.aiReadingDescription') }}
                </template>
                <template v-else>
                  <Sparkles class="size-3.5 shrink-0 text-brand-500 dark:text-brand-400" />
                  {{ tw('dashboard.jobs.new.criteriaWrittenNote') }}
                </template>
              </p>
            </section>

            <!-- Step 3: AI scoring criteria -->
            <section v-else-if="currentStep === 3" class="space-y-8">

              <div>
                <div class="flex items-center gap-2">
                  <h2 class="text-lg font-semibold text-surface-900 dark:text-surface-100">{{ tw('dashboard.jobs.new.scoringTitle') }}</h2>
                  <span class="inline-flex items-center rounded-md bg-surface-100 dark:bg-surface-800 px-2 py-0.5 text-3xs font-medium text-surface-500 dark:text-surface-400">{{ $t('dashboard.jobs.new.optional') }}</span>
                </div>
                <p class="text-sm text-surface-500 dark:text-surface-400 mt-1">
                  {{ tw('dashboard.jobs.new.scoringSubtitle') }}
                </p>
              </div>

                <!-- Criteria being written from the description -->
                <div
                  v-if="autoCriteriaState === 'running' && scoringCriteria.length === 0 && !showAdvanced"
                  class="rounded-2xl border border-brand-200/80 dark:border-brand-800/60 bg-gradient-to-br from-brand-50 via-white to-white dark:from-brand-950/40 dark:via-surface-900 dark:to-surface-900 p-6 shadow-sm"
                >
                  <div class="flex items-start gap-4">
                    <div class="inline-flex items-center justify-center size-11 rounded-xl bg-gradient-to-br from-brand-500 to-brand-600 text-white shadow-sm shadow-brand-600/20 shrink-0">
                      <Loader2 class="size-5 animate-spin" />
                    </div>
                    <div class="flex-1 min-w-0">
                      <h3 class="text-base font-semibold text-surface-900 dark:text-surface-100">{{ $t('dashboard.jobs.new.writingCriteria') }}</h3>
                      <p class="text-sm text-surface-500 dark:text-surface-400 mt-1 leading-relaxed">
                        {{ tw('dashboard.jobs.new.writingCriteriaBody') }}
                      </p>
                      <div class="flex flex-wrap gap-2 mt-4">
                        <span v-for="n in 4" :key="n" class="h-6 w-28 animate-pulse rounded-lg bg-surface-100 dark:bg-surface-800" />
                      </div>
                    </div>
                  </div>
                </div>

                <!-- Recommended default: one-click, zero decisions -->
                <div v-else-if="scoringCriteria.length === 0 && !showAdvanced">
                  <div class="relative overflow-hidden rounded-2xl border border-brand-200/80 dark:border-brand-800/60 bg-gradient-to-br from-brand-50 via-white to-white dark:from-brand-950/40 dark:via-surface-900 dark:to-surface-900 p-6 shadow-sm">
                    <!-- Decorative glow -->
                    <div class="pointer-events-none absolute -right-16 -top-16 size-48 rounded-full bg-brand-200/30 dark:bg-brand-700/10 blur-3xl" />

                    <div class="relative flex items-start gap-4">
                      <div class="inline-flex items-center justify-center size-11 rounded-xl bg-gradient-to-br from-brand-500 to-brand-600 text-white shadow-sm shadow-brand-600/20 shrink-0">
                        <Sparkles class="size-5" />
                      </div>
                      <div class="flex-1 min-w-0">
                        <div class="flex items-center gap-2 flex-wrap">
                          <h3 class="text-base font-semibold text-surface-900 dark:text-surface-100">{{ $t('dashboard.jobs.new.recommendedScoring') }}</h3>
                          <span class="inline-flex items-center rounded-full px-2 py-0.5 text-3xs font-semibold ring-1 ring-inset bg-brand-100 text-brand-700 ring-brand-200 dark:bg-brand-950/60 dark:text-brand-300 dark:ring-brand-800">
                            {{ $t('dashboard.jobs.new.criteriaCount', { count: recommendedCriteria.length }) }}
                          </span>
                        </div>
                        <p class="text-sm text-surface-500 dark:text-surface-400 mt-1 leading-relaxed">
                          {{ tw('dashboard.jobs.new.recommendedBody') }}
                        </p>

                        <!-- Criteria preview chips -->
                        <ul class="flex flex-wrap gap-2 mt-4">
                          <li
                            v-for="c in recommendedCriteria"
                            :key="c.key"
                            class="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium ring-1 ring-inset"
                            :class="categoryColorClasses[c.category] ?? categoryColorClasses.custom"
                          >
                            {{ c.name }}
                          </li>
                        </ul>

                        <div class="flex flex-wrap items-center gap-2.5 mt-5">
                          <button
                            type="button"
                            class="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm shadow-brand-600/20 hover:bg-brand-700 active:scale-[0.99] transition-all"
                            @click="useRecommendedScoring"
                          >
                            <Check class="size-4" />
                            {{ $t('dashboard.jobs.new.useRecommended') }}
                          </button>
                          <button
                            type="button"
                            class="inline-flex items-center gap-1.5 rounded-lg border border-surface-200 dark:border-surface-700 px-4 py-2.5 text-sm font-medium text-surface-700 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-800 transition-colors"
                            @click="showAdvanced = true"
                          >
                            <SlidersHorizontal class="size-4" />
                            {{ $t('dashboard.jobs.new.customizeInstead') }}
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>

                </div>

                <!-- Back to recommended (from advanced) -->
                <button
                  v-if="scoringCriteria.length === 0 && showAdvanced"
                  type="button"
                  class="inline-flex items-center gap-1.5 text-xs font-medium text-surface-500 hover:text-surface-800 dark:text-surface-400 dark:hover:text-surface-200 transition-colors"
                  @click="showAdvanced = false"
                >
                  <ArrowLeft class="size-3.5" />
                  {{ $t('dashboard.jobs.new.backToRecommended') }}
                </button>

                <!-- AI not configured warning -->
                <div v-if="!isAiConfigured && showAdvanced && aiFeature('criteriaGeneration')" class="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-5">
                  <div class="flex items-start gap-3">
                    <Sparkles class="size-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    <div>
                      <p class="text-sm font-semibold text-amber-800 dark:text-amber-200">{{ $t('dashboard.jobs.new.aiNotConfigured') }}</p>
                      <p class="text-xs text-amber-700 dark:text-amber-300 mt-1 leading-relaxed">
                        {{ $t('dashboard.jobs.new.aiNotConfiguredBody') }}
                      </p>
                      <NuxtLink
                        :to="$localePath('/dashboard/settings/ai')"
                        class="inline-flex items-center gap-1.5 mt-3 text-xs font-medium text-amber-700 dark:text-amber-300 hover:text-amber-900 dark:hover:text-amber-100 underline underline-offset-2"
                      >
                        <ExternalLink class="size-3" />
                        {{ $t('dashboard.jobs.new.goToAiSettings') }}
                      </NuxtLink>
                    </div>
                  </div>
                </div>

                <!-- Mode selection cards -->
                <div v-if="scoringCriteria.length === 0 && showAdvanced" class="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <!-- Pre-made templates -->
                  <button
                    type="button"
                    class="relative flex flex-col items-start gap-3 p-5 rounded-xl border-2 text-left transition-all hover:shadow-md"
                    :class="scoringMode === 'premade'
                      ? 'border-brand-500 dark:border-brand-400 bg-brand-50/70 dark:bg-brand-950/30 ring-2 ring-brand-200 dark:ring-brand-900'
                      : 'border-surface-200 dark:border-surface-800 hover:border-surface-300 dark:hover:border-surface-700'"
                    @click="scoringMode = 'premade'"
                  >
                    <div class="inline-flex items-center justify-center size-10 rounded-lg bg-brand-100 dark:bg-brand-900/50">
                      <Brain class="size-5 text-brand-600 dark:text-brand-400" />
                    </div>
                    <div>
                      <span class="block text-sm font-semibold text-surface-900 dark:text-surface-100">{{ $t('dashboard.jobs.new.premadeTemplates') }}</span>
                      <span class="text-xs text-surface-500 dark:text-surface-400 mt-1 block leading-relaxed">
                        {{ tw('dashboard.jobs.new.premadeTemplatesBody') }}
                      </span>
                    </div>
                  </button>

                  <!-- AI from job description -->
                  <button
                    v-if="aiFeature('criteriaGeneration')"
                    type="button"
                    :disabled="!isAiConfigured"
                    class="relative flex flex-col items-start gap-3 p-5 rounded-xl border-2 text-left transition-all hover:shadow-md disabled:opacity-50"
                    :class="scoringMode === 'ai'
                      ? 'border-brand-500 dark:border-brand-400 bg-brand-50/70 dark:bg-brand-950/30 ring-2 ring-brand-200 dark:ring-brand-900'
                      : 'border-surface-200 dark:border-surface-800 hover:border-surface-300 dark:hover:border-surface-700'"
                    @click="generateAiCriteria()"
                  >
                    <div class="inline-flex items-center justify-center size-10 rounded-lg bg-purple-100 dark:bg-purple-900/50">
                      <Sparkles class="size-5 text-purple-600 dark:text-purple-400" />
                    </div>
                    <div>
                      <span class="block text-sm font-semibold text-surface-900 dark:text-surface-100">{{ tw('dashboard.jobs.new.generateFromDescription') }}</span>
                      <span class="text-xs text-surface-500 dark:text-surface-400 mt-1 block leading-relaxed">
                        {{ tw('dashboard.jobs.new.generateFromDescriptionBody') }}
                      </span>
                      <span v-if="!isAiConfigured" class="text-3xs text-amber-600 dark:text-amber-400 mt-1 block">
                        {{ $t('dashboard.jobs.new.requiresAiSetup') }}
                      </span>
                    </div>
                    <span v-if="isGeneratingCriteria" class="absolute top-3 right-3">
                      <Loader2 class="size-4 text-purple-600 animate-spin" />
                    </span>
                  </button>

                  <!-- Custom criteria -->
                  <button
                    type="button"
                    class="relative flex flex-col items-start gap-3 p-5 rounded-xl border-2 text-left transition-all hover:shadow-md"
                    :class="scoringMode === 'custom'
                      ? 'border-brand-500 dark:border-brand-400 bg-brand-50/70 dark:bg-brand-950/30 ring-2 ring-brand-200 dark:ring-brand-900'
                      : 'border-surface-200 dark:border-surface-800 hover:border-surface-300 dark:hover:border-surface-700'"
                    @click="scoringMode = 'custom'; showCustomForm = true"
                  >
                    <div class="inline-flex items-center justify-center size-10 rounded-lg bg-emerald-100 dark:bg-emerald-900/50">
                      <SlidersHorizontal class="size-5 text-emerald-600 dark:text-emerald-400" />
                    </div>
                    <div>
                      <span class="block text-sm font-semibold text-surface-900 dark:text-surface-100">{{ $t('dashboard.jobs.new.writeYourOwn') }}</span>
                      <span class="text-xs text-surface-500 dark:text-surface-400 mt-1 block leading-relaxed">
                        {{ $t('dashboard.jobs.new.writeYourOwnBody') }}
                      </span>
                    </div>
                  </button>
                </div>

                <!-- Pre-made template selector -->
                <div v-if="scoringMode === 'premade' && scoringCriteria.length === 0 && showAdvanced" class="space-y-4 mt-4">
                  <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <button
                      v-for="tmpl in [
                        { key: 'standard', label: 'Standard', desc: '3 balanced criteria for any role' },
                        { key: 'technical', label: 'Technical', desc: '5 criteria focused on engineering' },
                        { key: 'non_technical', label: 'Non-Technical', desc: '5 criteria for business roles' },
                      ] as const"
                      :key="tmpl.key"
                      type="button"
                      class="p-4 rounded-lg border text-left transition-all"
                      :class="selectedTemplate === tmpl.key
                        ? 'border-brand-400 dark:border-brand-600 bg-brand-50 dark:bg-brand-950/30'
                        : 'border-surface-200 dark:border-surface-800 hover:bg-surface-50 dark:hover:bg-surface-800/50'"
                      @click="selectedTemplate = tmpl.key; loadPremadeCriteria(tmpl.key)"
                    >
                      <span class="block text-sm font-medium text-surface-900 dark:text-surface-100">{{ tmpl.label }}</span>
                      <span class="text-xs text-surface-500">{{ tmpl.desc }}</span>
                    </button>
                  </div>
                </div>

                <!-- Criteria list with weight sliders -->
                <div v-if="scoringCriteria.length > 0" class="space-y-4">
                  <div class="flex items-center justify-between">
                    <button
                      type="button"
                      class="inline-flex items-center gap-1 text-xs font-medium text-surface-500 hover:text-surface-800 dark:text-surface-400 dark:hover:text-surface-200 transition-colors"
                      @click="scoringCriteria = []; scoringMode = 'none'; showAdvanced = false"
                    >
                      <ArrowLeft class="size-3.5" />
                      {{ $t('dashboard.jobs.new.backToOptions') }}
                    </button>
                    <div class="flex items-center gap-2">
                      <!-- Where the list came from, in the row that was already there. -->
                      <span
                        v-if="autoCriteriaState === 'done'"
                        class="inline-flex items-center gap-1 rounded-full bg-brand-50 px-2 py-0.5 text-3xs font-semibold text-brand-700 ring-1 ring-inset ring-brand-200 dark:bg-brand-950/60 dark:text-brand-300 dark:ring-brand-800"
                        :title="tw('dashboard.jobs.new.aiCriteriaTitle')"
                      >
                        <Sparkles class="size-3" />
                        {{ $t('dashboard.jobs.new.writtenByAi') }}
                      </span>
                      <h3 class="text-sm font-semibold text-surface-800 dark:text-surface-200">
                        {{ $t('dashboard.jobs.new.criteriaConfigured', scoringCriteria.length) }}
                      </h3>
                    </div>
                  </div>

                  <div class="space-y-3" :class="criteriaRevealing && 'criteria-reveal'">
                    <div
                      v-for="(criterion, criterionIndex) in scoringCriteria"
                      :key="criterion.key"
                      class="rounded-xl border border-surface-200 dark:border-surface-800 bg-white dark:bg-surface-950 p-4 transition-all hover:shadow-sm"
                      :style="criteriaRevealing ? { animationDelay: `${Math.min(criterionIndex, 8) * 70}ms` } : undefined"
                    >
                      <div class="flex items-start justify-between gap-3 mb-3">
                        <div class="flex-1 min-w-0">
                          <div class="flex items-center gap-2 mb-1">
                            <span class="text-sm font-semibold text-surface-900 dark:text-surface-100">{{ criterion.name }}</span>
                            <span
                              class="inline-flex items-center rounded-full px-2 py-0.5 text-3xs font-medium ring-1 ring-inset"
                              :class="categoryColorClasses[criterion.category] ?? categoryColorClasses.custom"
                            >
                              {{ categoryLabels[criterion.category] ?? criterion.category }}
                            </span>
                          </div>
                          <p v-if="criterion.description" class="text-xs text-surface-500 dark:text-surface-400 leading-relaxed">
                            {{ criterion.description }}
                          </p>
                        </div>
                        <button
                          type="button"
                          class="rounded p-1 text-surface-400 hover:text-danger-600 dark:hover:text-danger-400 hover:bg-danger-50 dark:hover:bg-danger-950 transition-colors shrink-0"
                          :title="$t('dashboard.actions.remove')"
                          @click="removeCriterion(criterion.key)"
                        >
                          <Trash2 class="size-4" />
                        </button>
                      </div>

                      <!-- Weight slider -->
                      <div class="flex items-center gap-4">
                        <label class="text-xs font-medium text-surface-500 dark:text-surface-400 shrink-0 w-12">{{ $t('dashboard.jobs.new.weight') }}</label>
                        <input
                          type="range"
                          :min="0"
                          :max="100"
                          v-model.number="criterion.weight"
                          class="flex-1 h-2 rounded-lg appearance-none accent-brand-600 bg-surface-200 dark:bg-surface-700"
                        />
                        <span class="text-xs font-mono font-semibold text-surface-700 dark:text-surface-300 w-8 text-right">
                          {{ criterion.weight }}
                        </span>
                      </div>

                      <div class="flex items-center gap-4 mt-2 text-xs text-surface-400">
                        <span>{{ $t('dashboard.jobs.new.maxScore', { score: criterion.maxScore }) }}</span>
                        <span>{{ $t('dashboard.jobs.new.keyLabel') }} <code class="rounded bg-surface-100 dark:bg-surface-800 px-1 py-0.5 font-mono text-3xs">{{ criterion.key }}</code></span>
                      </div>
                    </div>
                  </div>

                  <!-- Add another criterion -->
                  <button
                    v-if="!showCustomForm"
                    type="button"
                    class="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-surface-300 dark:border-surface-700 px-3 py-2 text-sm font-medium text-surface-600 dark:text-surface-400 hover:border-brand-400 dark:hover:border-brand-600 hover:text-brand-600 dark:hover:text-brand-400 hover:bg-brand-50 dark:hover:bg-brand-950 transition-colors"
                    @click="showCustomForm = true"
                  >
                    <Plus class="size-4" />
                    {{ $t('dashboard.jobs.new.addCriterion') }}
                  </button>
                </div>

                <!-- Custom criterion form -->
                <div v-if="showCustomForm" class="rounded-xl border border-surface-200 dark:border-surface-800 bg-surface-50 dark:bg-surface-900/50 p-5 space-y-4">
                  <h3 class="text-sm font-semibold text-surface-800 dark:text-surface-200">{{ $t('dashboard.jobs.new.addCustomCriterion') }}</h3>
                  <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label class="block text-xs font-medium text-surface-700 dark:text-surface-300 mb-1">{{ $t('dashboard.jobs.new.criterionName') }}</label>
                      <input
                        v-model="customCriterionForm.name"
                        @input="customCriterionForm.key = autoGenerateKey(customCriterionForm.name)"
                        type="text"
                        maxlength="200"
                        placeholder="e.g. React Expertise"
                        class="w-full rounded-lg border border-surface-300 dark:border-surface-700 px-3 py-2 text-sm bg-white dark:bg-surface-900 text-surface-900 dark:text-surface-100 focus:outline-none focus:ring-2 focus:ring-brand-500"
                      />
                    </div>
                    <div>
                      <label class="block text-xs font-medium text-surface-700 dark:text-surface-300 mb-1">{{ $t('dashboard.jobs.new.criterionCategory') }}</label>
                      <select
                        v-model="customCriterionForm.category"
                        class="w-full rounded-lg border border-surface-300 dark:border-surface-700 px-3 py-2 text-sm bg-white dark:bg-surface-900 text-surface-900 dark:text-surface-100 focus:outline-none focus:ring-2 focus:ring-brand-500"
                      >
                        <option v-for="(label, key) in categoryLabels" :key="key" :value="key">{{ label }}</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label class="block text-xs font-medium text-surface-700 dark:text-surface-300 mb-1">{{ $t('dashboard.jobs.new.description') }}</label>
                    <textarea
                      v-model="customCriterionForm.description"
                      rows="2"
                      maxlength="1000"
                      :placeholder="$t('dashboard.jobs.new.phCriterionDescription')"
                      class="w-full rounded-lg border border-surface-300 dark:border-surface-700 px-3 py-2 text-sm bg-white dark:bg-surface-900 text-surface-900 dark:text-surface-100 focus:outline-none focus:ring-2 focus:ring-brand-500"
                    />
                  </div>
                  <div class="grid grid-cols-2 gap-4">
                    <div>
                      <label class="block text-xs font-medium text-surface-700 dark:text-surface-300 mb-1">{{ $t('dashboard.jobs.new.criterionMaxScore') }}</label>
                      <input
                        v-model.number="customCriterionForm.maxScore"
                        type="number"
                        min="1"
                        max="100"
                        class="w-full rounded-lg border border-surface-300 dark:border-surface-700 px-3 py-2 text-sm bg-white dark:bg-surface-900 text-surface-900 dark:text-surface-100 focus:outline-none focus:ring-2 focus:ring-brand-500"
                      />
                    </div>
                    <div>
                      <label class="block text-xs font-medium text-surface-700 dark:text-surface-300 mb-1">{{ $t('dashboard.jobs.new.criterionWeight') }}</label>
                      <input
                        v-model.number="customCriterionForm.weight"
                        type="number"
                        min="0"
                        max="100"
                        class="w-full rounded-lg border border-surface-300 dark:border-surface-700 px-3 py-2 text-sm bg-white dark:bg-surface-900 text-surface-900 dark:text-surface-100 focus:outline-none focus:ring-2 focus:ring-brand-500"
                      />
                    </div>
                  </div>
                  <div class="flex items-center gap-3 pt-2">
                    <button
                      type="button"
                      :disabled="!customCriterionForm.name"
                      class="px-4 py-2 text-sm font-medium text-white bg-brand-600 rounded-lg hover:bg-brand-700 disabled:opacity-50 transition-colors"
                      @click="addCustomCriterion"
                    >
                      {{ $t('dashboard.jobs.new.addCriterion') }}
                    </button>
                    <button
                      type="button"
                      class="px-4 py-2 text-sm font-medium text-surface-600 dark:text-surface-400 hover:bg-surface-100 dark:hover:bg-surface-800 rounded-lg transition-colors"
                      @click="showCustomForm = false"
                    >
                      {{ $t('dashboard.jobs.new.cancel') }}
                    </button>
                  </div>
                </div>

                <!-- Auto-score toggle -->
                <div v-if="scoringCriteria.length > 0 && aiFeature('applicationScoring')" class="rounded-xl border border-surface-200 dark:border-surface-800 bg-surface-50 dark:bg-surface-900/50 p-5">
                  <label class="flex items-start gap-3 cursor-pointer">
                    <input
                      v-model="autoScoreOnApply"
                      type="checkbox"
                      :disabled="!isAiConfigured"
                      class="mt-0.5 size-4 rounded border-surface-300 dark:border-surface-600 text-brand-600 focus:ring-brand-500 disabled:opacity-50"
                    />
                    <div>
                      <span class="block text-sm font-semibold text-surface-900 dark:text-surface-100">
                        {{ $t('dashboard.jobs.new.autoScore') }}
                      </span>
                      <span class="text-xs text-surface-500 dark:text-surface-400 mt-0.5 block leading-relaxed">
                        {{ tw('dashboard.jobs.new.autoScoreBody') }}
                      </span>
                      <span v-if="!isAiConfigured" class="text-xs text-amber-600 dark:text-amber-400 mt-1 block">
                        <NuxtLink :to="$localePath('/dashboard/settings/ai')" class="underline underline-offset-2 hover:text-amber-800 dark:hover:text-amber-200">{{ $t('dashboard.jobs.new.configureAiProvider') }}</NuxtLink> {{ $t('dashboard.jobs.new.toEnableAutoScoring') }}
                      </span>
                    </div>
                  </label>
                </div>

            </section>

            <!-- Step 4: Publish & Distribute -->
            <section v-else-if="currentStep === 4" class="space-y-8">
              <!-- Success state after publishing -->
              <div v-if="isPublished" class="space-y-8">
                <!-- Compact success header -->
                <div class="flex items-center gap-4 rounded-xl border border-success-200 dark:border-success-800 bg-success-50 dark:bg-success-950/30 p-5">
                  <div class="inline-flex items-center justify-center size-12 rounded-full bg-success-100 dark:bg-success-900/50 shrink-0">
                    <PartyPopper class="size-6 text-success-600 dark:text-success-400" />
                  </div>
                  <div class="flex-1 min-w-0">
                    <h2 class="text-lg font-bold text-surface-900 dark:text-surface-100">{{ tw('dashboard.jobs.new.liveTitle') }}</h2>
                    <p class="text-sm text-surface-500 dark:text-surface-400">
                      <i18n-t keypath="dashboard.jobs.new.nowAccepting" tag="span" scope="global">
                        <template #title><strong>{{ form.title }}</strong></template>
                      </i18n-t>
                    </p>
                    <!-- The publish button promised a copy — say whether it happened. -->
                    <p
                      v-if="finalCopyState === 'copied'"
                      class="mt-1.5 inline-flex items-center gap-1.5 text-sm font-medium text-success-700 dark:text-success-400"
                    >
                      <Check class="size-3.5 shrink-0" />
                      {{ $t('dashboard.jobs.new.linkCopied') }}
                    </p>
                    <p
                      v-else-if="finalCopyState === 'failed'"
                      class="mt-1.5 inline-flex items-center gap-1.5 text-sm font-medium text-warning-700 dark:text-warning-400"
                    >
                      <AlertTriangle class="size-3.5 shrink-0" />
                      {{ $t('dashboard.jobs.new.linkCopyFailed') }}
                    </p>
                  </div>
                  <NuxtLink
                    :to="finalApplicationLink"
                    target="_blank"
                    class="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-brand-700 dark:text-brand-300 bg-brand-100 dark:bg-brand-900/50 rounded-lg hover:bg-brand-200 dark:hover:bg-brand-800 transition-colors shrink-0"
                  >
                    <ExternalLink class="size-3.5" />
                    {{ $t('dashboard.jobs.new.preview') }}
                  </NuxtLink>
                </div>

                <!-- Career page upgrade nudge (free orgs) -->
                <div
                  v-if="!canUseCareerPage"
                  class="flex items-start gap-3 rounded-xl border border-brand-200 dark:border-brand-900/60 bg-brand-50/60 dark:bg-brand-950/20 px-5 py-4"
                >
                  <div class="flex size-8 shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-brand-500 to-violet-600 text-white">
                    <Globe2 class="size-4" />
                  </div>
                  <div class="min-w-0 flex-1">
                    <p class="text-sm font-semibold text-surface-900 dark:text-surface-100">
                      {{ tw('dashboard.jobs.new.brandedCareerPage') }}
                    </p>
                    <p class="mt-0.5 text-xs text-surface-500 dark:text-surface-400">
                      {{ tw('dashboard.jobs.new.brandedCareerPageBody') }}
                    </p>
                  </div>
                  <NuxtLink
                    :to="$localePath('/dashboard/settings/career-page')"
                    class="inline-flex shrink-0 items-center gap-1 self-center rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-brand-700 no-underline"
                  >
                    {{ $t('dashboard.jobs.new.learnMore') }}
                  </NuxtLink>
                </div>

                <!-- Distribution hub. Shared with the Promote tab so the whole
                     surface survives leaving this page. -->
                <JobPromotePanel v-if="createdJobId" :job-id="createdJobId" compact />

                <!-- Action buttons -->
                <div class="flex items-center justify-between pt-6 border-t border-surface-100 dark:border-surface-800">
                  <NuxtLink
                    :to="$localePath(`/dashboard/jobs/${createdJobId}`)"
                    class="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-surface-700 dark:text-surface-300 bg-white dark:bg-surface-900 border border-surface-300 dark:border-surface-700 rounded-lg hover:bg-surface-50 dark:hover:bg-surface-800 transition-colors"
                  >
                    <Eye class="size-4" />
                    {{ tw('dashboard.jobs.new.viewJob') }}
                  </NuxtLink>
                  <NuxtLink
                    :to="$localePath('/dashboard')"
                    class="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-brand-600 rounded-lg hover:bg-brand-700 transition-colors shadow-sm"
                  >
                    {{ $t('dashboard.jobs.new.goToDashboard') }}
                  </NuxtLink>
                </div>
              </div>

              <!--
                Test mode has no publish-or-draft decision to make: the role is
                not going anywhere public either way, so offering the choice
                would only be a question with no consequence. The one button
                leads where the walkthrough was always heading.
              -->
              <div v-else-if="isTestMode">
                <h2 class="text-lg font-semibold text-surface-900 dark:text-surface-100 mb-2 pb-2 border-b border-surface-100 dark:border-surface-800">{{ $t('dashboard.jobs.new.readyToSee') }}</h2>
                <p class="text-sm text-surface-500 dark:text-surface-400 mb-6">
                  {{ tw('dashboard.jobs.new.testJobExplainer') }}
                </p>

                <button
                  type="submit"
                  :disabled="isSubmitting || isPopulatingSample"
                  class="flex w-full items-center justify-center gap-2 rounded-lg bg-brand-600 px-4 py-3.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-brand-700 disabled:opacity-60"
                >
                  <Loader2 v-if="isSubmitting || isPopulatingSample" class="size-4 animate-spin" />
                  <Sparkles v-else class="size-4" />
                  {{ isPopulatingSample ? $t('dashboard.jobs.new.bringingApplicants') : isSubmitting ? tw('dashboard.jobs.new.creatingTestJob') : tw('dashboard.jobs.new.createTestJobCta') }}
                </button>

                <p class="mt-3 text-center text-xs text-surface-400 dark:text-surface-500">
                  {{ tw('dashboard.jobs.new.testJobDeleteNote') }}
                </p>
              </div>

              <!-- Pre-publish state: choose publish or draft -->
              <div v-else>
                <h2 class="text-lg font-semibold text-surface-900 dark:text-surface-100 mb-2 pb-2 border-b border-surface-100 dark:border-surface-800">{{ $t('dashboard.jobs.new.readyToGo') }}</h2>
                <p class="text-sm text-surface-500 dark:text-surface-400 mb-6">
                  {{ $t('dashboard.jobs.new.readyToGoBody') }}
                </p>

                <div class="grid grid-cols-1 md:grid-cols-2 gap-4 mb-8">
                  <!-- Publish now option -->
                  <button
                    type="button"
                    class="relative flex flex-col items-start gap-3 p-5 rounded-xl border-2 text-left transition-all"
                    :class="publishChoice === 'publish'
                      ? 'border-brand-500 dark:border-brand-400 bg-brand-50/70 dark:bg-brand-950/30 ring-2 ring-brand-200 dark:ring-brand-900'
                      : 'border-surface-200 dark:border-surface-800 hover:border-surface-300 dark:hover:border-surface-700 hover:bg-surface-50 dark:hover:bg-surface-800/50'"
                    @click="publishChoice = 'publish'"
                  >
                    <span
                      v-if="publishChoice === 'publish'"
                      class="absolute top-3 right-3 inline-flex items-center justify-center size-5 rounded-full bg-brand-600 text-white"
                    >
                      <Check class="size-3" />
                    </span>
                    <div class="inline-flex items-center justify-center size-10 rounded-lg bg-brand-100 dark:bg-brand-900/50">
                      <Rocket class="size-5 text-brand-600 dark:text-brand-400" />
                    </div>
                    <div>
                      <span class="block text-sm font-semibold text-surface-900 dark:text-surface-100">{{ $t('dashboard.jobs.new.publishNow') }}</span>
                      <span class="text-xs text-surface-500 dark:text-surface-400 mt-1 block leading-relaxed">
                        {{ tw('dashboard.jobs.new.publishNowBody') }}
                      </span>
                    </div>
                  </button>

                  <!-- Save as draft option -->
                  <button
                    type="button"
                    class="relative flex flex-col items-start gap-3 p-5 rounded-xl border-2 text-left transition-all"
                    :class="publishChoice === 'draft'
                      ? 'border-brand-500 dark:border-brand-400 bg-brand-50/70 dark:bg-brand-950/30 ring-2 ring-brand-200 dark:ring-brand-900'
                      : 'border-surface-200 dark:border-surface-800 hover:border-surface-300 dark:hover:border-surface-700 hover:bg-surface-50 dark:hover:bg-surface-800/50'"
                    @click="publishChoice = 'draft'"
                  >
                    <span
                      v-if="publishChoice === 'draft'"
                      class="absolute top-3 right-3 inline-flex items-center justify-center size-5 rounded-full bg-brand-600 text-white"
                    >
                      <Check class="size-3" />
                    </span>
                    <div class="inline-flex items-center justify-center size-10 rounded-lg bg-surface-100 dark:bg-surface-800">
                      <FileEdit class="size-5 text-surface-500 dark:text-surface-400" />
                    </div>
                    <div>
                      <span class="block text-sm font-semibold text-surface-900 dark:text-surface-100">{{ $t('dashboard.jobs.new.saveAsDraft') }}</span>
                      <span class="text-xs text-surface-500 dark:text-surface-400 mt-1 block leading-relaxed">
                        {{ tw('dashboard.jobs.new.saveAsDraftBody') }}
                      </span>
                    </div>
                  </button>
                </div>

                <!-- Syndication is opt-out, not automatic. Placed with the
                     publish decision because that is the moment it takes
                     effect, and because a role sent to the aggregators cannot
                     be recalled from them on the same day it goes out. -->
                <div
                  v-if="publishChoice === 'publish'"
                  class="mb-4 space-y-2"
                  role="radiogroup"
                  :aria-label="tw('dashboard.jobs.new.visibilityLabel')"
                >
                  <label
                    v-for="choice in visibilityChoices"
                    :key="choice.value"
                    class="flex cursor-pointer items-start gap-3 rounded-xl border p-4 transition-colors"
                    :class="visibility === choice.value
                      ? 'border-brand-400 dark:border-brand-600 bg-brand-50/60 dark:bg-brand-950/30'
                      : 'border-surface-200 dark:border-surface-800 bg-surface-50 dark:bg-surface-900/50 hover:border-surface-300 dark:hover:border-surface-700'"
                  >
                    <input
                      v-model="visibility"
                      type="radio"
                      name="job-visibility"
                      :value="choice.value"
                      class="mt-0.5 size-4 shrink-0 border-surface-300 dark:border-surface-600 text-brand-600 focus:ring-brand-500"
                    />
                    <div>
                      <span class="flex items-center gap-1.5 text-sm font-medium text-surface-900 dark:text-surface-100">
                        <component :is="choice.icon" class="size-3.5 text-surface-400" />
                        {{ choice.label }}
                      </span>
                      <p class="mt-1 text-xs leading-relaxed text-surface-500 dark:text-surface-400">
                        {{ choice.body }}
                      </p>
                    </div>
                  </label>
                </div>

                <!-- No feed to opt into on a preview or a dev machine, so the
                     row states the fact instead of offering a switch the
                     server would overrule. -->
                <div
                  v-if="publishChoice === 'publish' && !isUnlisted && !isInternal && !canSyndicateToBoards"
                  class="mb-8 flex items-start gap-3 rounded-xl border border-surface-200 dark:border-surface-800 bg-surface-50 dark:bg-surface-900/50 p-5"
                >
                  <CircleSlash class="mt-0.5 size-3.5 shrink-0 text-surface-400" />
                  <div>
                    <span class="block text-sm font-medium text-surface-900 dark:text-surface-100">
                      {{ tw('dashboard.jobs.new.boardsUnavailableTitle') }}
                    </span>
                    <p class="mt-1 text-xs leading-relaxed text-surface-500 dark:text-surface-400">
                      {{ syndicationBlockReason }}
                    </p>
                  </div>
                </div>

                <label
                  v-if="publishChoice === 'publish' && !isUnlisted && !isInternal && canSyndicateToBoards"
                  class="mb-8 flex cursor-pointer items-start gap-3 rounded-xl border border-surface-200 dark:border-surface-800 bg-surface-50 dark:bg-surface-900/50 p-5"
                >
                  <input
                    v-model="distributeToBoards"
                    type="checkbox"
                    class="mt-0.5 size-4 shrink-0 rounded border-surface-300 dark:border-surface-600 text-brand-600 focus:ring-brand-500"
                  />
                  <div>
                    <span class="flex items-center gap-1.5 text-sm font-medium text-surface-900 dark:text-surface-100">
                      <Globe2 class="size-3.5 text-surface-400" />
                      {{ tw('dashboard.jobs.new.listOnBoards') }}
                    </span>
                    <p class="mt-1 text-xs leading-relaxed text-surface-500 dark:text-surface-400">
                      {{ $t('dashboard.jobs.new.listOnBoardsBody') }}
                      Turn it off for a confidential or internal-only search — the role still
                      gets its application link and its place on your career page.
                    </p>
                  </div>
                </label>

                <!-- Publishing while these are unmet would put the role live but
                     invisible on every job board. Say so here rather than
                     bouncing the user back to step 1 on submit. -->
                <div
                  v-if="publishChoice === 'publish' && isPublishBlocked"
                  class="flex items-start gap-2.5 rounded-xl border border-warning-200 dark:border-warning-900 bg-warning-50 dark:bg-warning-950/30 p-4"
                >
                  <Globe2 class="size-4 shrink-0 mt-0.5 text-warning-600 dark:text-warning-400" />
                  <div class="text-xs leading-relaxed text-warning-800 dark:text-warning-300">
                    <p>{{ tw('dashboard.jobs.new.notBoardReady') }}</p>
                    <ul class="mt-1.5 list-disc space-y-1 pl-4">
                      <li v-for="blocker in publishBlockers" :key="blocker.code">{{ blocker.reason }}</li>
                    </ul>
                    <button type="button" class="mt-2 font-semibold underline" @click="goToStep(1)">{{ tw('dashboard.jobs.new.fixInDetails') }}</button>
                  </div>
                </div>

                <!-- Summary of what was configured -->
                <div class="rounded-xl border border-surface-200 dark:border-surface-800 bg-surface-50 dark:bg-surface-900/50 p-5">
                  <h3 class="text-sm font-semibold text-surface-700 dark:text-surface-300 mb-4">{{ tw('dashboard.jobs.new.jobSummary') }}</h3>
                  <dl class="space-y-3 text-sm">
                    <div class="flex items-start gap-3">
                      <dt class="flex items-center gap-1.5 text-surface-500 dark:text-surface-400 shrink-0 w-32">
                        <Briefcase class="size-3.5" /> {{ $t('dashboard.jobs.new.summaryTitle') }}
                      </dt>
                      <dd class="text-surface-900 dark:text-surface-100 font-medium">{{ form.title }}</dd>
                    </div>
                    <div v-if="locationDisplay" class="flex items-start gap-3">
                      <dt class="flex items-center gap-1.5 text-surface-500 dark:text-surface-400 shrink-0 w-32">
                        <Link2 class="size-3.5" /> {{ $t('dashboard.jobs.new.location') }}
                      </dt>
                      <dd class="text-surface-900 dark:text-surface-100">{{ locationDisplay }}</dd>
                    </div>
                    <div v-if="salarySummary" class="flex items-start gap-3">
                      <dt class="flex items-center gap-1.5 text-surface-500 dark:text-surface-400 shrink-0 w-32">
                        <Banknote class="size-3.5" /> {{ tw('dashboard.jobs.new.summaryPay') }}
                      </dt>
                      <dd class="text-surface-900 dark:text-surface-100">{{ salarySummary }}</dd>
                    </div>
                    <div v-if="form.validThrough" class="flex items-start gap-3">
                      <dt class="flex items-center gap-1.5 text-surface-500 dark:text-surface-400 shrink-0 w-32">
                        <CalendarDays class="size-3.5" /> {{ $t('dashboard.jobs.new.summaryDeadline') }}
                      </dt>
                      <dd class="text-surface-900 dark:text-surface-100">{{ formatDay(form.validThrough) }}</dd>
                    </div>
                    <div v-if="Number(form.openings) > 1" class="flex items-start gap-3">
                      <dt class="flex items-center gap-1.5 text-surface-500 dark:text-surface-400 shrink-0 w-32">
                        <Users class="size-3.5" /> {{ tw('dashboard.jobs.new.openings') }}
                      </dt>
                      <dd class="text-surface-900 dark:text-surface-100">{{ Number(form.openings).toLocaleString() }}</dd>
                    </div>
                    <div v-if="publishChoice === 'publish'" class="flex items-start gap-3">
                      <dt class="flex items-center gap-1.5 text-surface-500 dark:text-surface-400 shrink-0 w-32">
                        <EyeOff class="size-3.5" /> {{ $t('dashboard.jobs.new.summaryVisibility') }}
                      </dt>
                      <dd class="text-surface-900 dark:text-surface-100">{{ isInternal ? $t('dashboard.jobs.new.visInternal') : isUnlisted ? $t('dashboard.jobs.new.visUnlisted') : (distributeToBoards ? tw('dashboard.jobs.new.visPublicBoards') : tw('dashboard.jobs.new.visPublicCareer')) }}</dd>
                    </div>
                    <div class="flex items-start gap-3">
                      <dt class="flex items-center gap-1.5 text-surface-500 dark:text-surface-400 shrink-0 w-32">
                        <Eye class="size-3.5" /> {{ $t('dashboard.jobs.new.summaryPageDesign') }}
                      </dt>
                      <dd class="text-surface-900 dark:text-surface-100">{{ applicationForm.pageDesign === 'premium' ? $t('dashboard.jobs.new.designPremium') : $t('dashboard.jobs.new.designClassic') }}</dd>
                    </div>
                    <div class="flex items-start gap-3">
                      <dt class="flex items-center gap-1.5 text-surface-500 dark:text-surface-400 shrink-0 w-32">
                        <FileText class="size-3.5" /> {{ tw('dashboard.jobs.new.summaryResume') }}
                      </dt>
                      <dd class="text-surface-900 dark:text-surface-100">{{ $t(`dashboard.applicationBuilder.${applicationForm.resumeRequirement}`) }}</dd>
                    </div>
                    <div class="flex items-start gap-3">
                      <dt class="flex items-center gap-1.5 text-surface-500 dark:text-surface-400 shrink-0 w-32">
                        <MessageSquare class="size-3.5" /> {{ $t('dashboard.jobs.new.summaryQuestions') }}
                      </dt>
                      <dd class="text-surface-900 dark:text-surface-100">{{ $t('dashboard.jobs.new.customQuestions', applicationForm.questions.length) }}</dd>
                    </div>
                  </dl>
                </div>

              </div>
            </section>

            <!-- Actions Footer -->
            <div v-if="!isPublished" class="flex items-center justify-between mt-10 pt-6 border-t border-surface-100 dark:border-surface-800">
              <p class="text-xs text-surface-400 dark:text-surface-500">{{ $t('dashboard.jobs.new.progressSaved') }}</p>

              <div class="flex items-center gap-3">
                <button
                  v-if="currentStep > 1"
                  type="button"
                  @click="prevStep"
                  class="px-6 py-2.5 text-sm font-medium text-surface-700 dark:text-surface-300 bg-white dark:bg-surface-900 border border-surface-300 dark:border-surface-700 rounded-lg hover:bg-surface-50 dark:hover:bg-surface-800 transition-colors"
                >
                  {{ $t('dashboard.jobs.new.backStep') }}
                </button>
                <button
                  v-if="currentStep === 3"
                  type="button"
                  @click="skipScoring"
                  class="px-6 py-2.5 text-sm font-medium text-surface-700 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-800 rounded-lg transition-colors"
                >
                  {{ $t('dashboard.jobs.new.skipForNow') }}
                </button>
                <button
                  v-if="currentStep < 4"
                  type="button"
                  :disabled="!canGoNext"
                  @click="nextStep"
                  class="px-8 py-2.5 text-sm font-medium text-white bg-brand-600 rounded-lg hover:bg-brand-700 disabled:opacity-50 transition-colors shadow-sm"
                >
                  {{ $t('dashboard.jobs.new.saveAndContinue') }}
                </button>
                <button
                  v-else
                  type="submit"
                  :disabled="isSubmitting || (publishChoice === 'publish' && isPublishBlocked)"
                  class="inline-flex items-center gap-2 px-8 py-2.5 text-sm font-medium text-white rounded-lg disabled:opacity-50 transition-colors shadow-sm"
                  :class="publishChoice === 'publish' ? 'bg-brand-600 hover:bg-brand-700' : 'bg-surface-600 hover:bg-surface-700'"
                >
                  <Rocket v-if="publishChoice === 'publish'" class="size-4" />
                  <FileEdit v-else class="size-4" />
                  {{ isSubmitting
                    ? (publishChoice === 'publish' ? $t('dashboard.actions.publishing') : $t('dashboard.actions.saving'))
                    : (publishChoice === 'publish' ? $t('dashboard.jobs.new.publishAndCopy') : $t('dashboard.jobs.new.saveAsDraftCta'))
                  }}
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>
    </div>

    <JobLimitUpsellModal
      v-if="showLimitUpsell"
      :limit="limitUpsellMax"
      :saving-draft="isSubmitting"
      @close="showLimitUpsell = false"
      @save-draft="saveAsDraftFromUpsell"
    />
  </div>
</template>

<style scoped>
button:not(:disabled) {
  cursor: pointer;
}

/*
 * Test mode only: each step's pre-filled content settles in rather than
 * snapping, so the wizard reads as filling itself in for you. Opacity and a
 * small offset only — nothing here moves layout or blocks input, so the fields
 * stay usable for the whole 420ms.
 */
.sample-reveal :deep(section) {
  animation: sample-reveal 420ms cubic-bezier(0.16, 1, 0.3, 1) both;
}

@keyframes sample-reveal {
  from {
    opacity: 0;
    transform: translateY(6px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .sample-reveal :deep(section) {
    animation: none;
  }
}

/*
 * Step 3's criteria are written while step 2 is open, so they would otherwise be
 * sitting there fully formed on arrival. Each card settles in one after the
 * other instead — opacity and a few pixels, nothing that blocks editing.
 */
.criteria-reveal > * {
  animation: criteria-reveal 340ms cubic-bezier(0.16, 1, 0.3, 1) both;
}

@keyframes criteria-reveal {
  from {
    opacity: 0;
    transform: translateY(8px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .criteria-reveal > * {
    animation: none;
  }
}
</style>
