<script setup lang="ts">
import {
  Trash2, ArrowLeft, ExternalLink, Link2, ClipboardCopy, Globe2,
} from 'lucide-vue-next'
import { z } from 'zod'
import type { LocationSelection } from '~/components/LocationCombobox.vue'
import { toDepartmentOptions } from '~/utils/departmentCombobox'
import { hasPublishableLocation, isValidPostalCode, normalizePostalCode, POSTAL_CODE_MAX_LENGTH } from '~~/shared/job-location'
import { descriptionLength, MIN_DESCRIPTION_CHARS } from '~~/shared/job-publish'
import {
  JOB_TYPES, SALARY_UNITS, JOB_VISIBILITIES,
  OPENINGS_MIN, OPENINGS_MAX, POSITION_PERCENTAGE_MIN, POSITION_PERCENTAGE_MAX, DEPARTMENT_MAX_LENGTH,
} from '~~/shared/job-types'

/** Grant wording in a grants workspace; recruiting copy otherwise. */
const { tw, mode: workspaceMode } = useAwardTerms()
/** Grant calls are never sent to job boards, so the boards' length rule is not shown. */
const isGrantsWorkspace = computed(() => workspaceMode.value === 'grants')

definePageMeta({
  layout: 'dashboard',
  middleware: ['auth', 'require-org'],
})

const route = useRoute()
const localePath = useLocalePath()
const jobId = route.params.id as string
const toast = useToast()
const { handlePreviewReadOnlyError } = usePreviewReadOnly()
const { track } = useTrack()

const { job, status: fetchStatus, error: fetchError, updateJob, deleteJob } = useJob(jobId)

const { t } = useI18n()

useSeoMeta({
  title: computed(() =>
    job.value
      ? `${t('dashboard.jobs.settings.seoSettings')} — ${job.value.title}`
      : tw('dashboard.jobs.settings.title'),
  ),
})

// ─────────────────────────────────────────────
// Form state — synced from fetched job
// ─────────────────────────────────────────────

const form = ref({
  title: '',
  description: '',
  // Structured location — `job.location` is derived from these server-side.
  locationCity: null as string | null,
  locationRegion: null as string | null,
  locationCountry: null as string | null,
  locationPostalCode: null as string | null,
  type: 'full_time' as string,
  slug: '',
  salaryMin: null as number | null,
  salaryMax: null as number | null,
  salaryCurrency: '',
  salaryUnit: '' as string,
  salaryNegotiable: false,
  remoteStatus: '' as string,
  experienceLevel: '' as string,
  validThrough: '',
  resumeRequirement: 'optional' as 'hidden' | 'optional' | 'required',
  requireCoverLetter: false,
  autoScoreOnApply: false,
  // `department` is the display name; `departmentId` points at the org tree
  // when the org has one, and the name then follows the picked row.
  department: '',
  departmentId: null as string | null,
  openings: 1 as number | string,
  positionPercentage: null as number | string | null,
  /** YYYY-MM-DD, or '' for "as soon as possible". */
  startDate: '',
  visibility: 'public' as string,
})

type JobRecord = NonNullable<typeof job.value>

/** The form as it looks straight from the server — also the "nothing to save" baseline. */
function formFromJob(j: JobRecord): typeof form.value {
  return {
    title: j.title ?? '',
    description: j.description ?? '',
    locationCity: j.locationCity ?? null,
    locationRegion: j.locationRegion ?? null,
    locationCountry: j.locationCountry ?? null,
    locationPostalCode: j.locationPostalCode ?? null,
    type: j.type ?? 'full_time',
    slug: j.slug ?? '',
    salaryMin: j.salaryMin ?? null,
    salaryMax: j.salaryMax ?? null,
    salaryCurrency: j.salaryCurrency ?? '',
    salaryUnit: j.salaryUnit ?? '',
    salaryNegotiable: j.salaryNegotiable ?? false,
    remoteStatus: j.remoteStatus ?? '',
    experienceLevel: j.experienceLevel ?? '',
    validThrough: j.validThrough ? new Date(j.validThrough).toISOString().split('T')[0] ?? '' : '',
    resumeRequirement: j.resumeRequirement ?? 'optional',
    requireCoverLetter: j.requireCoverLetter ?? false,
    autoScoreOnApply: j.autoScoreOnApply ?? false,
    department: j.department ?? '',
    departmentId: j.departmentId ?? null,
    openings: j.openings ?? 1,
    positionPercentage: j.positionPercentage ?? null,
    startDate: j.startDate ?? '',
    visibility: j.visibility ?? 'public',
  }
}

watch(job, (j) => {
  if (j) form.value = formFromJob(j)
}, { immediate: true })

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
 * Same rule as the new-job page: a plan with departments always gets the
 * picker, which creates on type; a plan without keeps free text unless a
 * tree already exists, which it can pick from but not extend.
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
    form.value.department = departmentOptions.value.find(d => d.id === id)?.name ?? ''
  },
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
    // The code belonged to the place that was just replaced — keeping it would
    // pin the role to a postal district in the wrong city.
    form.value.locationPostalCode = null
  },
})

/**
 * Roles created before the location picker existed carry only a free-text
 * string, which job boards cannot place — this is where the Promote tab's
 * "Fix in job settings" link lands, so the prompt has to be here.
 */
const needsLocation = computed(() => !hasPublishableLocation({
  locationCountry: form.value.locationCountry,
  remoteStatus: form.value.remoteStatus || null,
}))

/**
 * Same story for the description: boards reject thin listings, and the publish
 * guard refuses a role that would be rejected — so show the shortfall here,
 * where it gets fixed, rather than only at the moment publishing fails.
 */
const descriptionChars = computed(() => descriptionLength(form.value.description))
const needsDescription = computed(() => descriptionChars.value < MIN_DESCRIPTION_CHARS)

// When "Negotiable" is toggled on, clear the salary range fields
watch(() => form.value.salaryNegotiable, (negotiable) => {
  if (negotiable) {
    form.value.salaryMin = null
    form.value.salaryMax = null
    form.value.salaryCurrency = ''
    form.value.salaryUnit = ''
  }
})

/** Hidden / optional / required — the CV control, same labels as the builder. */
const resumeRequirementOptions = computed(() => [
  { value: 'hidden', label: t('dashboard.applicationBuilder.hidden') },
  { value: 'optional', label: t('dashboard.applicationBuilder.optional') },
  { value: 'required', label: t('dashboard.applicationBuilder.required') },
] as const)

// ─────────────────────────────────────────────
// Validation
// ─────────────────────────────────────────────

const editSchema = computed(() => z.object({
  title: z.string().min(1, t('dashboard.jobs.settings.errTitleRequired')).max(200),
  description: z.string().optional(),
  locationCity: z.string().max(120).nullable(),
  locationRegion: z.string().max(120).nullable(),
  locationCountry: z.string().length(2).nullable(),
  locationPostalCode: z.string().trim()
    .max(POSTAL_CODE_MAX_LENGTH, t('dashboard.jobs.settings.errPostalTooLong', { max: POSTAL_CODE_MAX_LENGTH }))
    .refine(value => !value || isValidPostalCode(value), t('dashboard.jobs.settings.errPostalInvalid'))
    .nullable(),
  type: z.enum(JOB_TYPES),
  slug: z.string().max(80).optional(),
  salaryMin: z.union([z.coerce.number().int().min(0), z.null()]).optional(),
  salaryMax: z.union([z.coerce.number().int().min(0), z.null()]).optional(),
  salaryCurrency: z.string().length(3).optional().or(z.literal('')),
  salaryUnit: z.enum(SALARY_UNITS).optional().or(z.literal('')),
  salaryNegotiable: z.boolean().optional(),
  remoteStatus: z.enum(['remote', 'hybrid', 'onsite']).optional().or(z.literal('')),
  experienceLevel: z.enum(['junior', 'mid', 'senior', 'lead']).optional().or(z.literal('')),
  validThrough: z.string().optional(),
  resumeRequirement: z.enum(['hidden', 'optional', 'required']).optional(),
  requireCoverLetter: z.boolean().optional(),
  autoScoreOnApply: z.boolean().optional(),
  department: z.string().trim().max(DEPARTMENT_MAX_LENGTH, t('dashboard.jobs.settings.errDepartmentTooLong', { max: DEPARTMENT_MAX_LENGTH })),
  departmentId: z.string().uuid().nullable(),
  // A cleared number input hands back '' — read that as one, not as zero.
  openings: z.preprocess(
    value => (value === '' || value === null || value === undefined ? 1 : value),
    z.coerce.number().int(t('dashboard.jobs.settings.errWholeNumber'))
      .min(OPENINGS_MIN, tw('dashboard.jobs.settings.errOpeningsMin'))
      .max(OPENINGS_MAX, t('dashboard.jobs.settings.errOpeningsMax', { max: OPENINGS_MAX.toLocaleString() })),
  ),
  positionPercentage: z.preprocess(
    value => (value === '' || value === undefined ? null : value),
    z.coerce.number().int(t('dashboard.jobs.settings.errWholeNumber'))
      .min(POSITION_PERCENTAGE_MIN, t('dashboard.jobs.settings.errPositionMin'))
      .max(POSITION_PERCENTAGE_MAX, t('dashboard.jobs.settings.errPositionMax'))
      .nullable(),
  ),
  startDate: z.string().optional(),
  visibility: z.enum(JOB_VISIBILITIES),
}))

const errors = ref<Record<string, string>>({})
const hasErrors = computed(() => Object.keys(errors.value).length > 0)

/**
 * Drives the sticky save bar: it appears the moment any field differs from
 * the saved job, so the save button is reachable without scrolling. Field
 * order is fixed by `formFromJob`, so a string compare is a stable equality.
 */
const isDirty = computed(() =>
  !!job.value && JSON.stringify(form.value) !== JSON.stringify(formFromJob(job.value)),
)

function discardChanges() {
  if (job.value) form.value = formFromJob(job.value)
  errors.value = {}
}
const isSaving = ref(false)
const saved = ref(false)

async function handleSave() {
  const result = editSchema.value.safeParse(form.value)
  if (!result.success) {
    errors.value = {}
    for (const issue of result.error.issues) {
      const field = issue.path[0]?.toString()
      if (field) errors.value[field] = issue.message
    }
    return
  }
  errors.value = {}
  isSaving.value = true

  try {
    const payload: Record<string, unknown> = {
      title: form.value.title,
      description: form.value.description || null,
      // Always sent, so clearing the picker writes NULL and the derived
      // display string is recomputed server-side.
      locationCity: form.value.locationCity,
      locationRegion: form.value.locationRegion,
      locationCountry: form.value.locationCountry,
      locationPostalCode: normalizePostalCode(form.value.locationPostalCode),
      type: form.value.type,
      slug: form.value.slug || undefined,
      resumeRequirement: form.value.resumeRequirement,
      requireCoverLetter: form.value.requireCoverLetter,
      autoScoreOnApply: form.value.autoScoreOnApply,
      salaryNegotiable: form.value.salaryNegotiable,
      // Always send salary fields so cleared values write null to the DB
      salaryMin: form.value.salaryNegotiable ? null : (form.value.salaryMin ?? null),
      salaryMax: form.value.salaryNegotiable ? null : (form.value.salaryMax ?? null),
      salaryCurrency: form.value.salaryNegotiable ? null : (form.value.salaryCurrency || null),
      salaryUnit: form.value.salaryNegotiable ? null : (form.value.salaryUnit || null),
      remoteStatus: form.value.remoteStatus || null,
      experienceLevel: (form.value.experienceLevel as 'junior' | 'mid' | 'senior' | 'lead' | null) || null,
      // Send null when cleared so the DB column is set to NULL
      // A deadline is a day; the boards read an instant. The last moment of
      // that day, so "apply by the 30th" still accepts on the 30th.
      validThrough: form.value.validThrough ? new Date(`${form.value.validThrough}T23:59:59.999Z`) : null,
      department: result.data.department || null,
      departmentId: departmentOptions.value.some(d => d.id === result.data.departmentId) ? result.data.departmentId : null,
      openings: result.data.openings,
      positionPercentage: result.data.positionPercentage,
      startDate: form.value.startDate || null,
      visibility: result.data.visibility,
    }

    await updateJob(payload as any)
    track('job_settings_saved', { job_id: jobId })
    saved.value = true
    setTimeout(() => { saved.value = false }, 2000)
  } catch (err: any) {
    if (handlePreviewReadOnlyError(err)) return
    toast.error(t('dashboard.jobs.settings.errSave'), { message: err.data?.statusMessage, statusCode: err.data?.statusCode })
  } finally {
    isSaving.value = false
  }
}

// ─────────────────────────────────────────────
// Application link
// ─────────────────────────────────────────────

const requestUrl = useRequestURL()
const applicationUrl = computed(() => {
  const base = `${requestUrl.protocol}//${requestUrl.host}`
  return `${base}/jobs/${job.value?.slug ?? jobId}/apply`
})

const linkCopied = ref(false)

async function copyApplicationLink() {
  try {
    await navigator.clipboard.writeText(applicationUrl.value)
    linkCopied.value = true
    setTimeout(() => { linkCopied.value = false }, 2000)
  } catch {
    toast.info(applicationUrl.value)
  }
}

// ─────────────────────────────────────────────
// Delete
// ─────────────────────────────────────────────

const showDeleteConfirm = ref(false)
const isDeleting = ref(false)

async function handleDelete() {
  isDeleting.value = true
  try {
    track('job_deleted', { job_id: jobId, source: 'settings' })
    await deleteJob()
  } catch (err: any) {
    if (handlePreviewReadOnlyError(err)) return
    toast.error(tw('dashboard.jobs.settings.errDelete'), { message: err.data?.statusMessage, statusCode: err.data?.statusCode })
    isDeleting.value = false
    showDeleteConfirm.value = false
  }
}

// ─────────────────────────────────────────────
// Options
// ─────────────────────────────────────────────

const {
  typeOptions,
  remoteOptions: translatedRemoteOptions,
  experienceOptions: translatedExperienceOptions,
  salaryUnitOptions: translatedSalaryUnitOptions,
  visibilityLabels,
} = useJobLabels()

const notSpecified = computed(() => ({ value: '', label: t('dashboard.jobs.settings.notSpecified') }))

const visibilityOptions = computed(() =>
  JOB_VISIBILITIES.map(value => ({ value, label: visibilityLabels.value[value] })),
)

const remoteOptions = computed(() => [
  notSpecified.value,
  ...translatedRemoteOptions.value.map(opt => ({ value: opt.value as string, label: opt.label })),
])

const experienceLevelOptions = computed(() => [
  notSpecified.value,
  ...translatedExperienceOptions.value.map(opt => ({ value: opt.value as string, label: opt.label })),
])

const salaryUnitOptions = computed(() => [
  notSpecified.value,
  ...translatedSalaryUnitOptions.value.map(opt => ({
    value: opt.value as string,
    label: t('dashboard.jobs.settings.perUnit', { unit: opt.label.toLowerCase() }),
  })),
])

function onSalaryMinChange(e: Event) {
  const input = e.target as HTMLInputElement
  if (!input.value) form.value.salaryMin = null
}

function onSalaryMaxChange(e: Event) {
  const input = e.target as HTMLInputElement
  if (!input.value) form.value.salaryMax = null
}

const { aiFeature } = useAiFeatures()
</script>

<template>
  <div class="mx-auto max-w-3xl">
    <JobSubNavActions :job-id="jobId" />

    <!-- Loading -->
    <div v-if="fetchStatus === 'pending'" class="text-center py-12 text-surface-400">
      {{ $t('dashboard.jobs.settings.loading') }}
    </div>

    <!-- Error -->
    <div
      v-else-if="fetchError"
      class="rounded-lg border border-danger-200 dark:border-danger-800 bg-danger-50 dark:bg-danger-950 p-4 text-sm text-danger-700 dark:text-danger-400"
    >
      {{ fetchError.statusCode === 404 ? tw('dashboard.actions.jobNotFound') : tw('dashboard.actions.jobLoadFailed') }}
      <NuxtLink :to="$localePath('/dashboard/jobs')" class="underline ml-1">{{ tw('dashboard.jobs.settings.back') }}</NuxtLink>
    </div>

    <template v-else-if="job">
      <!-- Header -->
      <div class="mb-8">
        <h1 class="text-2xl font-bold text-surface-900 dark:text-surface-50">{{ tw('dashboard.jobs.settings.title') }}</h1>
        <p class="text-sm text-surface-500 dark:text-surface-400 mt-1">
          <i18n-t keypath="dashboard.jobs.settings.subtitle" tag="span" scope="global">
            <template #title><strong>{{ job.title }}</strong></template>
          </i18n-t>
        </p>
      </div>

      <form id="job-settings-form" @submit.prevent="handleSave" class="space-y-8">
        <!-- ═══════════════════════════════════════ -->
        <!-- SECTION: Basic Details                   -->
        <!-- ═══════════════════════════════════════ -->
        <section class="card p-6">
          <h2 class="text-base font-semibold text-surface-900 dark:text-surface-100 mb-5">{{ $t('dashboard.jobs.settings.basicDetails') }}</h2>
          <div class="space-y-4">
            <!-- Title -->
            <div>
              <label for="settings-title" class="field-label">
                {{ $t('dashboard.jobs.settings.fieldTitle') }} <span class="text-danger-500">*</span>
              </label>
              <input
                id="settings-title"
                v-model="form.title"
                type="text"
                class="w-full rounded-lg border px-3 py-2 text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-800 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
                :class="errors.title ? 'border-danger-300' : 'border-surface-300 dark:border-surface-700'"
              />
              <p v-if="errors.title" class="mt-1 text-xs text-danger-600 dark:text-danger-400">{{ errors.title }}</p>
            </div>

            <!-- Description -->
            <div>
              <label id="settings-description-label" class="field-label">
                {{ $t('dashboard.jobs.settings.fieldDescription') }}
              </label>
              <MarkdownEditor
                id="settings-description"
                labelledby="settings-description-label"
                v-model="form.description"
                :min-rows="6"
                :placeholder="$t('dashboard.jobs.settings.phDescription')"
                :status="needsDescription && !isGrantsWorkspace ? 'warning' : null"
              />
              <p v-if="needsDescription && !isGrantsWorkspace" class="mt-1 text-xs text-warning-700 dark:text-warning-400">
                Job boards reject thin listings — write at least {{ MIN_DESCRIPTION_CHARS }} characters
                ({{ descriptionChars }} so far) for this role to be published and syndicated.
              </p>
            </div>

            <!-- Roles from before the location picker have only free text,
                 which no job board can place. -->
            <div
              v-if="needsLocation"
              class="flex items-start gap-2.5 rounded-lg border border-warning-200 dark:border-warning-900 bg-warning-50 dark:bg-warning-950/30 p-3"
            >
              <Globe2 class="size-4 shrink-0 mt-0.5 text-warning-600 dark:text-warning-400" />
              <p class="text-xs leading-relaxed text-warning-800 dark:text-warning-300">
                {{ tw('dashboard.jobs.settings.countryWarning') }}
              </p>
            </div>

            <!-- Location + postal code + Type row -->
            <div class="grid grid-cols-1 sm:grid-cols-4 gap-4">
              <!-- Absorbs the postal code's column until a place is picked, so
                   the row has no empty slot to explain. -->
              <div :class="form.locationCountry ? 'sm:col-span-2' : 'sm:col-span-3'">
                <label for="settings-location" class="field-label">
                  {{ $t('dashboard.jobs.settings.location') }}
                </label>
                <LocationCombobox
                  id="settings-location"
                  v-model="locationSelection"
                  :invalid="needsLocation"
                />
              </div>
              <!-- Only once a place is picked: a postal code with no country
                   is unplaceable, and the field would just be noise. -->
              <div v-if="form.locationCountry">
                <label for="settings-postal-code" class="field-label">
                  {{ $t('dashboard.jobs.settings.postalCode') }} <span class="font-normal text-surface-400">{{ $t('dashboard.jobs.settings.optional') }}</span>
                </label>
                <input
                  id="settings-postal-code"
                  v-model="form.locationPostalCode"
                  type="text"
                  :maxlength="POSTAL_CODE_MAX_LENGTH"
                  autocomplete="postal-code"
                  placeholder="e.g. 0150"
                  class="w-full rounded-lg border px-3 py-2 text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-800 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
                  :class="errors.locationPostalCode ? 'border-danger-300 ring-1 ring-danger-100' : 'border-surface-300 dark:border-surface-700'"
                />
                <p v-if="errors.locationPostalCode" class="mt-1 text-xs text-danger-600 dark:text-danger-400 font-medium">
                  {{ errors.locationPostalCode }}
                </p>
                <p v-else class="mt-1 text-xs text-surface-500">{{ tw('dashboard.jobs.settings.postalCodeHint') }}</p>
              </div>
              <div>
                <label for="settings-type" class="field-label">
                  {{ tw('dashboard.jobs.settings.employmentType') }}
                </label>
                <select
                  id="settings-type"
                  v-model="form.type"
                  class="w-full rounded-lg border border-surface-300 dark:border-surface-700 px-3 py-2 text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-800 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
                >
                  <option v-for="opt in typeOptions" :key="opt.value" :value="opt.value">
                    {{ opt.label }}
                  </option>
                </select>
              </div>
            </div>

            <!-- Remote status -->
            <div>
              <label for="settings-remote" class="field-label">
                {{ $t('dashboard.jobs.settings.workArrangement') }}
              </label>
              <select
                id="settings-remote"
                v-model="form.remoteStatus"
                class="w-full rounded-lg border border-surface-300 dark:border-surface-700 px-3 py-2 text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-800 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
              >
                <option v-for="opt in remoteOptions" :key="opt.value" :value="opt.value">
                  {{ opt.label }}
                </option>
              </select>
            </div>

            <!-- Experience Level -->
            <div>
              <label for="settings-experience-level" class="field-label">
                {{ $t('dashboard.jobs.settings.experienceLevel') }}
              </label>
              <select
                id="settings-experience-level"
                v-model="form.experienceLevel"
                class="w-full rounded-lg border border-surface-300 dark:border-surface-700 px-3 py-2 text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-800 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
              >
                <option v-for="opt in experienceLevelOptions" :key="opt.value" :value="opt.value">
                  {{ opt.label }}
                </option>
              </select>
            </div>

            <!-- Department -->
            <div>
              <label for="settings-department" class="field-label">
                {{ $t('dashboard.jobs.settings.department') }}
              </label>
              <DepartmentCombobox
                v-if="showDepartmentPicker"
                id="settings-department"
                v-model="departmentSelection"
                :options="departmentOptions"
                :can-create="canAddDepartment"
                :create="addDepartment"
                input-class="py-2 bg-white dark:bg-surface-800"
              />
              <input
                v-else
                id="settings-department"
                v-model="form.department"
                type="text"
                :maxlength="DEPARTMENT_MAX_LENGTH"
                :placeholder="$t('dashboard.jobs.settings.phDepartment')"
                class="w-full rounded-lg border border-surface-300 dark:border-surface-700 px-3 py-2 text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-800 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
              />
              <p v-if="errors.department" class="mt-1 text-xs text-danger-600 dark:text-danger-400 font-medium">{{ errors.department }}</p>
              <p v-else class="mt-1 text-xs text-surface-400 dark:text-surface-500">{{ $t(canAddDepartment ? 'dashboard.jobs.settings.departmentCreateHint' : 'dashboard.jobs.settings.departmentHint') }}</p>
            </div>

            <!-- Slug -->
            <div>
              <label for="settings-slug" class="field-label">
                {{ $t('dashboard.jobs.settings.slug') }}
              </label>
              <input
                id="settings-slug"
                v-model="form.slug"
                type="text"
                :placeholder="$t('dashboard.jobs.settings.phSlug')"
                class="w-full rounded-lg border border-surface-300 dark:border-surface-700 px-3 py-2 text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-800 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors font-mono text-xs"
              />
              <p class="mt-1 text-xs text-surface-400 dark:text-surface-500">
                {{ $t('dashboard.jobs.settings.slugHint') }}
              </p>
            </div>
          </div>
        </section>

        <!-- ═══════════════════════════════════════ -->
        <!-- SECTION: Role Details                    -->
        <!-- ═══════════════════════════════════════ -->
        <section class="card p-6">
          <h2 class="text-base font-semibold text-surface-900 dark:text-surface-100 mb-1">{{ $t('dashboard.jobs.settings.headcountTitle') }}</h2>
          <p class="text-xs text-surface-400 dark:text-surface-500 mb-5">
            {{ tw('dashboard.jobs.settings.headcountBody') }}
          </p>
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label for="settings-openings" class="field-label">
                {{ $t('dashboard.jobs.settings.openings') }}
              </label>
              <input
                id="settings-openings"
                v-model.number="form.openings"
                type="number"
                inputmode="numeric"
                :min="OPENINGS_MIN"
                :max="OPENINGS_MAX"
                step="1"
                class="w-full rounded-lg border border-surface-300 dark:border-surface-700 px-3 py-2 text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-800 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
              />
              <p v-if="errors.openings" class="mt-1 text-xs text-danger-600 dark:text-danger-400 font-medium">{{ errors.openings }}</p>
              <p v-else class="mt-1 text-xs text-surface-400 dark:text-surface-500">{{ tw('dashboard.jobs.settings.openingsHint') }}</p>
            </div>
            <div>
              <label for="settings-position-percentage" class="field-label">
                {{ $t('dashboard.jobs.settings.positionPercentage') }}
              </label>
              <div class="relative">
                <input
                  id="settings-position-percentage"
                  v-model.number="form.positionPercentage"
                  type="number"
                  inputmode="numeric"
                  :min="POSITION_PERCENTAGE_MIN"
                  :max="POSITION_PERCENTAGE_MAX"
                  step="1"
                  placeholder="100"
                  class="w-full rounded-lg border border-surface-300 dark:border-surface-700 px-3 py-2 text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-800 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
                />
                <span class="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-surface-400">%</span>
              </div>
              <p v-if="errors.positionPercentage" class="mt-1 text-xs text-danger-600 dark:text-danger-400 font-medium">{{ errors.positionPercentage }}</p>
              <p v-else class="mt-1 text-xs text-surface-400 dark:text-surface-500">{{ $t('dashboard.jobs.settings.positionPercentageHint') }}</p>
            </div>
            <div>
              <label for="settings-start-date" class="field-label">
                {{ $t('dashboard.jobs.settings.startDate') }}
              </label>
              <input
                id="settings-start-date"
                v-model="form.startDate"
                type="date"
                class="w-full rounded-lg border border-surface-300 dark:border-surface-700 px-3 py-2 text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-800 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
              />
              <p class="mt-1 text-xs text-surface-400 dark:text-surface-500">{{ $t('dashboard.jobs.settings.startDateHint') }}</p>
            </div>
          </div>
        </section>

        <!-- ═══════════════════════════════════════ -->
        <!-- SECTION: Salary & Compensation           -->
        <!-- ═══════════════════════════════════════ -->
        <section class="card p-6">
          <h2 class="text-base font-semibold text-surface-900 dark:text-surface-100 mb-1">{{ tw('dashboard.jobs.settings.salaryTitle') }}</h2>
          <p class="text-xs text-surface-400 dark:text-surface-500 mb-5">
            {{ tw('dashboard.jobs.settings.salaryBody') }}
          </p>
          <div class="space-y-4">
            <!-- Negotiable toggle -->
            <label class="flex items-center gap-3 cursor-pointer">
              <input
                v-model="form.salaryNegotiable"
                type="checkbox"
                class="size-4 rounded border-surface-300 dark:border-surface-600 text-brand-600 focus:ring-brand-500"
              />
              <div>
                <span class="text-sm font-medium text-surface-900 dark:text-surface-100">{{ tw('dashboard.jobs.settings.negotiable') }}</span>
                <p class="text-xs text-surface-400 dark:text-surface-500">
                  {{ tw('dashboard.jobs.settings.negotiableHint') }}
                </p>
              </div>
            </label>

            <!-- Salary range fields — hidden when negotiable -->
            <template v-if="!form.salaryNegotiable">
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label for="settings-salary-min" class="field-label">
                    {{ tw('dashboard.jobs.settings.salaryMin') }}
                  </label>
                  <input
                    id="settings-salary-min"
                    v-model.number="form.salaryMin"
                    type="number"
                    min="0"
                    placeholder="e.g. 50000"
                    class="w-full rounded-lg border border-surface-300 dark:border-surface-700 px-3 py-2 text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-800 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
                    @change="onSalaryMinChange"
                  />
                </div>
                <div>
                  <label for="settings-salary-max" class="field-label">
                    {{ tw('dashboard.jobs.settings.salaryMax') }}
                  </label>
                  <input
                    id="settings-salary-max"
                    v-model.number="form.salaryMax"
                    type="number"
                    min="0"
                    placeholder="e.g. 80000"
                    class="w-full rounded-lg border border-surface-300 dark:border-surface-700 px-3 py-2 text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-800 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
                    @change="onSalaryMaxChange"
                  />
                </div>
              </div>
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label for="settings-currency" class="field-label">
                    {{ $t('dashboard.jobs.settings.currency') }}
                  </label>
                  <input
                    id="settings-currency"
                    v-model="form.salaryCurrency"
                    type="text"
                    maxlength="3"
                    :placeholder="$t('dashboard.jobs.settings.phCurrency')"
                    class="w-full rounded-lg border border-surface-300 dark:border-surface-700 px-3 py-2 text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-800 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors uppercase"
                  />
                </div>
                <div>
                  <label for="settings-salary-unit" class="field-label">
                    {{ $t('dashboard.jobs.settings.payPeriod') }}
                  </label>
                  <select
                    id="settings-salary-unit"
                    v-model="form.salaryUnit"
                    class="w-full rounded-lg border border-surface-300 dark:border-surface-700 px-3 py-2 text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-800 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
                  >
                    <option v-for="opt in salaryUnitOptions" :key="opt.value" :value="opt.value">
                      {{ opt.label }}
                    </option>
                  </select>
                </div>
              </div>
            </template>
          </div>
        </section>

        <!-- ═══════════════════════════════════════ -->
        <!-- SECTION: Application Options             -->
        <!-- ═══════════════════════════════════════ -->
        <section class="card p-6">
          <h2 class="text-base font-semibold text-surface-900 dark:text-surface-100 mb-1">{{ $t('dashboard.jobs.settings.applicationOptions') }}</h2>
          <p class="text-xs text-surface-400 dark:text-surface-500 mb-5">
            {{ tw('dashboard.jobs.settings.applicationOptionsBody') }}
          </p>
          <div class="space-y-3">
            <!-- Three states, not a tick box: "not required" must not mean the
                 upload field disappears. Same control as the phone field in the
                 application builder. -->
            <div class="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <span class="text-sm font-medium text-surface-900 dark:text-surface-100">{{ tw('dashboard.jobs.settings.resumeRequirement') }}</span>
                <p class="text-xs text-surface-400 dark:text-surface-500">{{ tw('dashboard.jobs.settings.resumeRequirementHint') }}</p>
              </div>
              <div
                class="inline-flex self-start rounded-lg bg-surface-100 p-0.5 dark:bg-surface-800"
                role="radiogroup"
                :aria-label="tw('dashboard.jobs.settings.resumeRequirement')"
              >
                <button
                  v-for="option in resumeRequirementOptions"
                  :key="option.value"
                  type="button"
                  role="radio"
                  :aria-checked="form.resumeRequirement === option.value"
                  class="rounded-md px-2.5 py-1.5 text-xs font-medium transition-all"
                  :class="form.resumeRequirement === option.value
                    ? 'bg-white text-surface-900 shadow-sm dark:bg-surface-700 dark:text-surface-100'
                    : 'text-surface-500 hover:text-surface-700 dark:text-surface-400 dark:hover:text-surface-200'"
                  @click="form.resumeRequirement = option.value"
                >
                  {{ option.label }}
                </button>
              </div>
            </div>
            <label class="flex items-center gap-3 cursor-pointer">
              <input
                v-model="form.requireCoverLetter"
                type="checkbox"
                class="size-4 rounded border-surface-300 dark:border-surface-600 text-brand-600 focus:ring-brand-500"
              />
              <div>
                <span class="text-sm font-medium text-surface-900 dark:text-surface-100">{{ $t('dashboard.jobs.settings.askCoverLetter') }}</span>
                <p class="text-xs text-surface-400 dark:text-surface-500">{{ tw('dashboard.jobs.settings.askCoverLetterHint') }}</p>
              </div>
            </label>
            <label v-if="aiFeature('applicationScoring')" class="flex items-center gap-3 cursor-pointer">
              <input
                v-model="form.autoScoreOnApply"
                type="checkbox"
                class="size-4 rounded border-surface-300 dark:border-surface-600 text-brand-600 focus:ring-brand-500"
              />
              <div>
                <span class="text-sm font-medium text-surface-900 dark:text-surface-100">{{ $t('dashboard.jobs.settings.autoScore') }}</span>
                <p class="text-xs text-surface-400 dark:text-surface-500">{{ tw('dashboard.jobs.settings.autoScoreHint') }}</p>
              </div>
            </label>
          </div>
        </section>

        <!-- ═══════════════════════════════════════ -->
        <!-- SECTION: Listing Expiry                  -->
        <!-- ═══════════════════════════════════════ -->
        <section class="card p-6">
          <h2 class="text-base font-semibold text-surface-900 dark:text-surface-100 mb-1">{{ $t('dashboard.jobs.settings.deadlineTitle') }}</h2>
          <p class="text-xs text-surface-400 dark:text-surface-500 mb-5">
            {{ $t('dashboard.jobs.settings.deadlineBody') }}
          </p>
          <div>
            <label for="settings-valid-through" class="field-label">
              {{ $t('dashboard.jobs.settings.applicationDeadline') }}
            </label>
            <div class="flex items-center gap-2">
              <input
                id="settings-valid-through"
                v-model="form.validThrough"
                type="date"
                class="w-full sm:w-64 rounded-lg border border-surface-300 dark:border-surface-700 px-3 py-2 text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-800 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
              />
              <button
                v-if="form.validThrough"
                type="button"
                class="text-xs text-surface-400 hover:text-danger-500 dark:hover:text-danger-400 transition-colors underline shrink-0"
                @click="form.validThrough = ''"
              >
                {{ $t('dashboard.jobs.settings.clear') }}
              </button>
            </div>
            <p class="mt-1.5 text-xs text-surface-400 dark:text-surface-500">{{ $t('dashboard.jobs.settings.deadlineHint') }}</p>
          </div>
          <div class="mt-5">
            <label for="settings-visibility" class="field-label">
              {{ $t('dashboard.jobs.settings.visibility') }}
            </label>
            <select
              id="settings-visibility"
              v-model="form.visibility"
              class="w-full sm:w-64 rounded-lg border border-surface-300 dark:border-surface-700 px-3 py-2 text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-800 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
            >
              <option v-for="opt in visibilityOptions" :key="opt.value" :value="opt.value">
                {{ opt.label }}
              </option>
            </select>
            <p class="mt-1 text-xs text-surface-400 dark:text-surface-500">
              {{ tw('dashboard.jobs.settings.visibilityHint') }}
            </p>
          </div>
        </section>

        <!-- ═══════════════════════════════════════ -->
        <!-- SECTION: Application Link                -->
        <!-- ═══════════════════════════════════════ -->
        <section v-if="job.status === 'open'" class="rounded-xl border border-brand-200 dark:border-brand-800 bg-brand-50/50 dark:bg-brand-950/30 p-6">
          <div class="flex items-center gap-2 mb-2">
            <Link2 class="size-4 text-brand-600 dark:text-brand-400" />
            <h2 class="text-base font-semibold text-brand-700 dark:text-brand-300">{{ $t('dashboard.jobs.settings.applicationLink') }}</h2>
          </div>
          <p class="text-xs text-surface-600 dark:text-surface-400 mb-3">
            {{ tw('dashboard.jobs.settings.applicationLinkBody') }}
          </p>
          <div class="flex items-center gap-2">
            <input
              type="text"
              readonly
              :value="applicationUrl"
              class="flex-1 rounded-lg border border-brand-200 dark:border-brand-800 bg-white dark:bg-surface-900 px-3 py-1.5 text-sm text-surface-700 dark:text-surface-300 select-all"
            />
            <button
              type="button"
              class="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-700 transition-colors"
              @click="copyApplicationLink"
            >
              <ClipboardCopy class="size-3.5" />
              {{ linkCopied ? $t('dashboard.actions.copied') : $t('dashboard.actions.copy') }}
            </button>
          </div>
        </section>
      </form>

      <!-- ═══════════════════════════════════════ -->
      <!-- DANGER ZONE                              -->
      <!-- ═══════════════════════════════════════ -->
      <section class="mt-8 rounded-xl border border-danger-200 dark:border-danger-800/60 bg-danger-50/50 dark:bg-danger-950/20 p-6 mb-12">
        <h2 class="text-base font-semibold text-danger-700 dark:text-danger-400 mb-1">{{ $t('dashboard.jobs.settings.dangerZone') }}</h2>
        <p class="text-xs text-surface-500 dark:text-surface-400 mb-4">
          {{ tw('dashboard.jobs.settings.dangerZoneBody') }}
        </p>

        <div v-if="!showDeleteConfirm">
          <button
            type="button"
            class="inline-flex items-center gap-2 rounded-lg border border-danger-300 dark:border-danger-700 px-4 py-2 text-sm font-medium text-danger-700 dark:text-danger-400 hover:bg-danger-100 dark:hover:bg-danger-950/40 transition-colors"
            @click="showDeleteConfirm = true"
          >
            <Trash2 class="size-4" />
            {{ tw('dashboard.jobs.settings.deleteJob') }}
          </button>
        </div>

        <div v-else class="rounded-lg border border-danger-300 dark:border-danger-700 bg-white dark:bg-surface-900 p-4">
          <p class="text-sm text-surface-700 dark:text-surface-300 mb-3">
            <i18n-t keypath="dashboard.jobs.settings.deleteConfirm" tag="span" scope="global">
              <template #title><strong>{{ job.title }}</strong></template>
            </i18n-t>
          </p>
          <div class="flex items-center gap-2">
            <button
              type="button"
              :disabled="isDeleting"
              class="inline-flex items-center gap-1.5 rounded-lg bg-danger-600 px-4 py-2 text-sm font-medium text-white hover:bg-danger-700 disabled:opacity-50 transition-colors"
              @click="handleDelete"
            >
              {{ isDeleting ? $t('dashboard.actions.deleting') : $t('dashboard.jobs.settings.yesDelete') }}
            </button>
            <button
              type="button"
              :disabled="isDeleting"
              class="btn btn-secondary inline-flex items-center gap-1.5"
              @click="showDeleteConfirm = false"
            >
              {{ $t('dashboard.jobs.settings.cancel') }}
            </button>
          </div>
        </div>
      </section>

      <!-- Last child of the page so it sticks to the bottom of the viewport
           for the whole scroll height; submits the form above via `form=`. -->
      <StickySaveBar
        form="job-settings-form"
        :dirty="isDirty"
        :saving="isSaving"
        :saved="saved"
        :error="hasErrors ? $t('dashboard.jobs.settings.fixFields') : null"
        class="-mt-6 mb-2"
        @discard="discardChanges"
      />
    </template>
  </div>
</template>
