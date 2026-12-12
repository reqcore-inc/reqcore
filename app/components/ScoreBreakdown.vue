<script setup lang="ts">
import { Brain, Sparkles, AlertTriangle, ChevronDown, ChevronsDownUp, ChevronsUpDown, Loader2, RefreshCw } from 'lucide-vue-next'

const { t } = useI18n()

interface AiConfigOption {
  id: string
  name: string
  provider: string
  model: string
  isDefaultAnalysis: boolean
  hasApiKey: boolean
}

const props = withDefaults(defineProps<{
  applicationId: string
  // The dedicated AI Analysis tab is the one place the breakdown is the whole
  // point of the view, so it opens expanded there and collapsed everywhere else.
  startExpanded?: boolean
}>(), {
  startExpanded: false,
})

const emit = defineEmits<{
  (e: 'scored'): void
}>()

const { track } = useTrack()
const isAnalyzing = ref(false)
const analyzeError = ref<string | null>(null)
const parseFailedDocId = ref<string | null>(null)
const isRetryingParse = ref(false)
const expandedCriteria = ref<string[]>([])
const isExpanded = ref(props.startExpanded)

const { data: scoreData, status, refresh } = useFetch(
  () => `/api/applications/${props.applicationId}/scores`,
  {
    key: computed(() => `scores-${props.applicationId}`),
    headers: useRequestHeaders(['cookie']),
    watch: [() => props.applicationId],
  },
)

// Available AI configurations the user can pick from for this analysis run.
// `selectedAiConfigId === null` means "use the org's default analysis config".
const { data: aiConfigsData } = useFetch<AiConfigOption[]>('/api/ai-config', {
  key: 'ai-configs-analysis-picker',
  headers: useRequestHeaders(['cookie']),
  default: () => [],
})
const aiConfigOptions = computed<AiConfigOption[]>(() =>
  (aiConfigsData.value ?? []).filter((c) => c.hasApiKey),
)
const defaultAnalysisConfig = computed(() =>
  aiConfigOptions.value.find((c) => c.isDefaultAnalysis) ?? null,
)
const selectedAiConfigId = ref<string | null>(null)

// Cache last successful data so switching candidates doesn't flash "Loading scores…"
const cachedScoreData = ref(scoreData.value)
watch(scoreData, (val) => {
  if (val) cachedScoreData.value = val
})

// The component is reused across candidates. Open/closed state is a reading
// preference, not candidate data, so it carries over while sifting through the
// pipeline — criteria keys are per-job, so the same rows stay open too. Only the
// state that actually belongs to the previous candidate gets cleared.
watch(() => props.applicationId, () => {
  analyzeError.value = null
  parseFailedDocId.value = null
})

const resolvedScoreData = computed(() => scoreData.value ?? cachedScoreData.value)
const hasScores = computed(() => (resolvedScoreData.value?.scores?.length ?? 0) > 0)
const criterionCount = computed(() => resolvedScoreData.value?.scores?.length ?? 0)

// The application's own score is the composite of record — an analysis run is
// not the only thing that writes it. Sample applicants on a test job ship with
// scores already written and no run behind them, so reading the composite off
// `latestRun` alone would show a dash next to a full criterion breakdown.
const compositeScore = computed(
  () => resolvedScoreData.value?.compositeScore ?? resolvedScoreData.value?.latestRun?.compositeScore ?? null,
)
const isInitialLoad = computed(() => status.value === 'pending' && !cachedScoreData.value)

function scoreColor(score: number, max: number): string {
  const pct = (score / max) * 100
  if (pct >= 75) return 'text-success-600 dark:text-success-400'
  if (pct >= 40) return 'text-warning-600 dark:text-warning-400'
  return 'text-danger-600 dark:text-danger-400'
}

function barColor(score: number, max: number): string {
  const pct = (score / max) * 100
  if (pct >= 75) return 'bg-success-500'
  if (pct >= 40) return 'bg-warning-500'
  return 'bg-danger-500'
}

function confidenceLabel(confidence: number): string {
  if (confidence >= 80) return 'High'
  if (confidence >= 50) return 'Medium'
  return 'Low'
}

function confidenceColor(confidence: number): string {
  if (confidence >= 80) return 'text-success-600 dark:text-success-400'
  if (confidence >= 50) return 'text-warning-600 dark:text-warning-400'
  return 'text-danger-600 dark:text-danger-400'
}

function isCriterionExpanded(key: string) {
  return expandedCriteria.value.includes(key)
}

function toggleCriterion(key: string) {
  expandedCriteria.value = isCriterionExpanded(key)
    ? expandedCriteria.value.filter((k) => k !== key)
    : [...expandedCriteria.value, key]
}

// Open criteria carry over between candidates, so the list can hold keys this
// candidate doesn't have — compare against the ones actually on screen.
const allCriteriaExpanded = computed(() =>
  criterionCount.value > 0
  && (resolvedScoreData.value?.scores ?? []).every(
    (cs: { criterionKey: string }) => expandedCriteria.value.includes(cs.criterionKey),
  ),
)

function toggleAllCriteria() {
  expandedCriteria.value = allCriteriaExpanded.value
    ? []
    : (resolvedScoreData.value?.scores ?? []).map((cs: { criterionKey: string }) => cs.criterionKey)
}

function toggleExpanded() {
  isExpanded.value = !isExpanded.value
}

async function runAnalysis() {
  isAnalyzing.value = true
  analyzeError.value = null
  parseFailedDocId.value = null
  try {
    await $fetch(`/api/applications/${props.applicationId}/analyze`, {
      method: 'POST',
      headers: useRequestHeaders(['cookie']),
      body: { aiConfigId: selectedAiConfigId.value },
    })
    await refresh()
    track('ai_analysis_run', { application_id: props.applicationId, ai_config_id: selectedAiConfigId.value })
    // A fresh run is worth looking at — open the breakdown once it lands.
    isExpanded.value = true
    emit('scored')
  } catch (err: any) {
    const data = err?.data?.data
    if (data?.code === 'PARSE_FAILED' && data?.documentId) {
      parseFailedDocId.value = data.documentId
    }
    analyzeError.value = err?.data?.statusMessage ?? t('dashboard.scoreBreakdown.errAnalysis')
  } finally {
    isAnalyzing.value = false
  }
}

async function retryParse() {
  if (!parseFailedDocId.value) return
  isRetryingParse.value = true
  analyzeError.value = null
  try {
    await $fetch(`/api/documents/${parseFailedDocId.value}/parse`, {
      method: 'POST',
      headers: useRequestHeaders(['cookie']),
    })
    parseFailedDocId.value = null
    // Automatically re-run analysis after successful parse
    await runAnalysis()
  } catch (err: any) {
    analyzeError.value = err?.data?.statusMessage ?? t('dashboard.scoreBreakdown.errReparse')
    parseFailedDocId.value = null
  } finally {
    isRetryingParse.value = false
  }
}
const { aiFeature } = useAiFeatures()
</script>

<template>
  <!-- AI-Free mode: no scores are produced, so the panel is not shown at all. -->
  <div v-if="aiFeature('applicationScoring')" class="space-y-2">
    <div class="overflow-hidden rounded-xl border border-surface-200/80 bg-white shadow-sm shadow-surface-900/[0.03] dark:border-surface-800/60 dark:bg-surface-900 dark:shadow-none">
      <!-- Summary row: the whole section collapses to this -->
      <div class="flex items-center gap-2 px-3 py-2">
        <button
          type="button"
          class="flex min-w-0 flex-1 items-center gap-2.5 text-left"
          :aria-expanded="isExpanded"
          @click="toggleExpanded"
        >
          <div class="flex size-6 shrink-0 items-center justify-center rounded-lg bg-brand-50 dark:bg-brand-950/40">
            <Brain class="size-3.5 text-brand-600 dark:text-brand-400" />
          </div>
          <h3 class="shrink-0 text-sm font-semibold text-surface-800 dark:text-surface-200">{{ $t('dashboard.scoreBreakdown.title') }}</h3>

          <template v-if="hasScores">
            <span class="shrink-0 text-sm font-bold tabular-nums" :class="scoreColor(compositeScore ?? 0, 100)">
              {{ compositeScore ?? '—' }}<span class="text-2xs font-medium text-surface-400">/100</span>
            </span>
            <div class="hidden h-1.5 w-20 shrink-0 overflow-hidden rounded-full bg-surface-100 dark:bg-surface-800 sm:block">
              <div
                class="h-full rounded-full transition-all"
                :class="barColor(compositeScore ?? 0, 100)"
                :style="{ width: `${compositeScore ?? 0}%` }"
              />
            </div>
            <span class="hidden truncate text-2xs text-surface-400 md:inline">
              {{ criterionCount }} criteria
            </span>
          </template>
          <span v-else-if="isInitialLoad" class="text-xs text-surface-400">{{ $t('dashboard.scoreBreakdown.loading') }}</span>
          <span v-else class="truncate text-xs text-surface-400">{{ $t('dashboard.scoreBreakdown.notRun') }}</span>
        </button>

        <!-- Open every criterion at once instead of clicking through them -->
        <button
          v-if="isExpanded && hasScores"
          type="button"
          class="inline-flex shrink-0 items-center gap-1 rounded-lg px-1.5 py-1 text-2xs font-medium text-surface-500 transition-colors hover:bg-surface-100 hover:text-surface-700 dark:text-surface-400 dark:hover:bg-surface-800 dark:hover:text-surface-200"
          :aria-label="allCriteriaExpanded ? $t('dashboard.scoreBreakdown.collapseAll') : $t('dashboard.scoreBreakdown.expandAll')"
          @click="toggleAllCriteria"
        >
          <component :is="allCriteriaExpanded ? ChevronsDownUp : ChevronsUpDown" class="size-3.5" />
          <span class="hidden sm:inline">{{ allCriteriaExpanded ? $t('dashboard.actions.collapseAll') : $t('dashboard.actions.expandAll') }}</span>
        </button>

        <!-- Model picker only matters once you're actually looking at the section -->
        <select
          v-if="isExpanded && aiConfigOptions.length > 1"
          v-model="selectedAiConfigId"
          :disabled="isAnalyzing"
          class="max-w-[140px] shrink-0 truncate rounded-lg border border-surface-200 bg-white px-2 py-1 text-2xs text-surface-700 focus:outline-none focus:ring-1 focus:ring-brand-500 dark:border-surface-700 dark:bg-surface-800 dark:text-surface-300"
        >
          <option :value="null">Default{{ defaultAnalysisConfig ? ` (${defaultAnalysisConfig.name})` : '' }}</option>
          <option v-for="c in aiConfigOptions" :key="c.id" :value="c.id">{{ c.name }}</option>
        </select>

        <button
          v-if="!hasScores && !isInitialLoad"
          :disabled="isAnalyzing"
          class="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-brand-600 px-2.5 py-1 text-xs font-medium text-white transition-colors hover:bg-brand-700 disabled:opacity-50"
          @click="runAnalysis"
        >
          <Loader2 v-if="isAnalyzing" class="size-3.5 animate-spin" />
          <Sparkles v-else class="size-3.5" />
          {{ isAnalyzing ? $t('dashboard.actions.analyzing') : $t('dashboard.scoreBreakdown.runAnalysis') }}
        </button>
        <button
          v-else-if="hasScores && isExpanded"
          :disabled="isAnalyzing"
          class="shrink-0 text-xs text-brand-600 hover:underline disabled:opacity-50 dark:text-brand-400"
          @click="runAnalysis"
        >
          {{ isAnalyzing ? $t('dashboard.scoreBreakdown.rescoring') : $t('dashboard.scoreBreakdown.rescore') }}
        </button>

        <button
          type="button"
          class="shrink-0 rounded-lg p-1 text-surface-400 transition-colors hover:bg-surface-100 hover:text-surface-600 dark:hover:bg-surface-800 dark:hover:text-surface-300"
          :aria-label="isExpanded ? $t('dashboard.scoreBreakdown.collapse') : $t('dashboard.scoreBreakdown.expand')"
          :aria-expanded="isExpanded"
          @click="toggleExpanded"
        >
          <ChevronDown class="size-4 transition-transform duration-200" :class="{ 'rotate-180': isExpanded }" />
        </button>
      </div>

      <!-- Expanded detail -->
      <div v-if="isExpanded" class="border-t border-surface-200/80 dark:border-surface-800/60">
        <template v-if="hasScores">
          <div
            v-for="cs in resolvedScoreData!.scores"
            :key="cs.criterionKey"
            class="border-b border-surface-100 last:border-b-0 dark:border-surface-800/60"
          >
            <!-- Criterion row -->
            <button
              type="button"
              class="flex w-full items-center gap-2.5 px-3 py-1.5 text-left transition-colors hover:bg-surface-50 dark:hover:bg-surface-800/40"
              :aria-expanded="isCriterionExpanded(cs.criterionKey)"
              @click="toggleCriterion(cs.criterionKey)"
            >
              <span class="min-w-0 flex-1 truncate text-xs font-medium text-surface-700 dark:text-surface-200">
                {{ cs.criterionName ?? cs.criterionKey }}
              </span>
              <span
                v-if="cs.category"
                class="hidden shrink-0 items-center rounded-full bg-surface-50 px-1.5 py-0.5 text-[9px] font-medium text-surface-500 ring-1 ring-inset ring-surface-200 lg:inline-flex dark:bg-surface-800 dark:ring-surface-700"
              >
                {{ cs.category }}
              </span>
              <div class="hidden h-1.5 w-16 shrink-0 overflow-hidden rounded-full bg-surface-100 dark:bg-surface-800 sm:block">
                <div
                  class="h-full rounded-full transition-all"
                  :class="barColor(cs.score, cs.maxScore)"
                  :style="{ width: `${(cs.score / cs.maxScore) * 100}%` }"
                />
              </div>
              <span class="shrink-0 text-xs font-semibold tabular-nums" :class="scoreColor(cs.score, cs.maxScore)">
                {{ cs.score }}/{{ cs.maxScore }}
              </span>
              <ChevronDown
                class="size-3.5 shrink-0 text-surface-400 transition-transform duration-200"
                :class="{ 'rotate-180': isCriterionExpanded(cs.criterionKey) }"
              />
            </button>

            <!-- Criterion detail -->
            <div
              v-if="isCriterionExpanded(cs.criterionKey)"
              class="space-y-2.5 bg-surface-50/70 px-3 pb-3 pt-2.5 dark:bg-surface-950/40"
            >
              <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-2xs text-surface-400">
                <span>
                  {{ $t('dashboard.scoreBreakdown.confidence') }}
                  <span class="font-semibold" :class="confidenceColor(cs.confidence)">
                    {{ confidenceLabel(cs.confidence) }} ({{ cs.confidence }}%)
                  </span>
                </span>
                <span>{{ $t('dashboard.scoreBreakdown.weight') }} {{ cs.weight }}%</span>
              </div>

              <div v-if="cs.evidence">
                <h4 class="mb-0.5 text-3xs font-semibold uppercase tracking-wider text-surface-500 dark:text-surface-400">{{ $t('dashboard.scoreBreakdown.evidence') }}</h4>
                <p class="text-xs leading-relaxed text-surface-600 dark:text-surface-300">{{ cs.evidence }}</p>
              </div>

              <div v-if="cs.strengths?.length">
                <h4 class="mb-0.5 text-3xs font-semibold uppercase tracking-wider text-success-600 dark:text-success-400">{{ $t('dashboard.scoreBreakdown.strengths') }}</h4>
                <ul class="space-y-0.5">
                  <li v-for="s in cs.strengths" :key="s" class="flex items-start gap-1.5 text-xs text-surface-600 dark:text-surface-300">
                    <span class="mt-0.5 shrink-0 text-success-500">✓</span>
                    {{ s }}
                  </li>
                </ul>
              </div>

              <div v-if="cs.gaps?.length">
                <h4 class="mb-0.5 text-3xs font-semibold uppercase tracking-wider text-warning-600 dark:text-warning-400">{{ $t('dashboard.scoreBreakdown.gaps') }}</h4>
                <ul class="space-y-0.5">
                  <li v-for="g in cs.gaps" :key="g" class="flex items-start gap-1.5 text-xs text-surface-600 dark:text-surface-300">
                    <span class="mt-0.5 shrink-0 text-warning-500">△</span>
                    {{ g }}
                  </li>
                </ul>
              </div>
            </div>
          </div>

          <!-- Run metadata -->
          <div
            v-if="resolvedScoreData!.latestRun"
            class="flex flex-wrap gap-x-3 gap-y-0.5 border-t border-surface-100 px-3 py-1.5 text-3xs text-surface-400 dark:border-surface-800/60"
          >
            <span>{{ resolvedScoreData!.latestRun.provider }} · {{ resolvedScoreData!.latestRun.model }}</span>
            <span>{{ new Date(resolvedScoreData!.latestRun.createdAt).toLocaleString() }}</span>
          </div>
        </template>

        <p v-else-if="isInitialLoad" class="px-3 py-3 text-xs text-surface-400">
          {{ $t('dashboard.scoreBreakdown.loading') }}
        </p>
        <p v-else class="px-3 py-3 text-xs leading-relaxed text-surface-500 dark:text-surface-400">
          {{ $t('dashboard.scoreBreakdown.runAnalysisBody') }}
        </p>
      </div>
    </div>

    <!-- Error -->
    <div
      v-if="analyzeError"
      class="flex items-start gap-2 rounded-lg border border-danger-200 bg-danger-50 p-3 text-xs text-danger-700 dark:border-danger-800 dark:bg-danger-950 dark:text-danger-400"
    >
      <AlertTriangle class="mt-0.5 size-4 shrink-0" />
      <div>
        {{ analyzeError }}
        <div class="mt-2 flex items-center gap-2">
          <button
            v-if="parseFailedDocId"
            :disabled="isRetryingParse"
            class="inline-flex items-center gap-1 rounded-md bg-brand-600 px-2 py-1 text-xs font-medium text-white transition-colors hover:bg-brand-700 disabled:opacity-50"
            @click="retryParse"
          >
            <Loader2 v-if="isRetryingParse" class="size-3 animate-spin" />
            <RefreshCw v-else class="size-3" />
            {{ isRetryingParse ? $t('dashboard.scoreBreakdown.reparsing') : $t('dashboard.scoreBreakdown.retryParse') }}
          </button>
          <button class="underline" @click="analyzeError = null; parseFailedDocId = null">{{ $t('dashboard.scoreBreakdown.dismiss') }}</button>
        </div>
      </div>
    </div>
  </div>
</template>
