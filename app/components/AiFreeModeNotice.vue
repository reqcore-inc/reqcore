<script setup lang="ts">
/**
 * Shown in place of a page that only exists for an AI feature, when the org
 * is in AI-Free mode. See shared/ai-features.ts.
 */
import { ShieldCheck } from 'lucide-vue-next'
import { AI_FEATURES, type AiFeature } from '~~/shared/ai-features'

const props = defineProps<{ feature: AiFeature }>()

const label = computed(() => AI_FEATURES[props.feature].label)
</script>

<template>
  <div class="card mx-auto max-w-xl p-6 text-center">
    <div class="mx-auto flex size-10 items-center justify-center rounded-xl bg-success-50 dark:bg-success-950/40">
      <ShieldCheck class="size-5 text-success-600 dark:text-success-400" />
    </div>
    <h2 class="mt-3 text-base font-semibold text-surface-900 dark:text-surface-100">
      {{ $t('dashboard.aiFreeMode.noticeTitle') }}
    </h2>
    <p class="mt-1.5 text-sm text-surface-500 dark:text-surface-400">
      {{ $t('dashboard.aiFreeMode.noticeBody', { feature: label }) }}
    </p>
    <NuxtLink :to="$localePath('/dashboard/settings/ai')" class="btn btn-secondary btn-sm mt-4">
      {{ $t('dashboard.aiFreeMode.noticeLink') }}
    </NuxtLink>
  </div>
</template>
