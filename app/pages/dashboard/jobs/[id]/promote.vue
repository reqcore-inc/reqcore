<script setup lang="ts">
definePageMeta({
  layout: 'dashboard',
  middleware: ['auth', 'require-org'],
})

const route = useRoute()
const jobId = route.params.id as string

const { job } = useJob(jobId)

const { t } = useI18n()

useSeoMeta({
  title: computed(() =>
    job.value
      ? `${t('dashboard.jobs.promote.title')} — ${job.value.title}`
      : t('dashboard.jobs.promote.title'),
  ),
})
</script>

<template>
  <!-- Same frame as the Settings tab: the layout supplies the padding, and the
       sub-nav actions (Add candidate, Publish/Close…) stay on every job tab. -->
  <div class="mx-auto max-w-3xl">
    <JobSubNavActions :job-id="jobId" />

    <header class="mb-8">
      <h1 class="text-2xl font-bold text-surface-900 dark:text-surface-50">
        {{ $t('dashboard.jobs.promote.heading') }}
      </h1>
      <p class="mt-1 text-sm text-surface-500 dark:text-surface-400">
        <i18n-t keypath="dashboard.jobs.promote.subtitle" tag="span" scope="global">
          <template #title><strong>{{ job?.title }}</strong></template>
        </i18n-t>
      </p>
    </header>

    <JobPromotePanel :job-id="jobId" />
  </div>
</template>
