<script setup lang="ts">
/**
 * The insights panel above the candidates list: the same four tiles, trend
 * chart and breakdown cards the applications analytics page draws, pointed at
 * the candidate file instead.
 *
 * It sits above a table that is the real reason anyone opens this page, so it
 * fetches lazily and holds its previous render while refetching — the list must
 * never jump because a chart changed size.
 */
import { Briefcase, ShieldCheck, UserPlus, Users, FileText, AlertCircle } from 'lucide-vue-next'
import type { BreakdownRow } from '~/components/AnalyticsBreakdownCard.vue'
import { DEFAULT_ANALYTICS_RANGE, percentChange, type AnalyticsRange } from '~~/shared/application-analytics'
import type { CandidateAnalytics } from '~~/shared/candidate-analytics'

const localePath = useLocalePath()

// One picker scopes every card in the panel.
const range = ref<AnalyticsRange>(DEFAULT_ANALYTICS_RANGE)

const { data, status, error, refresh } = useFetch<CandidateAnalytics>('/api/candidates/analytics', {
  key: 'candidates-analytics',
  headers: useRequestHeaders(['cookie']),
  query: { range },
  lazy: true,
})

const isInitialLoad = computed(() => status.value === 'pending' && !data.value)
const isRefetching = computed(() => status.value === 'pending' && !!data.value)

const totals = computed(() => data.value?.totals)

const addedChange = computed(() => {
  const current = totals.value
  if (!current || current.previous == null) return null
  return percentChange(current.added, current.previous)
})

function shareOfAdded(value: number): number {
  const added = totals.value?.added ?? 0
  return added > 0 ? Math.round((value / added) * 100) : 0
}

const byJob = computed<BreakdownRow[]>(() => (data.value?.byJob ?? []).map(row => ({
  key: row.id,
  label: row.title,
  count: row.count,
  to: localePath(`/dashboard/jobs/${row.id}/candidates`),
})))

/**
 * Consent, strongest to weakest. Green for live consent, amber for lapsed
 * (something to act on), grey for never asked — an absence, not a failure.
 */
const TALENT_BANK_COLORS = {
  active: 'bg-success-500 dark:bg-success-400',
  expired: 'bg-warning-500 dark:bg-warning-400',
  never: 'bg-surface-300 dark:bg-surface-600',
} as const

const { t } = useI18n()

const byTalentBank = computed<BreakdownRow[]>(() => (data.value?.byTalentBank ?? []).map(row => ({
  key: row.status,
  label: t(`dashboard.candidates.analytics.talentBankStatus.${row.status}`),
  count: row.count,
  color: TALENT_BANK_COLORS[row.status],
  to: row.status === 'active'
    ? localePath({ path: '/dashboard/candidates', query: { talentBank: 'true' } })
    : undefined,
})))
</script>

<template>
  <section class="mb-4">
    <AnalyticsRangePicker v-model="range" :show-comparison="data?.range !== 'all'" class="mb-4" />

    <div v-if="isInitialLoad" class="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
      <div v-for="i in 4" :key="i" class="rounded-2xl border border-surface-200 dark:border-surface-800 bg-white dark:bg-surface-900 p-6 animate-pulse">
        <div class="h-9 w-14 bg-surface-200 dark:bg-surface-700 rounded mb-4" />
        <div class="h-3 w-20 bg-surface-200 dark:bg-surface-700 rounded" />
      </div>
    </div>

    <div
      v-else-if="error"
      class="rounded-2xl border border-danger-200 dark:border-danger-900 bg-danger-50 dark:bg-danger-950/60 p-4 text-sm text-danger-700 dark:text-danger-400 flex items-center gap-3"
    >
      <AlertCircle class="size-5 shrink-0" />
      <span>{{ $t('dashboard.candidates.analytics.loadError') }}</span>
      <button class="underline ml-auto font-medium" @click="refresh()">
        {{ $t('dashboard.candidates.analytics.retry') }}
      </button>
    </div>

    <!-- Refetching holds the previous render, dimmed: no skeleton flash, no layout jump. -->
    <div v-else class="transition-opacity duration-200" :class="isRefetching ? 'opacity-60' : 'opacity-100'">
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-4">
        <AnalyticsStatTile
          :value="totals?.added ?? 0"
          :label="$t('dashboard.candidates.analytics.added')"
          :hint="totals?.previous == null
            ? $t('dashboard.candidates.analytics.allTimeCount', { count: totals?.allTime ?? 0 })
            : $t('dashboard.candidates.analytics.previousCount', { count: totals.previous })"
          :icon="UserPlus"
          :delta="addedChange"
        />
        <AnalyticsStatTile
          :value="totals?.talentBank ?? 0"
          :label="$t('dashboard.candidates.analytics.talentBank')"
          :hint="$t('dashboard.candidates.analytics.talentBankHint', { percent: shareOfAdded(totals?.talentBank ?? 0) })"
          :icon="ShieldCheck"
          tone="success"
          :to="localePath({ path: '/dashboard/candidates', query: { talentBank: 'true' } })"
        />
        <AnalyticsStatTile
          :value="totals?.withApplications ?? 0"
          :label="$t('dashboard.candidates.analytics.withApplications')"
          :hint="$t('dashboard.candidates.analytics.withApplicationsHint', { percent: shareOfAdded(totals?.withApplications ?? 0) })"
          :icon="FileText"
          tone="accent"
        />
        <AnalyticsStatTile
          :value="totals?.averageApplications ?? '—'"
          :label="$t('dashboard.candidates.analytics.averageApplications')"
          :hint="totals?.averageApplications == null
            ? $t('dashboard.candidates.analytics.noApplications')
            : $t('dashboard.candidates.analytics.averageApplicationsHint')"
          :icon="Users"
          tone="warning"
        />
      </div>

      <AnalyticsTrendCard
        :buckets="data?.trend ?? []"
        :unit="data?.unit ?? 'day'"
        :title="$t(`dashboard.candidates.analytics.trendTitle.${data?.unit ?? 'day'}`)"
        :count-label="$t('dashboard.candidates.analytics.tableCount')"
        class="mb-4"
      />

      <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <AnalyticsBreakdownCard
          :title="$t('dashboard.candidates.analytics.byJob')"
          :icon="Briefcase"
          :rows="byJob"
          :note="$t('dashboard.candidates.analytics.topJobs')"
          :empty-label="$t('dashboard.candidates.analytics.noneInRange')"
        />
        <AnalyticsBreakdownCard
          :title="$t('dashboard.candidates.analytics.byTalentBank')"
          :icon="ShieldCheck"
          :rows="byTalentBank"
          :total="totals?.added ?? 0"
          :empty-label="$t('dashboard.candidates.analytics.noneInRange')"
        />
      </div>
    </div>
  </section>
</template>
