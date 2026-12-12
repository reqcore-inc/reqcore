<script setup lang="ts">
import { Briefcase } from 'lucide-vue-next'

definePageMeta({
  layout: 'public',
})

const route = useRoute()
const jobSlug = route.params.slug as string
const { t } = useI18n()
const localePath = useLocalePath()

// Fetch public job data (no auth needed). Awaited so the design switch below
// can redirect during SSR instead of flashing the classic form first.
const { data: job, status: fetchStatus, error: fetchError } = await useFetch(
  `/api/public/jobs/${jobSlug}`,
  { key: `public-job-${jobSlug}` },
)

const { tw } = usePublicWording(() => job.value?.workspaceMode)

// The question labels and the notices around the form are the org's own text,
// in the org's language, whatever locale prefix the candidate arrived under.
useContentLanguage(() => job.value?.contentLanguage)

// The shell's footer badge is a plan entitlement — see usePublicPoweredBy.
const poweredBy = usePublicPoweredBy()
watchEffect(() => { poweredBy.value = job.value?.poweredBy !== false })

// The premium design embeds the form at the end of the job page itself, so
// this URL — still what every "apply" link points at — lands in that section.
// Tracking params ride along.
if (job.value?.pageDesign === 'premium') {
  await navigateTo(
    { path: localePath(`/jobs/${jobSlug}`), query: route.query, hash: '#apply' },
    { replace: true, redirectCode: 302 },
  )
}

// `application_form_viewed` and `application_started` are both emitted by
// usePublicApplicationForm below — the view on mount, the start on the first
// real edit — so the two page designs count the same funnel.

/** Controller name for the privacy notice; falls back to neutral wording. */
const organizationLabel = computed(() =>
  job.value?.organizationName || t('retention.privacy.thisOrganization'),
)

useSeoMeta({
  title: computed(() => job.value ? `${t('jobs.apply.metaApplyPrefix')} — ${job.value.title}` : t('jobs.apply.metaTitleFallback')),
  description: computed(() => job.value?.description?.slice(0, 160) ?? t('jobs.apply.metaDescriptionFallback')),
  robots: 'noindex, nofollow',
})

const privacyHref = computed(() => localePath(`/jobs/${jobSlug}/privacy`))

// Form state, validation and submission — shared with the premium job page.
const {
  form, responses, resumeFile, coverLetterText, privacyAccepted, talentBankOptIn,
  isSubmitting, errors, submitError, handleFileSelected, clearError, handleSubmit,
  draftState, saveDraft, uploadProgress,
} = usePublicApplicationForm(jobSlug, job)
</script>

<template>
  <div>
    <!-- Loading skeleton -->
    <div v-if="fetchStatus === 'pending'" class="animate-pulse space-y-4">
      <div class="h-7 w-48 bg-surface-200 dark:bg-surface-800 rounded-lg" />
      <div class="h-5 w-32 bg-surface-200 dark:bg-surface-800 rounded-full" />
      <div class="h-4 w-64 bg-surface-200 dark:bg-surface-800 rounded" />
      <div class="mt-8 h-48 bg-surface-200 dark:bg-surface-800 rounded-xl" />
    </div>

    <!-- Not found / not open -->
    <div v-else-if="fetchError" class="flex flex-col items-center justify-center py-20 text-center">
      <div class="mb-5 flex size-16 items-center justify-center rounded-full bg-surface-100 dark:bg-surface-800">
        <Briefcase class="size-7 text-surface-400" />
      </div>
      <h1 class="text-xl font-bold text-surface-900 dark:text-surface-100 mb-2">{{ tw('jobs.apply.notFoundTitle') }}</h1>
      <p class="text-sm text-surface-500 mb-6 max-w-xs">
        {{ tw('jobs.apply.notFoundBody') }}
      </p>
      <a
        :href="useRuntimeConfig().public.marketingUrl"
        class="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-brand-700 transition-colors shadow-sm"
      >
        {{ t('jobs.apply.backHome') }}
      </a>
    </div>

    <!-- Application form -->
    <template v-else-if="job">

      <!-- Back link -->
      <NuxtLink
        :to="$localePath(`/jobs/${jobSlug}`)"
        class="inline-flex items-center gap-1.5 text-sm text-surface-500 hover:text-surface-800 dark:hover:text-surface-200 transition-colors mb-6 group"
      >
        <svg class="size-3.5 transition-transform group-hover:-translate-x-0.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
          <path d="m15 18-6-6 6-6"/>
        </svg>
        {{ tw('jobs.apply.backToDetails') }}
      </NuxtLink>

      <PublicJobApplicationHeader :job="job" />

      <!-- Application form card -->
      <ApplicationFormBody
        v-model:form="form"
        v-model:responses="responses"
        v-model:resume="resumeFile"
        v-model:cover-letter="coverLetterText"
        v-model:privacy-accepted="privacyAccepted"
        v-model:talent-bank-opt-in="talentBankOptIn"
        :job="job"
        :privacy-href="privacyHref"
        :errors="errors"
        :submit-error="submitError"
        :is-submitting="isSubmitting"
        :draft="draftState"
        :upload-progress="uploadProgress"
        @save-draft="saveDraft"
        @file-selected="handleFileSelected"
        @clear-error="clearError"
        @submit="handleSubmit"
      />

      <!--
        Art. 13 notice, in summary. The full text lives on /jobs/:slug/privacy:
        as a wall of small grey type under the submit button, the parts that
        matter most — automated screening, storage period, the right to complain
        to Datatilsynet — were the parts nobody read. The checkbox in the form
        above is what records that this was shown.
      -->
      <div class="mt-6 rounded-xl border border-surface-200 dark:border-surface-800 bg-surface-50 dark:bg-surface-900/50 px-4 py-3.5">
        <p class="text-sm font-medium text-surface-700 dark:text-surface-300">
          {{ t('jobs.privacy.linkFromForm', { organization: organizationLabel }) }}
        </p>
        <p class="mt-1 text-xs leading-relaxed text-surface-500 dark:text-surface-400">
          {{ t(job.selfHosted ? 'jobs.privacy.summarySelfHosted' : 'jobs.privacy.summary', { organization: organizationLabel }) }}
        </p>
        <p v-if="job.aiScreeningEnabled" class="mt-1 text-xs leading-relaxed text-surface-500 dark:text-surface-400">
          {{ tw('jobs.privacy.summaryAi') }}
        </p>
        <p v-if="job.automatedRejectionEnabled" class="mt-1 text-xs leading-relaxed text-surface-500 dark:text-surface-400">
          {{ t('jobs.privacy.summaryAutomatedRejection') }}
        </p>
        <NuxtLink
          :to="privacyHref"
          target="_blank"
          rel="noopener noreferrer"
          class="group mt-2 inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:underline"
        >
          {{ t('jobs.form.privacyConsentLink') }}
          <svg class="size-3 transition-transform group-hover:translate-x-0.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
            <path d="m9 18 6-6-6-6"/>
          </svg>
        </NuxtLink>
      </div>
    </template>
  </div>
</template>
