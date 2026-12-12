<script setup lang="ts">
/**
 * Art. 13 privacy information for a public job application.
 *
 * This used to be a paragraph of small grey text under the apply form, which is
 * the wrong shape for the information duty: everything competes with the submit
 * button, so the parts that actually matter — automated screening, storage
 * period, the right to complain to Datatilsynet — were the parts nobody read.
 * The form now carries a one-line summary and a link here, and the checkbox next
 * to it is what gets recorded (see `application_privacy_notice`).
 *
 * The notice itself is `JobPrivacyNotice`. Which shell it sits in follows the
 * job's page design, exactly as the job page and the confirmation do: the
 * classic card page keeps the neutral Reqcore shell, a premium job's notice
 * wears the org's career-site theme. The link out of the form is read
 * mid-application, and dropping the candidate into unbranded chrome at that
 * moment reads as having left the employer's site.
 */
definePageMeta({
  layout: false,
})

const route = useRoute()
const jobSlug = route.params.slug as string
const { t } = useI18n()

// Awaited so the shell is chosen on the server rather than after a flash of the
// neutral card inside the wrong chrome.
const { data: job, error: fetchError } = await useFetch(`/api/public/jobs/${jobSlug}`, {
  key: `public-job-privacy-${jobSlug}`,
})

// This page carries the org's art. 13 notice — the page whose language matters
// most of all, and the one least likely to match the visitor's UI locale.
useContentLanguage(() => job.value?.contentLanguage)

const { tw } = usePublicWording(() => job.value?.workspaceMode)

const isPremium = computed(() => job.value?.pageDesign === 'premium' && !!job.value.site)
const layoutName = computed(() => (isPremium.value ? 'career-public' : 'public'))

// Same badge rule as the job page this notice belongs to — see usePublicPoweredBy.
const poweredBy = usePublicPoweredBy()
watchEffect(() => { poweredBy.value = job.value?.poweredBy !== false })

/** Controller name for the notice; falls back to neutral wording. */
const organizationLabel = computed(() =>
  job.value?.organizationName || t('retention.privacy.thisOrganization'),
)

useSeoMeta({
  title: () => `${t('jobs.privacy.metaTitle')} — ${job.value?.title ?? ''}`.trim(),
  robots: 'noindex, nofollow',
})
</script>

<template>
  <NuxtLayout :name="layoutName">
    <!-- Premium design: the same career-site theme the form is on. The apply
         form lives on the job page itself there, so the way back is `#apply`. -->
    <PublicJobPremiumPrivacy v-if="isPremium && job" :job="job">
      <JobPrivacyNotice :job="job" :organization-label="organizationLabel" />
    </PublicJobPremiumPrivacy>

    <!-- Classic design: the notice as a card in the neutral shell -->
    <section v-else class="mx-auto w-full max-w-2xl py-6 sm:py-10">
      <NuxtLink
        :to="$localePath(`/jobs/${jobSlug}/apply`)"
        class="group mb-6 inline-flex items-center gap-1.5 text-sm text-surface-500 transition-colors hover:text-surface-800 dark:hover:text-surface-200"
      >
        <svg class="size-3.5 transition-transform group-hover:-translate-x-0.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
          <path d="m15 18-6-6 6-6" />
        </svg>
        {{ t('jobs.privacy.backToApplication') }}
      </NuxtLink>

      <div v-if="fetchError" class="rounded-2xl border border-surface-200 bg-white p-8 text-center dark:border-surface-800 dark:bg-surface-900">
        <h1 class="text-lg font-semibold text-surface-900 dark:text-surface-100">{{ tw('jobs.apply.notFoundTitle') }}</h1>
        <p class="mt-2 text-sm text-surface-500">{{ tw('jobs.apply.notFoundBody') }}</p>
      </div>

      <JobPrivacyNotice v-else :job="job ?? null" :organization-label="organizationLabel" />
    </section>
  </NuxtLayout>
</template>
