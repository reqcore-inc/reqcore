<script setup lang="ts">
/**
 * A compact, premium pipeline visualization for job cards.
 * Shows application counts per stage as colored segments with totals.
 *
 * Stages are the ones this job uses (its own pipeline when it has one, the
 * shared one otherwise); `pipeline` is a map of stage key → count as returned
 * by GET /api/jobs.
 */
import { stageClasses, sumStageCounts } from '~~/shared/pipeline-stages'

const props = defineProps<{
  jobId: string
  pipeline: Record<string, number>
}>()

const { stages: allStages } = usePipelineStages(() => props.jobId)

/** Everything that is not a rejection — shown in the bar and the dot row. */
const stages = computed(() => allStages.value.filter(s => s.category !== 'rejected'))
const rejectedStages = computed(() => allStages.value.filter(s => s.category === 'rejected'))

function countFor(key: string): number {
  return props.pipeline?.[key] ?? 0
}

const totalActive = computed(() => sumStageCounts(props.pipeline, stages.value))
const totalRejected = computed(() => sumStageCounts(props.pipeline, rejectedStages.value))
const totalAll = computed(() => totalActive.value + totalRejected.value)

/** Segments for the stacked bar (only non-rejected stages) */
const barSegments = computed(() => {
  if (totalActive.value === 0) return []
  return stages.value
    .map((s) => ({
      key: s.key,
      label: s.name,
      barClass: stageClasses(s).dot,
      count: countFor(s.key),
      pct: (countFor(s.key) / totalActive.value) * 100,
    }))
    .filter((s) => s.count > 0)
})
</script>

<template>
  <div class="space-y-1.5">
    <!-- Stacked progress bar -->
    <div class="flex items-center gap-2">
      <div
        class="relative flex h-1.5 flex-1 overflow-hidden rounded-full bg-surface-100 dark:bg-surface-800"
      >
        <div
          v-for="seg in barSegments"
          :key="seg.key"
          class="h-full transition-all duration-500 ease-out first:rounded-l-full last:rounded-r-full"
          :class="seg.barClass"
          :style="{ width: `${seg.pct}%` }"
          :title="`${seg.label}: ${seg.count}`"
        />
      </div>
      <span class="text-3xs font-semibold tabular-nums text-surface-500 dark:text-surface-400 shrink-0">
        {{ totalAll }}
      </span>
    </div>

    <!-- Stage dots with counts -->
    <div class="flex items-center gap-3 flex-wrap">
      <div
        v-for="s in stages"
        :key="s.key"
        class="flex items-center gap-1"
        :title="s.name"
      >
        <span class="size-1.5 rounded-full shrink-0" :class="stageClasses(s).dot" />
        <span
          class="text-3xs font-medium tabular-nums leading-none"
          :class="countFor(s.key) > 0 ? stageClasses(s).text : 'text-surface-300 dark:text-surface-600'"
        >
          {{ countFor(s.key) }}
        </span>
      </div>
      <!-- Rejected (shown separately) -->
      <div
        v-if="totalRejected > 0"
        class="flex items-center gap-1 ml-auto"
        :title="rejectedStages.map(s => `${s.name}: ${countFor(s.key)}`).join(', ')"
      >
        <span class="size-1.5 rounded-full shrink-0 bg-surface-300 dark:bg-surface-600" />
        <span class="text-3xs font-medium tabular-nums leading-none text-surface-400 dark:text-surface-500">
          {{ totalRejected }}
        </span>
      </div>
    </div>
  </div>
</template>
