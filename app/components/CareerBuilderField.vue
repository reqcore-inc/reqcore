<script setup lang="ts">
/** Label + optional hint/counter wrapper for builder inputs. */
defineProps<{
  label: string
  hint?: string
  count?: number
  max?: number
}>()
</script>

<template>
  <label class="block">
    <span class="mb-1.5 flex items-baseline justify-between gap-2">
      <span class="text-xs font-medium text-surface-700 dark:text-surface-300">{{ label }}</span>
      <span v-if="max !== undefined" class="text-3xs tabular-nums text-surface-400">{{ count ?? 0 }}/{{ max }}</span>
    </span>
    <slot />
    <span v-if="hint" class="mt-1 block text-2xs leading-snug text-surface-400">{{ hint }}</span>
  </label>
</template>
