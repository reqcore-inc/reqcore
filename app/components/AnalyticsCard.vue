<script setup lang="ts">
/**
 * The panel every analytics block sits in: rounded border, a header with an
 * icon-badged title, and room on the right for a count or a control.
 *
 * Extracted so the trend chart and the breakdown lists cannot drift apart —
 * they read as one surface only as long as the chrome is literally the same.
 */
import type { Component } from 'vue'

defineProps<{
  title: string
  icon: Component
  /** Second line under the title, for a total or a caveat. */
  subtitle?: string
}>()
</script>

<template>
  <div class="rounded-2xl border border-surface-200/80 dark:border-surface-800 bg-white dark:bg-surface-900 overflow-hidden shadow-xs dark:shadow-none">
    <div class="flex items-center justify-between gap-3 px-6 py-4 border-b border-surface-100 dark:border-surface-800">
      <div class="flex items-center gap-2.5 min-w-0">
        <div class="flex items-center justify-center size-7 rounded-lg bg-surface-100 dark:bg-surface-800 shrink-0">
          <component :is="icon" class="size-3.5 text-surface-500 dark:text-surface-400" />
        </div>
        <div class="min-w-0">
          <h2 class="text-sm font-semibold text-surface-900 dark:text-surface-100 truncate">{{ title }}</h2>
          <p v-if="subtitle" class="text-2xs text-surface-400 dark:text-surface-500">{{ subtitle }}</p>
        </div>
      </div>
      <div class="shrink-0">
        <slot name="actions" />
      </div>
    </div>
    <slot />
  </div>
</template>
