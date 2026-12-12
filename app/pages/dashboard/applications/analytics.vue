<script setup lang="ts">
import {
  ArrowLeft, AlertCircle, BarChart3,
  Brain, Briefcase, Inbox, LayoutList, Sparkles, Trophy,
} from 'lucide-vue-next'
import { stageClasses } from '~~/shared/pipeline-stages'
import type { BreakdownRow } from '~/components/AnalyticsBreakdownCard.vue'
import {
  DEFAULT_ANALYTICS_RANGE,
  percentChange,
  type AnalyticsRange,
  type ApplicationAnalytics,
} from '~~/shared/application-analytics'

definePageMeta({
  layout: 'dashboard',
  middleware: ['auth', 'require-org'],
})

const { t } = useI18n()

useSeoMeta({
  title: () => t('dashboard.applications.analytics.seoTitle'),
  description: () => t('dashboard.applications.analytics.seoDescription'),
})

const localePath = useLocalePath()
const { track } = useTrack()

onMounted(() => track('applications_analytics_viewed'))

// ─────────────────────────────────────────────
// Data
// ─────────────────────────────────────────────

// One filter row scopes every chart on the page, so the range lives here rather
// than on any individual card.
const range = ref<AnalyticsRange>(DEFAULT_ANALYTICS_RANGE)

const { data, status, error, refresh } = useFetch<ApplicationAnalytics>('/api/applications/analytics', {
  key: 'applications-analytics',
  headers: useRequestHeaders(['cookie']),
  query: { range },
})

watch(range, next => track('applications_analytics_range_changed', { range: next }))

/** First load only. A range change keeps the previous render, dimmed. */
const isInitialLoad = computed(() => status.value === 'pending' && !data.value)
const isRefetching = computed(() => status.value === 'pending' && !!data.value)

const totals = computed(() => data.value?.totals)
const hasAnyApplications = computed(() => (totals.value?.allTime ?? 0) > 0)

const receivedChange = computed(() => {
  const current = totals.value
  if (!current || current.previous == null) return null
  return percentChange(current.received, current.previous)
})

// ─────────────────────────────────────────────
// Breakdowns
// ─────────────────────────────────────────────

const byStage = computed<BreakdownRow[]>(() => (data.value?.byStage ?? []).map(stage => ({
  key: stage.key,
  label: stage.name,
  count: stage.count,
  color: stageClasses(stage).dot,
  to: localePath({ path: '/dashboard/applications', query: { status: stage.key } }),
})))
const stageTotal = computed(() => byStage.value.reduce((sum, s) => sum + s.count, 0))

const byJob = computed<BreakdownRow[]>(() => (data.value?.byJob ?? []).map(jobRow => ({
  key: jobRow.id,
  label: jobRow.title,
  count: jobRow.count,
  to: localePath(`/dashboard/jobs/${jobRow.id}/candidates`),
})))

/**
 * Score bands, ordered high → low with "not scored" last. The fills are one
 * hue stepped light-to-dark (the band is ordinal, not nominal); "not scored"
 * is grey because it is an absence, not the bottom of the scale.
 */
const scoreBands = computed(() => {
  const counts = data.value?.byScore
  if (!counts) return []
  return [
    { key: 'high', count: counts.high, fill: 'bg-brand-600 dark:bg-brand-400', dot: 'bg-brand-600 dark:bg-brand-400' },
    { key: 'medium', count: counts.medium, fill: 'bg-brand-400 dark:bg-brand-600', dot: 'bg-brand-400 dark:bg-brand-600' },
    { key: 'low', count: counts.low, fill: 'bg-brand-200 dark:bg-brand-800', dot: 'bg-brand-200 dark:bg-brand-800' },
    { key: 'none', count: counts.none, fill: 'bg-surface-200 dark:bg-surface-700', dot: 'bg-surface-200 dark:bg-surface-700' },
  ]
})
const scoreTotal = computed(() => scoreBands.value.reduce((sum, b) => sum + b.count, 0))

function percentOf(value: number, total: number): number {
  return total > 0 ? Math.round((value / total) * 100) : 0
}
</script>
<template>
  <div class="mx-auto max-w-6xl">
    <!-- ─── Header ─── -->
    <div class="mb-6">
      <NuxtLink
        :to="localePath('/dashboard/applications')"
        class="inline-flex items-center gap-1.5 text-xs font-medium text-surface-500 dark:text-surface-400 hover:text-surface-800 dark:hover:text-surface-200 transition-colors"
      >
        <ArrowLeft class="size-3.5" />
        {{ $t('dashboard.applications.analytics.backToList') }}
      </NuxtLink>
      <h1 class="mt-2 text-2xl font-bold tracking-tight text-surface-900 dark:text-surface-50">
        {{ $t('dashboard.applications.analytics.title') }}
      </h1>
      <p class="mt-1 text-sm text-surface-500 dark:text-surface-400">
        {{ $t('dashboard.applications.analytics.subtitle') }}
      </p>
    </div>

    <!-- ─── Loading skeleton (first load only) ─── -->
    <div v-if="isInitialLoad">
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-6">
        <div v-for="i in 4" :key="i" class="rounded-2xl border border-surface-200 dark:border-surface-800 bg-white dark:bg-surface-900 p-6 animate-pulse">
          <div class="h-9 w-14 bg-surface-200 dark:bg-surface-700 rounded mb-4" />
          <div class="h-3 w-20 bg-surface-200 dark:bg-surface-700 rounded" />
        </div>
      </div>
      <div class="rounded-2xl border border-surface-200 dark:border-surface-800 bg-white dark:bg-surface-900 p-6 animate-pulse mb-6">
        <div class="h-5 w-40 bg-surface-200 dark:bg-surface-700 rounded mb-6" />
        <div class="h-48 bg-surface-100 dark:bg-surface-800 rounded-xl" />
      </div>
    </div>

    <!-- ─── Error ─── -->
    <div
      v-else-if="error"
      class="rounded-2xl border border-danger-200 dark:border-danger-900 bg-danger-50 dark:bg-danger-950/60 p-5 text-sm text-danger-700 dark:text-danger-400 flex items-center gap-3"
    >
      <AlertCircle class="size-5 shrink-0" />
      <span>{{ $t('dashboard.applications.analytics.loadError') }}</span>
      <button class="underline ml-auto font-medium" @click="refresh()">
        {{ $t('dashboard.applications.analytics.retry') }}
      </button>
    </div>

    <template v-else>
      <!-- ─── Filter row: scopes every card below ─── -->
      <AnalyticsRangePicker v-model="range" :show-comparison="data?.range !== 'all'" class="mb-6" />

      <!-- ─── Nothing to report yet ─── -->
      <div
        v-if="!hasAnyApplications"
        class="rounded-2xl border border-surface-200 dark:border-surface-800 bg-white dark:bg-surface-900 px-6 py-16 text-center"
      >
        <div class="mx-auto mb-4 flex items-center justify-center size-12 rounded-2xl bg-surface-100 dark:bg-surface-800">
          <BarChart3 class="size-5 text-surface-400 dark:text-surface-500" />
        </div>
        <p class="text-sm font-medium text-surface-700 dark:text-surface-200 mb-1">
          {{ $t('dashboard.applications.analytics.emptyTitle') }}
        </p>
        <p class="text-xs text-surface-500 dark:text-surface-400 max-w-sm mx-auto">
          {{ $t('dashboard.applications.analytics.emptyBody') }}
        </p>
      </div>

      <!-- Refetching holds the previous render, dimmed: no skeleton flash, no layout jump. -->
      <div v-else class="transition-opacity duration-200" :class="isRefetching ? 'opacity-60' : 'opacity-100'">
        <!-- ─── Stat tiles ─── -->
        <div class="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-6">
          <AnalyticsStatTile
            :value="totals?.received ?? 0"
            :label="$t('dashboard.applications.analytics.received')"
            :hint="totals?.previous == null
              ? $t('dashboard.applications.analytics.allTimeCount', { count: totals?.allTime ?? 0 })
              : $t('dashboard.applications.analytics.previousCount', { count: totals.previous })"
            :icon="Inbox"
            :delta="receivedChange"
          />
          <!-- Links to the same rows the list calls "not viewed by me" -->
          <AnalyticsStatTile
            :value="totals?.toReview ?? 0"
            :label="$t('dashboard.applications.analytics.toReview')"
            :hint="$t('dashboard.applications.analytics.toReviewHint')"
            :icon="LayoutList"
            tone="warning"
            highlight
            :to="localePath({ path: '/dashboard/applications', query: { viewed: 'unviewed' } })"
          />
          <AnalyticsStatTile
            :value="totals?.hired ?? 0"
            :label="$t('dashboard.applications.analytics.hired')"
            :hint="$t('dashboard.applications.analytics.hiredHint', { percent: percentOf(totals?.hired ?? 0, totals?.received ?? 0) })"
            :icon="Trophy"
            tone="success"
          />
          <AnalyticsStatTile
            :value="totals?.averageScore ?? '—'"
            :label="$t('dashboard.applications.analytics.averageScore')"
            :hint="totals?.averageScore == null
              ? $t('dashboard.applications.analytics.notScoredYet')
              : $t('dashboard.applications.analytics.scoredCount', { count: totals.scored })"
            :icon="Brain"
            tone="accent"
          />
        </div>

        <!-- ─── Trend ─── -->
        <AnalyticsTrendCard
          :buckets="data?.trend ?? []"
          :unit="data?.unit ?? 'day'"
          :title="$t(`dashboard.applications.analytics.trendTitle.${data?.unit ?? 'day'}`)"
          :count-label="$t('dashboard.applications.analytics.tableCount')"
          class="mb-6"
        />

        <!-- ─── Breakdowns ─── -->
        <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <AnalyticsBreakdownCard
            :title="$t('dashboard.applications.analytics.byStage')"
            :icon="LayoutList"
            :rows="byStage"
            :total="stageTotal"
            :empty-label="$t('dashboard.applications.analytics.noneInRange')"
          />
          <AnalyticsBreakdownCard
            :title="$t('dashboard.applications.analytics.byJob')"
            :icon="Briefcase"
            :rows="byJob"
            :note="$t('dashboard.applications.analytics.topJobs')"
            :empty-label="$t('dashboard.applications.analytics.noneInRange')"
          />
        </div>

        <!-- ─── Score bands ─── -->
        <AnalyticsCard :title="$t('dashboard.applications.analytics.byScore')" :icon="Sparkles" class="mt-6">
          <div class="px-6 py-5">
            <!-- One stacked bar: the 2px gaps are surface, not strokes. -->
            <div class="flex h-3 gap-[2px] mb-4">
              <div
                v-for="band in scoreBands.filter(b => b.count > 0)"
                :key="band.key"
                class="rounded-full first:rounded-l-full last:rounded-r-full"
                :class="band.fill"
                :style="{ flexGrow: band.count, flexBasis: 0 }"
              />
            </div>
            <!-- Legend doubles as the table view: every band's count and share is text. -->
            <dl class="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div v-for="band in scoreBands" :key="band.key" class="flex items-start gap-2">
                <span class="size-2.5 rounded-full mt-1 shrink-0" :class="band.dot" />
                <div class="min-w-0">
                  <dt class="text-xs font-medium text-surface-600 dark:text-surface-300 truncate">
                    {{ $t(`dashboard.applications.analytics.score.${band.key}`) }}
                  </dt>
                  <dd class="text-sm font-bold text-surface-900 dark:text-surface-100 tabular-nums">
                    {{ band.count }}
                    <span class="text-xs font-normal text-surface-400">({{ percentOf(band.count, scoreTotal) }}%)</span>
                  </dd>
                </div>
              </div>
            </dl>
          </div>
        </AnalyticsCard>
      </div>
    </template>
  </div>
</template>
