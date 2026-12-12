<script setup lang="ts">
import { ShieldCheck, ShieldAlert, ExternalLink, ChevronDown } from 'lucide-vue-next'

/** Grant wording in a grants workspace; recruiting copy otherwise. */
const { tw } = useAwardTerms()

/**
 * What the candidate was told before they applied, shown to the recruiter.
 *
 * This is the accountability half of GDPR Art. 5(2): the employer is the
 * controller and has to be able to demonstrate that the Art. 13 information was
 * given. Burying that in the database would satisfy the letter of it and none of
 * the point — a recruiter answering a candidate or Datatilsynet needs to see the
 * date, the version and the exact notice without asking us for a query.
 *
 * The record's IP address and user agent are stored but not rendered: they exist
 * so a disputed submission can be checked, not so every colleague with pipeline
 * access can see where an applicant sat.
 */
export interface ApplicationPrivacyNotice {
  noticeVersion: string
  acceptedAt: string | Date
  policyUrl: string | null
  policyText?: string | null
  aiScreeningDisclosed: boolean
  aiScreeningChoice: 'human_only' | 'allow'
}

const props = defineProps<{
  notice: ApplicationPrivacyNotice | null | undefined
}>()

// The controller is the org the recruiter is signed into, so name it from the
// session rather than making every call site pass it down.
const { t, locale } = useI18n()
const { activeOrg } = useCurrentOrg()

const acceptedAt = computed(() => {
  if (!props.notice) return null
  return new Date(props.notice.acceptedAt)
})

/** Full date *and* time: "accepted before submitting" is a claim about a moment. */
const acceptedAtLabel = computed(() => acceptedAt.value?.toLocaleString(locale.value, {
  year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit',
}) ?? null)

const employer = computed(() => activeOrg.value?.name?.trim() || t('dashboard.privacyPanel.yourOrganisation'))
</script>

<template>
  <div class="rounded-xl border border-surface-200/80 bg-white p-4 shadow-sm shadow-surface-900/[0.03] dark:border-surface-800/60 dark:bg-surface-900 dark:shadow-none">
    <details v-if="notice" class="group">
      <summary class="flex list-none items-start gap-2.5 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-brand-500 [&::-webkit-details-marker]:hidden">
        <span class="flex size-7 shrink-0 items-center justify-center rounded-lg bg-success-50 dark:bg-success-950/50">
          <ShieldCheck class="size-4 text-success-600 dark:text-success-400" />
        </span>
        <span class="min-w-0 flex-1">
          <span class="block text-sm font-medium text-surface-900 dark:text-surface-100">
            {{ tw('dashboard.privacyPanel.confirmed') }}
          </span>
          <span class="mt-0.5 block text-[13px] text-surface-500 dark:text-surface-400">
            {{ acceptedAtLabel }}
          </span>
        </span>
        <ChevronDown class="mt-1 size-4 shrink-0 text-surface-400 transition-transform duration-150 group-open:rotate-180 dark:text-surface-500" />
      </summary>

      <dl class="mt-4 space-y-2.5 text-[13px]">
        <div class="flex flex-wrap items-baseline gap-x-2">
          <dt class="w-40 shrink-0 text-surface-500 dark:text-surface-400">{{ $t('dashboard.privacyPanel.noticeVersion') }}</dt>
          <dd class="font-mono text-[12px] text-surface-800 dark:text-surface-200">{{ notice.noticeVersion }}</dd>
        </div>

        <div class="flex flex-wrap items-baseline gap-x-2">
          <dt class="w-40 shrink-0 text-surface-500 dark:text-surface-400">{{ $t('dashboard.privacyPanel.legalBasis') }}</dt>
          <dd class="min-w-0 flex-1 text-surface-800 dark:text-surface-200">
            {{ tw('dashboard.privacyPanel.legalBasisBody') }}
            <span class="text-surface-500 dark:text-surface-400">
              {{ $t('dashboard.privacyPanel.legalBasisNote') }}
            </span>
          </dd>
        </div>

        <div class="flex flex-wrap items-baseline gap-x-2">
          <dt class="w-40 shrink-0 text-surface-500 dark:text-surface-400">{{ $t('dashboard.privacyPanel.automatedScreening') }}</dt>
          <dd class="min-w-0 flex-1">
            <span v-if="notice.aiScreeningDisclosed" class="text-surface-800 dark:text-surface-200">
              {{ tw('dashboard.privacyPanel.screeningEnabled') }}
            </span>
            <span v-else class="text-surface-800 dark:text-surface-200">
              {{ tw('dashboard.privacyPanel.screeningDisabled') }}
              <span class="text-surface-500 dark:text-surface-400">
                {{ $t('dashboard.privacyPanel.screeningDisabledNote') }}
              </span>
            </span>
          </dd>
        </div>

        <div class="flex flex-wrap items-baseline gap-x-2">
          <dt class="w-40 shrink-0 text-surface-500 dark:text-surface-400">{{ $t('dashboard.privacyPanel.employerPolicy', { employer }) }}</dt>
          <dd class="min-w-0 flex-1">
            <a
              v-if="notice.policyUrl"
              :href="notice.policyUrl"
              target="_blank"
              rel="noopener noreferrer"
              class="inline-flex items-center gap-1 break-all text-brand-600 hover:underline dark:text-brand-400"
            >
              {{ notice.policyUrl }}
              <ExternalLink class="size-3 shrink-0" />
            </a>
            <span v-else class="text-surface-500 dark:text-surface-400">{{ $t('dashboard.privacyPanel.noPolicyUrl') }}</span>
          </dd>
        </div>

        <div v-if="notice.policyText" class="flex flex-wrap items-baseline gap-x-2">
          <dt class="w-40 shrink-0 text-surface-500 dark:text-surface-400">{{ $t('dashboard.privacyPanel.noticeTextShown') }}</dt>
          <dd class="min-w-0 flex-1">
            <!-- Snapshot taken at submit time. Editing the notice in settings
                 changes what the *next* applicant sees, never this record. -->
            <p class="whitespace-pre-wrap rounded-lg bg-surface-50 p-2.5 text-[12px] leading-relaxed text-surface-700 dark:bg-surface-800/60 dark:text-surface-300">
              {{ notice.policyText }}
            </p>
          </dd>
        </div>
      </dl>

      <p class="mt-3 border-t border-surface-100 pt-3 text-2xs leading-relaxed text-surface-400 dark:border-surface-800 dark:text-surface-500">
        {{ tw('dashboard.privacyPanel.ipNote') }}
      </p>
    </details>

    <!-- No record: applications submitted before the notice existed, and
         candidates a recruiter entered by hand, genuinely have nothing to show.
         Saying so beats an empty panel the recruiter has to interpret. -->
    <details v-else class="group">
      <summary class="flex list-none items-start gap-2.5 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-brand-500 [&::-webkit-details-marker]:hidden">
        <span class="flex size-7 shrink-0 items-center justify-center rounded-lg bg-surface-100 dark:bg-surface-800">
          <ShieldAlert class="size-4 text-surface-400 dark:text-surface-500" />
        </span>
        <span class="min-w-0 flex-1 text-sm font-medium text-surface-900 dark:text-surface-100">
          {{ $t('dashboard.privacyPanel.noRecord') }}
        </span>
        <ChevronDown class="mt-1 size-4 shrink-0 text-surface-400 transition-transform duration-150 group-open:rotate-180 dark:text-surface-500" />
      </summary>
      <p class="mt-3 pl-[38px] text-[13px] leading-relaxed text-surface-500 dark:text-surface-400">
        {{ tw('dashboard.privacyPanel.noRecordBody') }}
      </p>
    </details>
  </div>
</template>
