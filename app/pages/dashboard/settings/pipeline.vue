<script setup lang="ts">
/** Grant wording in a grants workspace; recruiting copy otherwise. */
const { tw } = useAwardTerms()

definePageMeta({})

const { t } = useI18n()

useSeoMeta({
  title: () => t('dashboard.settings.pipeline.title'),
  description: () => t('dashboard.settings.pipeline.seoDescription'),
})
</script>

<template>
  <div class="mx-auto max-w-3xl">
    <div class="mb-6">
      <h1 class="text-lg font-semibold text-surface-900 dark:text-surface-50">
        {{ $t('dashboard.settings.pipeline.title') }}
      </h1>
      <p class="text-sm text-surface-500 dark:text-surface-400 mt-0.5">
        {{ tw('dashboard.settings.pipeline.subtitle') }}
      </p>
    </div>

    <PipelineStagesEditor />

    <!-- Defined against the stages above: the inbox is what gets masked. -->
    <div class="mt-6">
      <EeComponent name="AnonymousScreeningCard" />
      <LivingApplicationCard />
      <UploadLimitCard />
    </div>
  </div>
</template>
