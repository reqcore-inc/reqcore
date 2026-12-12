<script setup lang="ts">
import { EyeOff, Lock } from 'lucide-vue-next'
import type { JobVisibility } from '~~/shared/job-types'

defineProps<{
  visibility: JobVisibility | string
}>()
</script>

<template>
  <span
    v-if="visibility === 'internal'"
    class="inline-flex items-center gap-1 rounded-full border border-surface-300 dark:border-surface-700 bg-surface-100 dark:bg-surface-800 px-2 py-0.5 text-3xs font-semibold uppercase tracking-wide text-surface-600 dark:text-surface-300 shrink-0"
    :title="$t('dashboard.jobVisibilityBadge.internalTooltip')"
  >
    <Lock class="size-3" />
    {{ $t('dashboard.jobVisibilityBadge.internal') }}
  </span>
  <span
    v-else-if="visibility === 'unlisted'"
    class="inline-flex items-center gap-1 rounded-full border border-surface-300 dark:border-surface-700 bg-surface-100 dark:bg-surface-800 px-2 py-0.5 text-3xs font-semibold uppercase tracking-wide text-surface-600 dark:text-surface-300 shrink-0"
    :title="$t('dashboard.jobVisibilityBadge.unlistedTooltip')"
  >
    <EyeOff class="size-3" />
    {{ $t('dashboard.jobVisibilityBadge.unlisted') }}
  </span>
</template>
