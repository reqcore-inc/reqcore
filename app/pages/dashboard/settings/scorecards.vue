<script setup lang="ts">
/** Grant wording in a grants workspace; recruiting copy otherwise. */
const { tw } = useAwardTerms()

definePageMeta({})

const { t } = useI18n()

useSeoMeta({
  title: () => tw('dashboard.settings.scorecards.title'),
  description: () => tw('dashboard.settings.scorecards.seoDescription'),
})
</script>

<template>
  <div class="mx-auto max-w-3xl">
    <div class="mb-6">
      <h1 class="text-lg font-semibold text-surface-900 dark:text-surface-50">
        {{ tw('dashboard.settings.scorecards.title') }}
      </h1>
      <p class="mt-0.5 text-sm text-surface-500 dark:text-surface-400">
        {{ tw('dashboard.settings.scorecards.subtitle') }}
      </p>
    </div>

    <ScorecardTemplateEditor />
  </div>
</template>
