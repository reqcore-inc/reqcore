<script setup lang="ts">
/**
 * The org chart: a top-down tree of boxes with connector lines.
 *
 * The tree itself is plain `ul`/`li` markup from OrgChartNode.vue; the lines
 * are drawn here with scoped CSS on that skeleton, so no drawing library is
 * needed and the chart prints and scales like any other DOM. Zoom is a CSS
 * transform; the scroll box grows with the scaled content.
 */
import { Maximize2, Minimize2, Minus, Plus } from 'lucide-vue-next'
import type { OrgChartNode as OrgChartNodeData } from '~~/shared/org-chart'
import { walkOrgChart } from '~~/shared/org-chart'

const props = defineProps<{
  root: OrgChartNodeData
  currentUserId: string | null
  /** Children below this depth start collapsed so a deep tree opens readable. */
  initialDepth?: number
}>()

const selectedId = defineModel<string | null>('selectedId', { default: null })

const collapsed = ref<Set<string>>(new Set())

function applyInitialDepth() {
  const next = new Set<string>()
  const limit = props.initialDepth ?? 2
  walkOrgChart(props.root, (node) => {
    if (node.children.length && node.depth >= limit) next.add(node.id)
  })
  collapsed.value = next
}

watch(() => props.root.id, applyInitialDepth, { immediate: true })

function toggle(id: string) {
  const next = new Set(collapsed.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  collapsed.value = next
}

function expandAll() {
  collapsed.value = new Set()
}

function collapseAll() {
  const next = new Set<string>()
  walkOrgChart(props.root, (node) => {
    if (node.children.length && node.depth >= 1) next.add(node.id)
  })
  collapsed.value = next
}

const ZOOM_STEPS = [0.5, 0.65, 0.8, 1, 1.15, 1.3]
const zoomIndex = ref(3)
const zoom = computed(() => ZOOM_STEPS[zoomIndex.value] ?? 1)
function zoomIn() {
  zoomIndex.value = Math.min(ZOOM_STEPS.length - 1, zoomIndex.value + 1)
}
function zoomOut() {
  zoomIndex.value = Math.max(0, zoomIndex.value - 1)
}
</script>

<template>
  <div class="flex flex-col">
    <!-- Toolbar -->
    <div class="flex flex-wrap items-center justify-between gap-2 pb-2">
      <div class="flex items-center gap-1">
        <button
          type="button"
          class="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-surface-600 dark:text-surface-400 hover:bg-surface-100 dark:hover:bg-surface-800 hover:text-surface-900 dark:hover:text-surface-100 transition-colors"
          @click="expandAll"
        >
          <Maximize2 class="size-3.5" />
          {{ $t('dashboard.organization.chart.expandAll') }}
        </button>
        <button
          type="button"
          class="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-surface-600 dark:text-surface-400 hover:bg-surface-100 dark:hover:bg-surface-800 hover:text-surface-900 dark:hover:text-surface-100 transition-colors"
          @click="collapseAll"
        >
          <Minimize2 class="size-3.5" />
          {{ $t('dashboard.organization.chart.collapseAll') }}
        </button>
      </div>
      <div class="flex items-center gap-1">
        <button
          type="button"
          class="inline-flex size-7 items-center justify-center rounded-md text-surface-600 dark:text-surface-400 hover:bg-surface-100 dark:hover:bg-surface-800 disabled:opacity-40 transition-colors"
          :disabled="zoomIndex === 0"
          :aria-label="$t('dashboard.organization.chart.zoomOut')"
          @click="zoomOut"
        >
          <Minus class="size-3.5" />
        </button>
        <span class="w-10 text-center text-xs tabular-nums text-surface-500 dark:text-surface-400">{{ Math.round(zoom * 100) }}%</span>
        <button
          type="button"
          class="inline-flex size-7 items-center justify-center rounded-md text-surface-600 dark:text-surface-400 hover:bg-surface-100 dark:hover:bg-surface-800 disabled:opacity-40 transition-colors"
          :disabled="zoomIndex === ZOOM_STEPS.length - 1"
          :aria-label="$t('dashboard.organization.chart.zoomIn')"
          @click="zoomIn"
        >
          <Plus class="size-3.5" />
        </button>
      </div>
    </div>

    <!-- Canvas -->
    <div class="org-chart-canvas min-h-[70vh] overflow-x-auto overscroll-x-contain py-6">
      <div class="org-chart" :style="{ zoom }">
        <ul class="org-chart-ul org-chart-root">
          <OrgChartNode
            :node="root"
            :selected-id="selectedId"
            :current-user-id="currentUserId"
            :collapsed="collapsed"
            @select="selectedId = selectedId === $event ? null : $event"
            @toggle="toggle"
          />
        </ul>
      </div>
    </div>
  </div>
</template>

<style scoped>
/*
 * Classic CSS org chart. Every `li` draws the horizontal run above it and a
 * short vertical stub down to its card; the first and last child round off
 * the ends of the run; a nested `ul` draws the stub from its parent's card.
 */
.org-chart {
  --org-chart-line: var(--color-surface-300);
  --org-chart-gap: 1.5rem;
  display: inline-block;
  min-width: 100%;
}
:global(.dark) .org-chart {
  --org-chart-line: var(--color-surface-700);
}

.org-chart :deep(.org-chart-ul) {
  display: flex;
  justify-content: center;
  align-items: flex-start;
  position: relative;
  padding-top: var(--org-chart-gap);
  margin: 0;
  list-style: none;
}

.org-chart :deep(.org-chart-root) {
  padding-top: 0;
}

.org-chart :deep(.org-chart-li) {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: var(--org-chart-gap) 0.5rem 0;
}

.org-chart :deep(.org-chart-root > .org-chart-li) {
  padding-top: 0;
}

/* Horizontal run above each child, split in two halves so the ends can be cut. */
.org-chart :deep(.org-chart-li::before),
.org-chart :deep(.org-chart-li::after) {
  content: '';
  position: absolute;
  top: 0;
  right: 50%;
  width: 50%;
  height: var(--org-chart-gap);
  border-top: 1px solid var(--org-chart-line);
}
.org-chart :deep(.org-chart-li::after) {
  right: auto;
  left: 50%;
  border-left: 1px solid var(--org-chart-line);
}

/* The root has nothing above it. */
.org-chart :deep(.org-chart-root > .org-chart-li::before),
.org-chart :deep(.org-chart-root > .org-chart-li::after) {
  display: none;
}

/* An only child needs just the stub. */
.org-chart :deep(.org-chart-li:only-child::before) {
  display: none;
}
.org-chart :deep(.org-chart-li:only-child::after) {
  border-top: 0;
  border-radius: 0;
}

/* Cut the run at the ends and round the corners. */
.org-chart :deep(.org-chart-li:first-child:not(:only-child)::before) {
  border: 0 none;
}
.org-chart :deep(.org-chart-li:last-child:not(:only-child)::after) {
  border-top: 0;
  border-left: 0;
}
.org-chart :deep(.org-chart-li:last-child:not(:only-child)::before) {
  border-right: 1px solid var(--org-chart-line);
  border-top-right-radius: 8px;
}
.org-chart :deep(.org-chart-li:first-child:not(:only-child)::after) {
  border-top-left-radius: 8px;
}

/* Stub from a parent card down to the run of its children. */
.org-chart :deep(.org-chart-ul:not(.org-chart-root)::before) {
  content: '';
  position: absolute;
  top: 0;
  left: 50%;
  width: 0;
  height: var(--org-chart-gap);
  border-left: 1px solid var(--org-chart-line);
}

.org-chart :deep(.org-chart-card) {
  position: relative;
  z-index: 1;
}
</style>
