<script setup lang="ts">
import { ArrowLeft } from 'lucide-vue-next'

/** Grant wording in a grants workspace; recruiting copy otherwise. */
const { tw } = useAwardTerms()

definePageMeta({
  layout: 'dashboard',
  middleware: ['auth', 'require-org'],
})

const route = useRoute()
const localePath = useLocalePath()
const jobId = route.params.id as string

const { job, status: fetchStatus, error: fetchError } = useJob(jobId)

const { t } = useI18n()

useSeoMeta({
  title: computed(() =>
    job.value
      ? `${t('dashboard.jobs.stagesTab.title')} — ${job.value.title}`
      : t('dashboard.jobs.stagesTab.title'),
  ),
  robots: 'noindex, nofollow',
})
</script>

<template>
  <div class="mx-auto max-w-3xl">
    <JobSubNavActions :job-id="jobId" />

    <!-- Loading -->
    <div v-if="fetchStatus === 'pending' && !job" class="text-center py-12 text-surface-400">
      {{ $t('dashboard.jobs.stagesTab.loading') }}
    </div>

    <!-- Error -->
    <div
      v-else-if="fetchError && !job"
      class="rounded-lg border border-danger-200 dark:border-danger-800 bg-danger-50 dark:bg-danger-950 p-4 text-sm text-danger-700 dark:text-danger-400"
    >
      {{ fetchError.statusCode === 404 ? tw('dashboard.actions.jobNotFound') : tw('dashboard.actions.jobLoadFailed') }}
      <NuxtLink :to="localePath('/dashboard/jobs')" class="underline ml-1">{{ tw('dashboard.jobs.stagesTab.backToJobs') }}</NuxtLink>
    </div>

    <template v-else-if="job">
      <!-- Header -->
      <div class="mb-8">
        <NuxtLink
          :to="localePath(`/dashboard/jobs/${jobId}`)"
          class="mb-3 inline-flex items-center gap-1.5 text-xs font-medium text-surface-500 hover:text-surface-800 dark:text-surface-400 dark:hover:text-surface-200 transition-colors"
        >
          <ArrowLeft class="size-3.5" />
          {{ $t('dashboard.jobs.stagesTab.backToPipeline') }}
        </NuxtLink>
        <h1 class="text-2xl font-bold text-surface-900 dark:text-surface-50">{{ $t('dashboard.jobs.stagesTab.title') }}</h1>
        <p class="text-sm text-surface-500 dark:text-surface-400 mt-1">
          <i18n-t keypath="dashboard.jobs.stagesTab.subtitle" tag="span" scope="global">
            <template #title><strong>{{ job.title }}</strong></template>
          </i18n-t>
        </p>
      </div>

      <PipelineStagesEditor :job-id="jobId" :job-title="job.title" />
    </template>
  </div>
</template>
