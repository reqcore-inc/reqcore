<script setup lang="ts">
import { ArrowRight, BriefcaseBusiness, Building2, Check, House } from 'lucide-vue-next'

// Like the job page, the layout follows the job's page design: the classic
// card sits in the narrow `public` shell, while a premium job's confirmation
// keeps the org's career-site chrome the form was submitted from. Chosen in
// the template once the job has loaded, hence no static layout here.
definePageMeta({
  layout: false,
})

const route = useRoute()
const jobSlug = route.params.slug as string
const { track } = useTrack()
const { t } = useI18n()
const { careerHomePath } = useCareerDomain()
const config = useRuntimeConfig()
const organizationLogoFailed = ref(false)

onMounted(() => track('application_confirmed', { slug: jobSlug }))

// Awaited so the layout decision below is made on the server, not after a
// flash of the classic card inside the wrong shell.
const { data: job } = await useFetch(`/api/public/jobs/${jobSlug}`, {
  key: `public-job-confirm-${jobSlug}`,
})

useContentLanguage(() => job.value?.contentLanguage)

const { tw, wordingKey } = usePublicWording(() => job.value?.workspaceMode)

const isPremium = computed(() => job.value?.pageDesign === 'premium' && !!job.value.site)
const layoutName = computed(() => (isPremium.value ? 'career-public' : 'public'))

// Same badge rule as the job page it follows — see usePublicPoweredBy.
const poweredBy = usePublicPoweredBy()
watchEffect(() => { poweredBy.value = job.value?.poweredBy !== false })

useSeoMeta({
  title: t('jobs.confirmation.metaTitle'),
  robots: 'noindex, nofollow',
})
</script>

<template>
  <NuxtLayout :name="layoutName">
    <!-- Premium design: the career-site theme the form was submitted on -->
    <PublicJobPremiumConfirmation v-if="isPremium && job" :job="job" />

    <!-- Classic design: a card in the neutral shell, styled like the form card -->
    <section v-else class="flex justify-center py-6 sm:py-12">
      <article class="w-full max-w-2xl overflow-hidden rounded-2xl border border-surface-200 bg-white shadow-sm dark:border-surface-800 dark:bg-surface-900">
        <div class="border-b border-surface-100 px-6 py-4 sm:px-9 dark:border-surface-800">
          <div class="inline-flex items-center gap-2 text-xs font-semibold text-success-700 dark:text-success-400">
            <span class="flex size-5 items-center justify-center rounded-full bg-success-100 dark:bg-success-950">
              <Check class="size-3" :stroke-width="2.5" />
            </span>
            {{ t('jobs.confirmation.received') }}
          </div>
        </div>

        <div class="px-6 py-9 sm:px-9 sm:py-11">
          <div class="max-w-lg">
            <h1 class="text-3xl font-bold leading-tight tracking-tight text-surface-900 sm:text-4xl dark:text-surface-50">
              {{ t('jobs.confirmation.title') }}
            </h1>

            <p class="mt-4 text-base leading-7 text-surface-600 dark:text-surface-300">
              <i18n-t v-if="job" :keypath="wordingKey('jobs.confirmation.thanksWithTitle')" tag="span">
                <template #title>
                  <strong class="font-semibold text-surface-900 dark:text-surface-100">{{ job.title }}</strong>
                </template>
              </i18n-t>
              <template v-else>{{ tw('jobs.confirmation.thanksPlain') }}</template>
            </p>
            <!-- Living application: the receipt email carries the manage link.
                 Not for open applications, which get their own acknowledgement. -->
            <p v-if="job?.livingApplications !== false && !job?.isOpenApplication" class="mt-3 text-sm leading-6 text-surface-500 dark:text-surface-400">
              {{ tw('jobs.confirmation.manageHint') }}
            </p>
          </div>
        </div>

        <div
          v-if="job"
          class="flex items-center gap-4 border-y border-surface-100 bg-surface-50 px-6 py-5 sm:px-9 dark:border-surface-800 dark:bg-surface-950/40"
        >
          <span class="flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-surface-200 bg-white shadow-sm dark:border-surface-700 dark:bg-surface-800">
            <img
              v-if="job.organizationLogo && !organizationLogoFailed"
              :src="job.organizationLogo"
              :alt="t('jobs.detail.companyLogoAlt', { name: job.organizationName })"
              class="size-full object-contain p-1.5"
              @error="organizationLogoFailed = true"
            >
            <Building2 v-else class="size-5 text-surface-500 dark:text-surface-300" />
          </span>
          <div class="min-w-0">
            <p class="truncate text-sm font-semibold text-surface-900 dark:text-surface-100">
              {{ job.title }}
            </p>
            <p class="mt-0.5 truncate text-sm text-surface-500 dark:text-surface-400">
              {{ job.organizationName }}
            </p>
          </div>
        </div>

        <div class="flex flex-col gap-5 px-6 py-6 sm:flex-row sm:items-center sm:justify-between sm:px-9">
          <div class="flex flex-wrap items-center gap-x-5 gap-y-3">
            <NuxtLink
              :to="$localePath('/jobs')"
              class="inline-flex items-center gap-2 text-sm font-semibold text-surface-600 transition-colors hover:text-surface-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 dark:text-surface-300 dark:hover:text-white dark:focus-visible:ring-offset-surface-900"
            >
              <BriefcaseBusiness class="size-4" />
              {{ tw('jobs.confirmation.browseMore') }}
            </NuxtLink>
            <a
              :href="config.public.marketingUrl"
              class="inline-flex items-center gap-2 text-sm font-medium text-surface-500 transition-colors hover:text-surface-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 dark:text-surface-400 dark:hover:text-surface-200 dark:focus-visible:ring-offset-surface-900"
            >
              <House class="size-4" />
              {{ t('jobs.confirmation.backHome') }}
            </a>
          </div>

          <NuxtLink
            v-if="job?.careerPageSlug"
            :to="careerHomePath(job.careerPageSlug)"
            class="group inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-brand-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-surface-900"
          >
            <span class="max-w-64 truncate">
              {{ tw('jobs.confirmation.backToCareerPage', { name: job.organizationName }) }}
            </span>
            <ArrowRight class="size-4 shrink-0 transition-transform group-hover:translate-x-0.5" />
          </NuxtLink>
        </div>
      </article>
    </section>
  </NuxtLayout>
</template>
