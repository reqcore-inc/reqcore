<script setup lang="ts">
/**
 * A ranked breakdown: one labelled row per bucket, each with a proportional
 * bar and its count.
 *
 * Bars are scaled to the largest row, not to the total, so a breakdown where
 * one bucket holds 90% still shows the shape of the tail. The percentage
 * beside each count is the share of the total, and only appears when a total
 * is passed — a "top 8" list has no honest denominator.
 */
import type { Component } from 'vue'
import type { RouteLocationRaw } from 'vue-router'

export interface BreakdownRow {
  key: string
  label: string
  count: number
  /** Makes the row a link to the rows behind it. */
  to?: RouteLocationRaw
  /** Background utility for the bar and its dot, e.g. a stage colour. */
  color?: string
}

const props = withDefaults(defineProps<{
  title: string
  icon: Component
  rows: BreakdownRow[]
  /**
   * Denominator for the per-row percentages, shown top-right. Omit for a
   * capped list, where the rows do not add up to anything meaningful.
   */
  total?: number | null
  /** Right-hand note when there is no total, e.g. "Top 8". */
  note?: string
  emptyLabel: string
}>(), {
  total: null,
})

/** Never zero: an all-empty breakdown still needs a scale to divide by. */
const max = computed(() => Math.max(1, ...props.rows.map(r => r.count)))

const NuxtLink = resolveComponent('NuxtLink')

function percentOf(value: number): number {
  return props.total && props.total > 0 ? Math.round((value / props.total) * 100) : 0
}
</script>

<template>
  <AnalyticsCard :title="title" :icon="icon">
    <template #actions>
      <span v-if="total !== null" class="text-xs text-surface-400 tabular-nums font-medium">{{ total }}</span>
      <span v-else-if="note" class="text-xs text-surface-400 font-medium">{{ note }}</span>
    </template>

    <div v-if="rows.length === 0" class="px-6 py-12 text-center text-xs text-surface-400 dark:text-surface-500">
      {{ emptyLabel }}
    </div>
    <div v-else class="px-6 py-5 space-y-4">
      <component
        :is="row.to ? NuxtLink : 'div'"
        v-for="row in rows"
        :key="row.key"
        :to="row.to"
        class="block -mx-3 px-3 py-1.5 rounded-lg transition-colors"
        :class="row.to ? 'hover:bg-surface-50 dark:hover:bg-surface-800/40' : ''"
      >
        <div class="flex items-center justify-between mb-1.5 gap-3">
          <div class="flex items-center gap-2 min-w-0">
            <span v-if="row.color" class="size-2.5 rounded-full shrink-0" :class="row.color" />
            <span class="text-sm font-medium text-surface-700 dark:text-surface-200 truncate">{{ row.label }}</span>
          </div>
          <div class="flex items-center gap-3 shrink-0">
            <span v-if="total !== null" class="text-xs text-surface-400 tabular-nums">{{ percentOf(row.count) }}%</span>
            <span class="text-sm font-bold text-surface-900 dark:text-surface-100 tabular-nums">{{ row.count }}</span>
          </div>
        </div>
        <div class="h-2 rounded-full bg-surface-100 dark:bg-surface-800 overflow-hidden">
          <div
            class="h-full rounded-full transition-all duration-700 ease-out"
            :class="row.color ?? 'bg-brand-500 dark:bg-brand-400'"
            :style="{ width: `${(row.count / max) * 100}%` }"
          />
        </div>
      </component>
    </div>
  </AnalyticsCard>
</template>
