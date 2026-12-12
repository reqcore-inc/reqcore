<script setup lang="ts">
/**
 * The Art. 13 notice itself — everything inside the card on /jobs/:slug/privacy.
 *
 * Lives in its own component because the same notice is rendered in two skins:
 * the neutral Reqcore card for a classic job page, and the org's career-site
 * theme for a premium one (see PublicJobPremiumPrivacy). The words a candidate
 * is shown must not depend on which of the two it is, so there is one copy of
 * them; the theming is CSS over this markup.
 *
 * The wording is versioned: change the text here and bump
 * CANDIDATE_PRIVACY_NOTICE_VERSION in shared/legal.ts in the same commit, or the
 * version stored against past applicants stops meaning anything.
 */
import { Building2, ScrollText } from 'lucide-vue-next'

const props = defineProps<{
  /** The public job payload; null while it is still loading. */
  job: {
    title?: string
    privacyContactEmail?: string | null
    privacyPolicyText?: string | null
    privacyPolicyUrl?: string | null
    aiScreeningEnabled?: boolean
    automatedRejectionEnabled?: boolean
    /** Self-hosted instance: the org runs the software, Reqcore is not a processor. */
    selfHosted?: boolean
    retentionMonths?: number | null
    talentBankMonths?: number | null
    /** A grants workspace's program: the notice speaks of applications and programs. */
    workspaceMode?: 'recruiting' | 'grants' | null
  } | null
  /** Controller name, already defaulted to neutral wording by the caller. */
  organizationLabel: string
}>()
const { tw } = usePublicWording(() => props.job?.workspaceMode)

const { t } = useI18n()
</script>

<template>
  <article
    class="overflow-hidden rounded-2xl border border-surface-200 bg-white shadow-sm dark:border-surface-800 dark:bg-surface-900"
  >
    <header class="border-b border-surface-100 px-6 py-6 sm:px-8 dark:border-surface-800">
      <div class="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-surface-400">
        <ScrollText class="size-3.5" />
        {{ t('jobs.privacy.metaTitle') }}
      </div>
      <h1 class="mt-2 text-2xl font-bold leading-tight text-surface-950 dark:text-white">
        {{ t('jobs.privacy.title') }}
      </h1>
      <p class="mt-3 text-sm leading-6 text-surface-600 dark:text-surface-300">
        {{ t('jobs.privacy.intro', { jobTitle: job?.title ?? '', organization: organizationLabel }) }}
      </p>
    </header>

    <div class="divide-y divide-surface-100 dark:divide-surface-800">
      <!-- Controller -->
      <section class="px-6 py-6 sm:px-8">
        <h2 class="text-sm font-semibold text-surface-900 dark:text-surface-100">
          {{ t('jobs.privacy.controllerTitle') }}
        </h2>
        <p class="mt-2 text-sm leading-6 text-surface-600 dark:text-surface-300">
          {{ t('jobs.privacy.controllerBody', { organization: organizationLabel }) }}
        </p>
        <i18n-t
          v-if="job?.privacyContactEmail"
          keypath="jobs.privacy.controllerContact"
          tag="p"
          class="mt-2 text-sm leading-6 text-surface-600 dark:text-surface-300"
        >
          <template #organization>{{ organizationLabel }}</template>
          <template #email>
            <a :href="`mailto:${job.privacyContactEmail}`" class="text-brand-600 hover:underline">{{ job.privacyContactEmail }}</a>
          </template>
        </i18n-t>
        <p v-else class="mt-2 text-sm leading-6 text-surface-600 dark:text-surface-300">
          {{ tw('jobs.privacy.controllerNoContact', { organization: organizationLabel }) }}
        </p>
      </section>

      <!-- What is collected -->
      <section class="px-6 py-6 sm:px-8">
        <h2 class="text-sm font-semibold text-surface-900 dark:text-surface-100">
          {{ t('jobs.privacy.dataTitle') }}
        </h2>
        <p class="mt-2 text-sm leading-6 text-surface-600 dark:text-surface-300">
          {{ tw('jobs.privacy.dataBody') }}
        </p>
        <p class="mt-2 text-sm leading-6 text-surface-600 dark:text-surface-300">
          {{ t('jobs.privacy.dataSource') }}
        </p>
      </section>

      <!-- Purpose and legal basis -->
      <section class="px-6 py-6 sm:px-8">
        <h2 class="text-sm font-semibold text-surface-900 dark:text-surface-100">
          {{ t('jobs.privacy.purposeTitle') }}
        </h2>
        <p class="mt-2 text-sm leading-6 text-surface-600 dark:text-surface-300">
          {{ tw('jobs.privacy.purposeBody', { organization: organizationLabel }) }}
        </p>
      </section>

      <!-- Required data and consequences of omitting it -->
      <section class="px-6 py-6 sm:px-8">
        <h2 class="text-sm font-semibold text-surface-900 dark:text-surface-100">
          {{ t('jobs.privacy.requiredTitle') }}
        </h2>
        <p class="mt-2 text-sm leading-6 text-surface-600 dark:text-surface-300">
          {{ t('jobs.privacy.requiredBody') }}
        </p>
      </section>

      <!-- Automated screening — only when this job actually uses it -->
      <section v-if="job?.aiScreeningEnabled" class="px-6 py-6 sm:px-8">
        <h2 class="text-sm font-semibold text-surface-900 dark:text-surface-100">
          {{ t('retention.privacy.aiTitle') }}
        </h2>
        <p class="mt-2 text-sm leading-6 text-surface-600 dark:text-surface-300">
          {{ t('retention.privacy.aiBody', { organization: organizationLabel }) }}
        </p>
        <p class="mt-2 text-sm leading-6 text-surface-600 dark:text-surface-300">
          {{ tw('retention.privacy.aiHumanOversight', { organization: organizationLabel }) }}
        </p>
        <p v-if="job.privacyContactEmail" class="mt-2 text-sm leading-6 text-surface-600 dark:text-surface-300">
          {{ t('retention.privacy.aiContact', { organization: organizationLabel }) }}
        </p>
      </section>

      <!-- Automated rejection — a separate disclosure from the AI score
           because it is a different thing under the law: the score is
           decision support a recruiter reads, a knockout rule is a decision
           taken on submit with nobody in the loop (Art. 22). Rendered
           whenever the job has one enabled, whether or not AI scoring is. -->
      <section v-if="job?.automatedRejectionEnabled" class="px-6 py-6 sm:px-8">
        <h2 class="text-sm font-semibold text-surface-900 dark:text-surface-100">
          {{ t('jobs.privacy.automatedRejectionTitle') }}
        </h2>
        <p class="mt-2 text-sm leading-6 text-surface-600 dark:text-surface-300">
          {{ t('jobs.privacy.automatedRejectionBody', { organization: organizationLabel }) }}
        </p>
        <p class="mt-2 text-sm leading-6 text-surface-600 dark:text-surface-300">
          {{ t('jobs.privacy.automatedRejectionRights', { organization: organizationLabel }) }}
        </p>
      </section>

      <!-- Recipients -->
      <section class="px-6 py-6 sm:px-8">
        <h2 class="text-sm font-semibold text-surface-900 dark:text-surface-100">
          {{ t('jobs.privacy.recipientsTitle') }}
        </h2>
        <p class="mt-2 text-sm leading-6 text-surface-600 dark:text-surface-300">
          {{ tw(job?.selfHosted ? 'jobs.privacy.recipientsBodySelfHosted' : 'jobs.privacy.recipientsBody', { organization: organizationLabel }) }}
        </p>
        <p v-if="job?.aiScreeningEnabled" class="mt-2 text-sm leading-6 text-surface-600 dark:text-surface-300">
          {{ t('jobs.privacy.recipientsAi', { organization: organizationLabel }) }}
        </p>
      </section>

      <!-- Retention -->
      <section class="px-6 py-6 sm:px-8">
        <h2 class="text-sm font-semibold text-surface-900 dark:text-surface-100">
          {{ t('jobs.privacy.retentionTitle') }}
        </h2>
        <p class="mt-2 text-sm leading-6 text-surface-600 dark:text-surface-300">
          <template v-if="job?.retentionMonths">
            {{ tw('jobs.privacy.retentionWithMonths', { organization: organizationLabel, months: job.retentionMonths }) }}
          </template>
          <template v-else>
            {{ t('jobs.privacy.retentionUnset', { organization: organizationLabel }) }}
          </template>
        </p>
      </section>

      <!-- Talent bank (only when the org offers the opt-in) -->
      <section v-if="job?.talentBankMonths" class="px-6 py-6 sm:px-8">
        <h2 class="text-sm font-semibold text-surface-900 dark:text-surface-100">
          {{ t('jobs.privacy.talentBankTitle') }}
        </h2>
        <p class="mt-2 text-sm leading-6 text-surface-600 dark:text-surface-300">
          {{ tw('jobs.privacy.talentBankBody', { organization: organizationLabel, months: job.talentBankMonths }) }}
        </p>
        <p class="mt-2 text-sm leading-6 text-surface-600 dark:text-surface-300">
          {{ t('jobs.privacy.talentBankWithdraw', { organization: organizationLabel }) }}
        </p>
      </section>

      <!-- Rights -->
      <section class="px-6 py-6 sm:px-8">
        <h2 class="text-sm font-semibold text-surface-900 dark:text-surface-100">
          {{ t('jobs.privacy.rightsTitle') }}
        </h2>
        <p class="mt-2 text-sm leading-6 text-surface-600 dark:text-surface-300">
          {{ t('jobs.privacy.rightsIntro', { organization: organizationLabel }) }}
        </p>
        <ul class="mt-2 list-disc space-y-1 pl-5 text-sm leading-6 text-surface-600 dark:text-surface-300">
          <li>{{ t('jobs.privacy.rightsAccess') }}</li>
          <li>{{ t('jobs.privacy.rightsRectify') }}</li>
          <li>{{ t('jobs.privacy.rightsErase') }}</li>
          <li>{{ t('jobs.privacy.rightsRestrict') }}</li>
          <li>{{ t('jobs.privacy.rightsObject') }}</li>
          <li>{{ t('jobs.privacy.rightsPortability') }}</li>
        </ul>
        <p class="mt-2 text-sm leading-6 text-surface-600 dark:text-surface-300">
          {{ t('jobs.privacy.rightsResponse') }}
        </p>
      </section>

      <!-- Complaints -->
      <section class="px-6 py-6 sm:px-8">
        <h2 class="text-sm font-semibold text-surface-900 dark:text-surface-100">
          {{ t('jobs.privacy.complaintTitle') }}
        </h2>
        <p class="mt-2 text-sm leading-6 text-surface-600 dark:text-surface-300">
          {{ t('jobs.privacy.complaintBody', { organization: organizationLabel }) }}
        </p>
        <p class="mt-2 text-sm">
          <a
            href="https://www.datatilsynet.no/en/about-us/contact-us/"
            target="_blank"
            rel="noopener noreferrer"
            class="text-brand-600 hover:underline"
          >{{ t('jobs.privacy.complaintLink') }}</a>
        </p>
      </section>

      <!-- The org's own notice, verbatim, when they wrote one -->
      <section class="bg-surface-50/70 px-6 py-6 sm:px-8 dark:bg-surface-950/35">
        <h2 class="flex items-center gap-2 text-sm font-semibold text-surface-900 dark:text-surface-100">
          <Building2 class="size-4 text-surface-400" />
          {{ t('jobs.privacy.orgNoticeTitle', { organization: organizationLabel }) }}
        </h2>
        <p class="mt-2 whitespace-pre-line text-sm leading-6 text-surface-600 dark:text-surface-300">
          <template v-if="job?.privacyPolicyText">{{ job.privacyPolicyText }}</template>
          <template v-else>{{ tw('retention.privacy.defaultNoticeFallback', { organization: organizationLabel }) }}</template>
        </p>
        <p v-if="job?.privacyPolicyUrl" class="mt-2 text-sm">
          <a
            :href="job.privacyPolicyUrl"
            target="_blank"
            rel="noopener noreferrer"
            class="text-brand-600 hover:underline"
          >{{ t('retention.privacy.policyLink') }}</a>
        </p>
      </section>

      <!-- Reqcore's own processor identity. Self-hosted, there is none: the org
           runs the software and Reqcore's hosted-service policy does not apply. -->
      <section class="px-6 py-6 sm:px-8">
        <h2 class="text-sm font-semibold text-surface-900 dark:text-surface-100">
          {{ t('jobs.privacy.processorTitle') }}
        </h2>
        <p v-if="job?.selfHosted" class="mt-2 text-sm leading-6 text-surface-600 dark:text-surface-300">
          {{ t('jobs.privacy.processorSelfHosted', { organization: organizationLabel }) }}
        </p>
        <p v-else class="mt-2 text-sm leading-6 text-surface-600 dark:text-surface-300">
          {{ tw('retention.privacy.processorNotice', { organization: organizationLabel }) }}
          <a
            href="https://reqcore.com/docs/legal/privacy-policy"
            target="_blank"
            rel="noopener noreferrer"
            class="text-brand-600 hover:underline"
          >{{ t('retention.privacy.processorLink') }}</a>
        </p>
      </section>
    </div>
  </article>
</template>
