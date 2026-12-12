<script setup lang="ts">
import {
  Brain, Sparkles, SlidersHorizontal, Plus, Trash2, Loader2, Save, RotateCcw,
  FileText, Mail, ListChecks, NotebookPen,
} from 'lucide-vue-next'

definePageMeta({
  layout: 'dashboard',
  middleware: ['auth', 'require-org'],
})

const route = useRoute()
const jobId = route.params.id as string
const toast = useToast()
const { track } = useTrack()

const { job, status: jobFetchStatus, error: jobError, updateJob } = useJob(jobId)

const { t } = useI18n()

useSeoMeta({
  title: computed(() =>
    job.value
      ? `${t('dashboard.jobs.aiAnalysis.seoTitle')} — ${job.value.title}`
      : t('dashboard.jobs.aiAnalysis.seoTitle'),
  ),
  robots: 'noindex, nofollow',
})

// ─────────────────────────────────────────────
// Types & constants
// ─────────────────────────────────────────────

const { categoryLabels, categoryColorClasses, templates } = useScoringCriteria()

// ─────────────────────────────────────────────
// Fetch existing criteria
// ─────────────────────────────────────────────

const { data: criteriaData, status: criteriaFetchStatus, refresh: refreshCriteria } = useFetch(
  () => `/api/jobs/${jobId}/criteria`,
  {
    key: `job-criteria-${jobId}`,
    headers: useRequestHeaders(['cookie']),
  },
)

const scoringCriteria = ref<ScoringCriterionDraft[]>([])
// Serialize only the fields that get persisted, so dirty-tracking ignores
// noise (e.g. array identity) and survives the post-save refetch.
function serializeCriteria(list: any[]) {
  return JSON.stringify((list ?? []).map((c) => ({
    key: c.key,
    name: c.name,
    description: c.description ?? '',
    category: c.category ?? 'custom',
    maxScore: c.maxScore ?? 10,
    weight: c.weight ?? 50,
  })))
}

// Snapshot of the last server-confirmed state; dirty = current differs from it.
const savedSnapshot = ref(serializeCriteria([]))
const hasUnsavedChanges = computed(() => serializeCriteria(scoringCriteria.value) !== savedSnapshot.value)

// Sync fetched criteria into editable state
watch(criteriaData, (data) => {
  if (data?.criteria) {
    scoringCriteria.value = data.criteria.map((c: any) => ({
      key: c.key,
      name: c.name,
      description: c.description ?? '',
      category: c.category ?? 'custom',
      maxScore: c.maxScore ?? 10,
      weight: c.weight ?? 50,
    }))
    savedSnapshot.value = serializeCriteria(scoringCriteria.value)
  }
}, { immediate: true })

// ─────────────────────────────────────────────
// Auto-score toggle
// ─────────────────────────────────────────────

const autoScoreOnApply = ref(false)
const isSavingAutoScore = ref(false)

watch(job, (j) => {
  if (j) autoScoreOnApply.value = (j as any).autoScoreOnApply ?? false
}, { immediate: true })

async function toggleAutoScore() {
  isSavingAutoScore.value = true
  try {
    await $fetch(`/api/jobs/${jobId}`, {
      method: 'PATCH',
      body: { autoScoreOnApply: autoScoreOnApply.value },
    })
    toast.success(t('dashboard.jobs.aiAnalysis.toastAutoScoreSaved'))
  } catch (err: any) {
    toast.error(t('dashboard.jobs.aiAnalysis.toastSettingFailed'), { message: err?.data?.statusMessage })
    autoScoreOnApply.value = !autoScoreOnApply.value
  } finally {
    isSavingAutoScore.value = false
  }
}

// ─────────────────────────────────────────────
// Analysis data sources (which context the AI reads)
// ─────────────────────────────────────────────

const DEFAULT_ANALYSIS_CONTEXT = { coverLetter: true, screeningAnswers: true, recruiterNotes: false }

const analysisContext = ref({ ...DEFAULT_ANALYSIS_CONTEXT })
const isSavingContext = ref(false)

watch(job, (j) => {
  if (j) analysisContext.value = { ...DEFAULT_ANALYSIS_CONTEXT, ...((j as any).analysisContext ?? {}) }
}, { immediate: true })

const contextSources = computed(() => [
  { key: 'coverLetter', label: t('dashboard.jobs.aiAnalysis.srcCoverLetter'), description: t('dashboard.jobs.aiAnalysis.srcCoverLetterDesc'), icon: Mail },
  { key: 'screeningAnswers', label: t('dashboard.jobs.aiAnalysis.srcScreening'), description: t('dashboard.jobs.aiAnalysis.srcScreeningDesc'), icon: ListChecks },
  { key: 'recruiterNotes', label: t('dashboard.jobs.aiAnalysis.srcNotes'), description: t('dashboard.jobs.aiAnalysis.srcNotesDesc'), icon: NotebookPen },
] as const)

async function saveAnalysisContext() {
  isSavingContext.value = true
  try {
    await $fetch(`/api/jobs/${jobId}`, {
      method: 'PATCH',
      body: { analysisContext: analysisContext.value },
    })
    toast.success(t('dashboard.jobs.aiAnalysis.toastSourcesSaved'))
  } catch (err: any) {
    toast.error(t('dashboard.jobs.aiAnalysis.toastSourcesFailed'), { message: err?.data?.statusMessage })
    // Re-sync from the last server state so the UI reflects reality.
    if (job.value) analysisContext.value = { ...DEFAULT_ANALYSIS_CONTEXT, ...((job.value as any).analysisContext ?? {}) }
  } finally {
    isSavingContext.value = false
  }
}

// ─────────────────────────────────────────────
// Template loading
// ─────────────────────────────────────────────

const selectedTemplate = ref<'standard' | 'technical' | 'non_technical'>('standard')

function loadTemplate(template: 'standard' | 'technical' | 'non_technical') {
  scoringCriteria.value = (templates.value[template] ?? []).map(c => ({ ...c }))
}

// ─────────────────────────────────────────────
// AI generation
// ─────────────────────────────────────────────

const isGeneratingCriteria = ref(false)

async function generateAiCriteria() {
  if (!job.value?.description) {
    toast.warning(t('dashboard.jobs.aiAnalysis.toastDescRequired'), t('dashboard.jobs.aiAnalysis.toastDescRequiredBody'))
    return
  }
  isGeneratingCriteria.value = true
  try {
    const result = await $fetch('/api/ai-config/generate-criteria', {
      method: 'POST',
      body: {
        title: job.value.title,
        description: job.value.description,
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
    track('ai_criteria_generated', { job_id: jobId, criteria_count: scoringCriteria.value.length })
    toast.success(t('dashboard.jobs.aiAnalysis.toastCriteriaGenerated'), `${scoringCriteria.value.length} scoring criteria created from job description.`)
  } catch (err: any) {
    const statusCode = err?.data?.statusCode ?? err?.statusCode
    const statusMessage = err?.data?.statusMessage ?? ''
    if (statusCode === 422 && statusMessage.includes(t('dashboard.jobs.aiAnalysis.toastAiNotConfigured'))) {
      toast.add({
        type: 'warning',
        title: t('dashboard.jobs.aiAnalysis.toastAiNotConfigured'),
        message: t('dashboard.jobs.aiAnalysis.toastAiSetupBody'),
        link: { label: t('dashboard.jobs.aiAnalysis.goToAiSettings'), href: '/dashboard/settings/ai' },
        duration: 10000,
      })
    } else {
      toast.error(t('dashboard.jobs.aiAnalysis.toastCriteriaFailed'), { message: statusMessage })
    }
  } finally {
    isGeneratingCriteria.value = false
  }
}

// ─────────────────────────────────────────────
// Custom criterion form
// ─────────────────────────────────────────────

const showCustomForm = ref(false)
const customCriterionForm = ref({
  key: '',
  name: '',
  description: '',
  category: 'custom' as ScoringCriterionDraft['category'],
  maxScore: 10,
  weight: 50,
})

function autoGenerateKey(name: string): string {
  return name.toLowerCase().trim()
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, '_')
    .slice(0, 50)
}

function addCustomCriterion() {
  const f = customCriterionForm.value
  if (!f.key || !f.name) return

  const keyExists = scoringCriteria.value.some(c => c.key === f.key)
  if (keyExists) {
    toast.warning(t('dashboard.jobs.aiAnalysis.toastDuplicate'), `A criterion with key "${f.key}" already exists.`)
    return
  }

  scoringCriteria.value.push({
    key: f.key,
    name: f.name,
    description: f.description,
    category: f.category,
    maxScore: f.maxScore,
    weight: f.weight,
  })
  customCriterionForm.value = { key: '', name: '', description: '', category: 'custom', maxScore: 10, weight: 50 }
  showCustomForm.value = false
}

function removeCriterion(key: string) {
  scoringCriteria.value = scoringCriteria.value.filter(c => c.key !== key)
}

// ─────────────────────────────────────────────
// Save criteria (POST replaces all)
// ─────────────────────────────────────────────

const isSaving = ref(false)

async function saveCriteria() {
  isSaving.value = true
  try {
    await $fetch(`/api/jobs/${jobId}/criteria`, {
      method: 'POST',
      body: {
        criteria: scoringCriteria.value.map((c, i) => ({
          key: c.key,
          name: c.name,
          description: c.description || undefined,
          category: c.category,
          maxScore: c.maxScore,
          weight: c.weight,
          displayOrder: i,
        })),
      },
    })
    savedSnapshot.value = serializeCriteria(scoringCriteria.value)
    track('scoring_criteria_saved', { job_id: jobId, criteria_count: scoringCriteria.value.length })
    toast.success(t('dashboard.jobs.aiAnalysis.toastCriteriaSaved'), `${scoringCriteria.value.length} scoring criteria updated.`)
    await refreshCriteria()
  } catch (err: any) {
    toast.error(t('dashboard.jobs.aiAnalysis.toastCriteriaSaveFailed'), { message: err?.data?.statusMessage })
  } finally {
    isSaving.value = false
  }
}

function resetCriteria() {
  if (criteriaData.value?.criteria) {
    scoringCriteria.value = criteriaData.value.criteria.map((c: any) => ({
      key: c.key,
      name: c.name,
      description: c.description ?? '',
      category: c.category ?? 'custom',
      maxScore: c.maxScore ?? 10,
      weight: c.weight ?? 50,
    }))
  } else {
    scoringCriteria.value = []
  }
}

const { aiFeature } = useAiFeatures()
</script>

<template>
  <div class="mx-auto max-w-3xl">
    <JobSubNavActions :job-id="jobId" />

    <AiFreeModeNotice v-if="!aiFeature('applicationScoring')" feature="applicationScoring" class="mt-8" />

    <!-- Loading -->
    <div v-else-if="jobFetchStatus === 'pending' || criteriaFetchStatus === 'pending'" class="text-center py-12 text-surface-400">
      {{ $t('dashboard.jobs.aiAnalysis.loading') }}
    </div>

    <!-- Error -->
    <div
      v-else-if="jobError"
      class="rounded-lg border border-danger-200 dark:border-danger-800 bg-danger-50 dark:bg-danger-950 p-4 text-sm text-danger-700 dark:text-danger-400"
    >
      {{ jobError.statusCode === 404 ? $t('dashboard.actions.jobNotFound') : $t('dashboard.actions.jobLoadFailed') }}
      <NuxtLink :to="$localePath('/dashboard')" class="underline ml-1">{{ $t('dashboard.jobs.aiAnalysis.back') }}</NuxtLink>
    </div>

    <template v-else-if="job">
      <!-- Header -->

      <!-- Empty state: mode selection -->
      <div v-if="scoringCriteria.length === 0" class="space-y-6">
        <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
          <!-- Pre-made templates -->
          <button
            type="button"
            class="relative flex flex-col items-start gap-3 p-5 rounded-xl border-2 text-left transition-all hover:shadow-md border-surface-200 dark:border-surface-800 hover:border-surface-300 dark:hover:border-surface-700"
            @click="selectedTemplate = 'standard'"
          >
            <div class="inline-flex items-center justify-center size-10 rounded-lg bg-brand-100 dark:bg-brand-900/50">
              <Brain class="size-5 text-brand-600 dark:text-brand-400" />
            </div>
            <div>
              <span class="block text-sm font-semibold text-surface-900 dark:text-surface-100">{{ $t('dashboard.jobs.aiAnalysis.premadeTemplates') }}</span>
              <span class="text-xs text-surface-500 dark:text-surface-400 mt-1 block leading-relaxed">
                {{ $t('dashboard.jobs.aiAnalysis.premadeTemplatesBody') }}
              </span>
            </div>
          </button>

          <!-- AI from job description -->
          <button
            type="button"
            class="relative flex flex-col items-start gap-3 p-5 rounded-xl border-2 text-left transition-all hover:shadow-md border-surface-200 dark:border-surface-800 hover:border-surface-300 dark:hover:border-surface-700"
            @click="generateAiCriteria()"
          >
            <div class="inline-flex items-center justify-center size-10 rounded-lg bg-purple-100 dark:bg-purple-900/50">
              <Sparkles class="size-5 text-purple-600 dark:text-purple-400" />
            </div>
            <div>
              <span class="block text-sm font-semibold text-surface-900 dark:text-surface-100">{{ $t('dashboard.jobs.aiAnalysis.generateFromDescription') }}</span>
              <span class="text-xs text-surface-500 dark:text-surface-400 mt-1 block leading-relaxed">
                {{ $t('dashboard.jobs.aiAnalysis.generateFromDescriptionBody') }}
              </span>
            </div>
            <span v-if="isGeneratingCriteria" class="absolute top-3 right-3">
              <Loader2 class="size-4 text-purple-600 animate-spin" />
            </span>
          </button>

          <!-- Custom criteria -->
          <button
            type="button"
            class="relative flex flex-col items-start gap-3 p-5 rounded-xl border-2 text-left transition-all hover:shadow-md border-surface-200 dark:border-surface-800 hover:border-surface-300 dark:hover:border-surface-700"
            @click="showCustomForm = true"
          >
            <div class="inline-flex items-center justify-center size-10 rounded-lg bg-emerald-100 dark:bg-emerald-900/50">
              <SlidersHorizontal class="size-5 text-emerald-600 dark:text-emerald-400" />
            </div>
            <div>
              <span class="block text-sm font-semibold text-surface-900 dark:text-surface-100">{{ $t('dashboard.jobs.aiAnalysis.writeYourOwn') }}</span>
              <span class="text-xs text-surface-500 dark:text-surface-400 mt-1 block leading-relaxed">
                {{ $t('dashboard.jobs.aiAnalysis.writeYourOwnBody') }}
              </span>
            </div>
          </button>
        </div>

        <!-- Pre-made template selector -->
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
            @click="selectedTemplate = tmpl.key; loadTemplate(tmpl.key)"
          >
            <span class="block text-sm font-medium text-surface-900 dark:text-surface-100">{{ tmpl.label }}</span>
            <span class="text-xs text-surface-500">{{ tmpl.desc }}</span>
          </button>
        </div>

        <!-- No criteria hint -->
        <div class="text-center py-4 text-sm text-surface-400">
          <p>{{ $t('dashboard.jobs.aiAnalysis.noCriteria') }}</p>
        </div>
      </div>

      <!-- Criteria list -->
      <div v-if="scoringCriteria.length > 0" class="space-y-4">
        <div class="flex items-center justify-between">
          <h3 class="text-sm font-semibold text-surface-800 dark:text-surface-200">
            {{ scoringCriteria.length }} {{ scoringCriteria.length === 1 ? 'criterion' : 'criteria' }} configured
          </h3>
          <div class="flex items-center gap-2">
            <button
              v-if="hasUnsavedChanges"
              type="button"
              class="inline-flex items-center gap-1.5 text-xs text-surface-500 hover:text-surface-700 dark:hover:text-surface-300"
              @click="resetCriteria"
            >
              <RotateCcw class="size-3" />
              {{ $t('dashboard.jobs.aiAnalysis.reset') }}
            </button>
            <button
              type="button"
              class="text-xs text-danger-600 dark:text-danger-400 hover:underline"
              @click="scoringCriteria = []"
            >
              {{ $t('dashboard.jobs.aiAnalysis.clearAll') }}
            </button>
          </div>
        </div>

        <div class="space-y-3">
          <div
            v-for="criterion in scoringCriteria"
            :key="criterion.key"
            class="card p-4 transition-all hover:shadow-sm"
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
                :title="$t('dashboard.jobs.aiAnalysis.remove')"
                @click="removeCriterion(criterion.key)"
              >
                <Trash2 class="size-4" />
              </button>
            </div>

            <!-- Weight slider -->
            <div class="flex items-center gap-4">
              <label class="text-xs font-medium text-surface-500 dark:text-surface-400 shrink-0 w-12">{{ $t('dashboard.jobs.aiAnalysis.weight') }}</label>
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
              <span>Max score: {{ criterion.maxScore }}</span>
              <span>{{ $t('dashboard.jobs.aiAnalysis.keyLabel') }} <code class="rounded bg-surface-100 dark:bg-surface-800 px-1 py-0.5 font-mono text-3xs">{{ criterion.key }}</code></span>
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
          {{ $t('dashboard.jobs.aiAnalysis.addCriterion') }}
        </button>

        <!-- Save / Reset bar -->
        <div class="flex items-center gap-3 pt-4 border-t border-surface-200 dark:border-surface-800">
          <button
            type="button"
            :disabled="isSaving || !hasUnsavedChanges"
            class="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50 transition-colors"
            @click="saveCriteria"
          >
            <Loader2 v-if="isSaving" class="size-4 animate-spin" />
            <Save v-else class="size-4" />
            {{ $t('dashboard.jobs.aiAnalysis.saveCriteria') }}
          </button>
          <span v-if="hasUnsavedChanges" class="text-xs text-amber-600 dark:text-amber-400">{{ $t('dashboard.jobs.aiAnalysis.unsavedChanges') }}</span>
        </div>
      </div>

      <!-- Custom criterion form -->
      <div v-if="showCustomForm" class="card p-6 space-y-4 mt-6">
        <h2 class="text-base font-semibold text-surface-900 dark:text-surface-100 mb-5">{{ $t('dashboard.jobs.aiAnalysis.addCustomCriterion') }}</h2>
        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label class="block text-xs font-medium text-surface-700 dark:text-surface-300 mb-1">{{ $t('dashboard.jobs.aiAnalysis.criterionName') }}</label>
            <input
              v-model="customCriterionForm.name"
              @input="customCriterionForm.key = autoGenerateKey(customCriterionForm.name)"
              type="text"
              :placeholder="$t('dashboard.jobs.aiAnalysis.phCriterionName')"
              class="w-full rounded-lg border border-surface-300 dark:border-surface-700 px-3 py-2 text-sm bg-white dark:bg-surface-800 text-surface-900 dark:text-surface-100 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
            />
          </div>
          <div>
            <label class="block text-xs font-medium text-surface-700 dark:text-surface-300 mb-1">{{ $t('dashboard.jobs.aiAnalysis.criterionCategory') }}</label>
            <select
              v-model="customCriterionForm.category"
              class="w-full rounded-lg border border-surface-300 dark:border-surface-700 px-3 py-2 text-sm bg-white dark:bg-surface-800 text-surface-900 dark:text-surface-100 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
            >
              <option v-for="(label, key) in categoryLabels" :key="key" :value="key">{{ label }}</option>
            </select>
          </div>
        </div>
        <div>
          <label class="block text-xs font-medium text-surface-700 dark:text-surface-300 mb-1">{{ $t('dashboard.jobs.aiAnalysis.criterionDescription') }}</label>
          <textarea
            v-model="customCriterionForm.description"
            rows="2"
            :placeholder="$t('dashboard.jobs.aiAnalysis.phCriterionDescription')"
            class="w-full rounded-lg border border-surface-300 dark:border-surface-700 px-3 py-2 text-sm bg-white dark:bg-surface-800 text-surface-900 dark:text-surface-100 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
          />
        </div>
        <div class="grid grid-cols-2 gap-4">
          <div>
            <label class="block text-xs font-medium text-surface-700 dark:text-surface-300 mb-1">{{ $t('dashboard.jobs.aiAnalysis.criterionMaxScore') }}</label>
            <input
              v-model.number="customCriterionForm.maxScore"
              type="number"
              min="1"
              max="100"
              class="w-full rounded-lg border border-surface-300 dark:border-surface-700 px-3 py-2 text-sm bg-white dark:bg-surface-800 text-surface-900 dark:text-surface-100 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
            />
          </div>
          <div>
            <label class="block text-xs font-medium text-surface-700 dark:text-surface-300 mb-1">{{ $t('dashboard.jobs.aiAnalysis.criterionWeight') }}</label>
            <input
              v-model.number="customCriterionForm.weight"
              type="number"
              min="0"
              max="100"
              class="w-full rounded-lg border border-surface-300 dark:border-surface-700 px-3 py-2 text-sm bg-white dark:bg-surface-800 text-surface-900 dark:text-surface-100 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
            />
          </div>
        </div>
        <div class="flex items-center gap-3 pt-2">
          <button
            type="button"
            :disabled="!customCriterionForm.name"
            class="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50 transition-colors"
            @click="addCustomCriterion"
          >
            {{ $t('dashboard.jobs.aiAnalysis.addCriterion') }}
          </button>
          <button
            type="button"
            class="btn btn-secondary inline-flex items-center gap-1.5"
            @click="showCustomForm = false"
          >
            {{ $t('dashboard.jobs.aiAnalysis.cancel') }}
          </button>
        </div>
      </div>

      <!-- Analysis data sources -->
      <div class="card p-6 mt-6">
        <div class="flex items-start justify-between gap-3 mb-4">
          <div>
            <h3 class="text-sm font-semibold text-surface-900 dark:text-surface-100">{{ $t('dashboard.jobs.aiAnalysis.contextTitle') }}</h3>
            <p class="text-xs text-surface-400 dark:text-surface-500 mt-0.5">
              {{ $t('dashboard.jobs.aiAnalysis.contextBody') }}
            </p>
          </div>
          <Loader2 v-if="isSavingContext" class="size-4 text-surface-400 animate-spin shrink-0 mt-0.5" />
        </div>

        <div class="space-y-2">
          <!-- Resume — always included -->
          <div class="flex items-start gap-3 rounded-lg border border-surface-200 dark:border-surface-800 bg-surface-50/60 dark:bg-surface-800/30 px-3 py-2.5">
            <input
              type="checkbox"
              checked
              disabled
              class="mt-0.5 size-4 rounded border-surface-300 dark:border-surface-600 text-brand-600"
            />
            <div class="flex-1 min-w-0">
              <div class="flex items-center gap-1.5 text-sm font-medium text-surface-900 dark:text-surface-100">
                <FileText class="size-3.5 text-surface-400" />
                {{ $t('dashboard.jobs.aiAnalysis.resume') }}
                <span class="text-3xs font-medium text-surface-400 uppercase tracking-wide">{{ $t('dashboard.jobs.aiAnalysis.alwaysIncluded') }}</span>
              </div>
              <p class="text-xs text-surface-400 dark:text-surface-500 mt-0.5">
                {{ $t('dashboard.jobs.aiAnalysis.resumeHint') }}
              </p>
            </div>
          </div>

          <!-- Toggleable sources -->
          <label
            v-for="src in contextSources"
            :key="src.key"
            class="flex items-start gap-3 rounded-lg border border-surface-200 dark:border-surface-800 px-3 py-2.5 cursor-pointer hover:border-brand-300 dark:hover:border-brand-700 transition-colors"
          >
            <input
              v-model="analysisContext[src.key]"
              type="checkbox"
              class="mt-0.5 size-4 rounded border-surface-300 dark:border-surface-600 text-brand-600 focus:ring-brand-500"
              @change="saveAnalysisContext"
            />
            <div class="flex-1 min-w-0">
              <div class="flex items-center gap-1.5 text-sm font-medium text-surface-900 dark:text-surface-100">
                <component :is="src.icon" class="size-3.5 text-surface-400" />
                {{ src.label }}
              </div>
              <p class="text-xs text-surface-400 dark:text-surface-500 mt-0.5">{{ src.description }}</p>
            </div>
          </label>
        </div>
      </div>

      <!-- Auto-score toggle -->
      <div class="card p-6 mt-6">
        <label class="flex items-start gap-3 cursor-pointer">
          <input
            v-model="autoScoreOnApply"
            type="checkbox"
            class="size-4 rounded border-surface-300 dark:border-surface-600 text-brand-600 focus:ring-brand-500"
            @change="toggleAutoScore"
          />
          <div>
            <span class="text-sm font-medium text-surface-900 dark:text-surface-100">{{ $t('dashboard.jobs.aiAnalysis.autoScore') }}</span>
            <p class="text-xs text-surface-400 dark:text-surface-500">
              {{ $t('dashboard.jobs.aiAnalysis.autoScoreBody') }}
            </p>
          </div>
        </label>
      </div>
    </template>
  </div>
</template>
