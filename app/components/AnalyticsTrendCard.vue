<script setup lang="ts">
/**
 * A time series as columns, with a table twin.
 *
 * Every value in the chart is also readable as text: the tooltip enhances the
 * bars, the table replaces them. That is the whole reason the toggle exists —
 * a chart nobody can read with a screen reader is not a chart, it is decoration.
 *
 * The series arrives gap-free (see shared/application-analytics.ts): empty
 * buckets are zeroes, not missing entries, so a quiet week draws as a dip
 * rather than as a shorter chart.
 */
import { BarChart3, Table2 } from 'lucide-vue-next'
import type { AnalyticsBucket, BucketUnit } from '~~/shared/application-analytics'

const props = defineProps<{
  buckets: AnalyticsBucket[]
  unit: BucketUnit
  /** What the columns count, e.g. "Applications per day". */
  title: string
  /** Column header for the count in the table twin, e.g. "Applications". */
  countLabel: string
}>()

const { t, locale } = useI18n()

const showTable = ref(false)

const peak = computed(() => Math.max(0, ...props.buckets.map(b => b.count)))
/** Never zero: a flat, empty chart still needs a scale to divide by. */
const max = computed(() => Math.max(1, peak.value))
/** The tallest column carries the only direct label; the rest live in the tooltip and the table. */
const peakIndex = computed(() => props.buckets.findIndex(b => b.count === peak.value))
const total = computed(() => props.buckets.reduce((sum, b) => sum + b.count, 0))

/** Bucket starts are UTC dates; formatting them in any other zone shifts labels a day. */
function formatBucket(key: string, style: 'short' | 'long' = 'short'): string {
  const date = new Date(`${key}T00:00:00Z`)
  const options: Intl.DateTimeFormatOptions = props.unit === 'month'
    ? { month: 'short', year: 'numeric' }
    : style === 'long'
      ? { day: 'numeric', month: 'short', year: 'numeric' }
      : { day: 'numeric', month: 'short' }
  return new Intl.DateTimeFormat(locale.value, { ...options, timeZone: 'UTC' }).format(date)
}

/** Week buckets are named by the week they open. */
function bucketTooltip(key: string): string {
  const when = formatBucket(key, 'long')
  return props.unit === 'week' ? t('dashboard.analytics.weekOf', { date: when }) : when
}

/** Only the ends and the middle get an axis tick — enough to orient, no collisions. */
const axisTickIndexes = computed(() => {
  const n = props.buckets.length
  if (n === 0) return new Set<number>()
  if (n <= 3) return new Set(props.buckets.map((_, i) => i))
  return new Set([0, Math.floor((n - 1) / 2), n - 1])
})
</script>

<template>
  <AnalyticsCard :title="title" :icon="BarChart3" :subtitle="$t('dashboard.analytics.trendTotal', { count: total })">
    <template #actions>
      <button
        type="button"
        class="inline-flex items-center gap-1.5 rounded-lg border border-surface-200 dark:border-surface-800 px-2.5 py-1.5 text-xs font-medium text-surface-500 dark:text-surface-400 hover:bg-surface-50 dark:hover:bg-surface-800 transition-colors"
        :aria-pressed="showTable"
        @click="showTable = !showTable"
      >
        <component :is="showTable ? BarChart3 : Table2" class="size-3.5" />
        {{ showTable ? $t('dashboard.analytics.showChart') : $t('dashboard.analytics.showTable') }}
      </button>
    </template>

    <!-- Table twin -->
    <div v-if="showTable" class="max-h-72 overflow-y-auto">
      <table class="w-full text-sm">
        <thead class="sticky top-0 bg-surface-50 dark:bg-surface-950/60">
          <tr>
            <th class="px-6 py-2 text-left text-2xs font-semibold uppercase tracking-wide text-surface-400">
              {{ $t('dashboard.analytics.tablePeriod') }}
            </th>
            <th class="px-6 py-2 text-right text-2xs font-semibold uppercase tracking-wide text-surface-400">
              {{ countLabel }}
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="bucket in buckets" :key="bucket.key" class="border-t border-surface-100 dark:border-surface-800">
            <td class="px-6 py-1.5 text-surface-600 dark:text-surface-300">{{ bucketTooltip(bucket.key) }}</td>
            <td class="px-6 py-1.5 text-right font-medium text-surface-900 dark:text-surface-100 tabular-nums">{{ bucket.count }}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- Columns. Height covers the plot plus the axis band, so the axis is never clipped. -->
    <div v-else class="px-6 pt-8 pb-4">
      <div class="flex items-end gap-[2px] h-44">
        <div
          v-for="(bucket, i) in buckets"
          :key="bucket.key"
          class="group/col relative flex-1 h-full flex flex-col justify-end items-center"
        >
          <!-- Direct label on the peak only; the rest are in the tooltip and the table. -->
          <span
            v-if="i === peakIndex && bucket.count > 0"
            class="mb-1 text-2xs font-semibold text-surface-500 dark:text-surface-400 tabular-nums"
          >{{ bucket.count }}</span>
          <div
            class="w-full max-w-6 rounded-t transition-[height] duration-500 ease-out"
            :class="bucket.count > 0 ? 'bg-brand-500 dark:bg-brand-400' : 'bg-surface-100 dark:bg-surface-800'"
            :style="{ height: bucket.count > 0 ? `max(3px, ${(bucket.count / max) * 100}%)` : '2px' }"
          />
          <!-- Hover layer: hit target is the whole column, not the bar. -->
          <div
            class="pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-2 hidden group-hover/col:block whitespace-nowrap rounded-lg bg-surface-900 dark:bg-surface-100 px-2 py-1 text-2xs font-medium text-white dark:text-surface-900 shadow-lg z-10"
          >
            {{ bucketTooltip(bucket.key) }} · {{ bucket.count }}
          </div>
        </div>
      </div>
      <!-- Hairline baseline + selective ticks -->
      <div class="mt-2 border-t border-surface-100 dark:border-surface-800 pt-2 flex gap-[2px]">
        <div v-for="(bucket, i) in buckets" :key="bucket.key" class="flex-1 text-center">
          <span v-if="axisTickIndexes.has(i)" class="text-3xs text-surface-400 dark:text-surface-500 tabular-nums whitespace-nowrap">
            {{ formatBucket(bucket.key) }}
          </span>
        </div>
      </div>
      <p class="mt-3 text-2xs text-surface-400 dark:text-surface-500">
        {{ $t(`dashboard.analytics.inProgress.${unit}`) }}
      </p>
    </div>
  </AnalyticsCard>
</template>
