<script setup lang="ts">
import { FlaskConical } from 'lucide-vue-next'

const { t } = useI18n()
</script>

<template>
  <span
    class="inline-flex items-center gap-1 rounded-full border border-violet-200 dark:border-violet-900 bg-violet-50 dark:bg-violet-950/50 px-2 py-0.5 text-3xs font-semibold uppercase tracking-wide text-violet-700 dark:text-violet-300 shrink-0"
    :title="$t('dashboard.testJobBadge.tooltip')"
  >
    <FlaskConical class="size-3" />
    {{ $t('dashboard.testJobBadge.test') }}
  </span>
</template>
