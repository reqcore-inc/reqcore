<script setup lang="ts">
import { EyeOff } from 'lucide-vue-next'

/**
 * Marks a row or header whose candidate is being screened blind.
 *
 * The alias next to it (`#P4K7Q`) is already rendered by whatever prints the
 * name — this says why it looks like that, and that moving the application on
 * is what changes it. Without the explanation the first reaction to an inbox
 * full of alias codes is that something is broken.
 */
defineProps<{
  /** `compact` for table rows, `full` for a detail header. */
  variant?: 'compact' | 'full'
}>()

const { tw } = useAwardTerms()
</script>

<template>
  <span
    class="inline-flex shrink-0 items-center gap-1 rounded-md bg-surface-100 text-surface-500 ring-1 ring-inset ring-surface-200 dark:bg-surface-800 dark:text-surface-400 dark:ring-surface-700"
    :class="variant === 'full' ? 'px-2 py-0.5 text-2xs font-semibold uppercase tracking-wide' : 'px-1.5 py-0.5 text-3xs font-medium'"
    :title="tw('anonymousScreening.badgeHint')"
  >
    <EyeOff :class="variant === 'full' ? 'size-3.5' : 'size-3'" />
    {{ $t('anonymousScreening.badge') }}
  </span>
</template>
