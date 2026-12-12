<script setup lang="ts">
import { ChevronDown } from 'lucide-vue-next'
import type { Component } from 'vue'

/**
 * Section heading inside the application detail view. On the overview tab the
 * heading doubles as a collapse toggle so a reader can fold away sections they
 * do not need; on a dedicated tab it is a plain heading.
 *
 * Always rendered as a heading: when collapsible the toggle sits inside the
 * `<h2>` (the accordion pattern), so screen readers and tests can navigate the
 * sections by heading on every tab, not only the ones without a toggle.
 */
const props = withDefaults(defineProps<{
  icon: Component
  title: string
  /** Shown beside the title when greater than zero. */
  count?: number
  collapsible?: boolean
  collapsed?: boolean
}>(), {
  count: 0,
  collapsible: false,
  collapsed: false,
})

const emit = defineEmits<{ toggle: [] }>()

function onClick() {
  if (props.collapsible) emit('toggle')
}
</script>

<template>
  <div class="mb-3 flex items-center justify-between gap-3">
    <h2 class="flex min-w-0 items-center text-sm font-semibold text-surface-800 dark:text-surface-200">
      <component
        :is="collapsible ? 'button' : 'span'"
        :type="collapsible ? 'button' : undefined"
        :aria-expanded="collapsible ? !collapsed : undefined"
        class="flex min-w-0 items-center gap-2"
        :class="collapsible ? '-ml-1 rounded-md px-1 py-0.5 transition-colors hover:text-surface-900 dark:hover:text-white' : ''"
        @click="onClick"
      >
        <component :is="icon" class="size-4 shrink-0 text-surface-400 dark:text-surface-500" />
        <span class="truncate">{{ title }}</span>
        <span v-if="count > 0" class="text-xs font-medium tabular-nums text-surface-400 dark:text-surface-500">({{ count }})</span>
        <ChevronDown
          v-if="collapsible"
          class="size-3.5 shrink-0 text-surface-400 transition-transform duration-150 dark:text-surface-500"
          :class="collapsed ? '-rotate-90' : ''"
        />
      </component>
    </h2>
    <div v-if="$slots.default" class="flex shrink-0 items-center gap-2">
      <slot />
    </div>
  </div>
</template>
