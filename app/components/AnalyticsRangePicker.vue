<script setup lang="ts">
/**
 * The window every card on an analytics surface is scoped to.
 *
 * One picker per surface, never one per card: two cards answering to different
 * windows look like a contradiction in the data.
 */
import { ANALYTICS_RANGES, type AnalyticsRange } from '~~/shared/application-analytics'

const range = defineModel<AnalyticsRange>({ required: true })

defineProps<{
  /** Hidden for `all`, which has no earlier period to compare against. */
  showComparison?: boolean
}>()
</script>

<template>
  <div class="flex items-center gap-2">
    <div class="inline-flex rounded-xl border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 p-0.5">
      <button
        v-for="option in ANALYTICS_RANGES"
        :key="option"
        type="button"
        class="px-3 py-1.5 text-xs font-medium rounded-lg transition-all"
        :class="range === option
          ? 'bg-brand-600 text-white shadow-sm'
          : 'text-surface-500 dark:text-surface-400 hover:text-surface-700 dark:hover:text-surface-200'"
        @click="range = option"
      >
        {{ option === 'all' ? $t('dashboard.analytics.allTime') : option.toUpperCase() }}
      </button>
    </div>
    <span v-if="showComparison" class="text-xs text-surface-400 dark:text-surface-500">
      {{ $t('dashboard.analytics.comparedTo') }}
    </span>
  </div>
</template>
