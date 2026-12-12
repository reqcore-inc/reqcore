<script setup lang="ts">
definePageMeta({
  layout: 'dashboard',
  middleware: ['auth', 'require-org'],
})

const { t } = useI18n()
const { tw } = useAwardTerms()

useSeoMeta({
  title: () => t('dashboard.applications.list.seoTitle'),
  description: () => tw('dashboard.applications.list.seoDescription'),
})
</script>

<template>
  <div class="-mb-6 flex h-[calc(100%+1.5rem)] flex-col lg:-mb-8 lg:h-[calc(100%+2rem)]">
    <ApplicationsList />
  </div>
</template>
