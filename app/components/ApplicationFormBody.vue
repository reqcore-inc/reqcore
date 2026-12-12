<script setup lang="ts">
import type { ApplicantFileKind } from '~~/shared/applicant-file-kinds'
/**
 * Presentational application form — the single source of truth for how the
 * candidate-facing application renders. Used in two modes:
 *
 *  - `live`    : the real, interactive form on /jobs/[slug]/apply.
 *  - `preview` : a non-interactive replica shown inside the recruiter's
 *                application builder. Fields are inert; clicking a field group
 *                emits `edit-field` so the builder can open the matching editor.
 *
 * Keeping both modes in one component is deliberate: the recruiter preview can
 * never drift from what candidates actually see, because there is only one
 * layout. State, validation and submission live in the parent — this component
 * is purely presentation plus two-way value binding.
 */
import { visibleQuestionIds, type QuestionCondition } from '~~/shared/question-conditions'
import { DRAFT_RESUME_KEY } from '~~/shared/application-drafts'
import { DEFAULT_UPLOAD_LIMIT_MB } from '~~/shared/upload-limits'
import type { ApplicationDraftState } from '~/composables/useApplicationDraft'

type Question = {
  id: string
  type: string
  label: string
  description?: string | null
  required: boolean
  options?: string[] | null
  /** Branching rule — see shared/question-conditions.ts. */
  showIf?: QuestionCondition | null
  /** File-upload questions: the kinds of file allowed (null = PDF and Word). */
  fileKinds?: ApplicantFileKind[] | null
}

const props = withDefaults(defineProps<{
  job: {
    phoneRequirement?: 'hidden' | 'optional' | 'required'
    /**
     * Whether the CV upload is hidden, offered, or demanded. Three states like
     * the phone field: "not required" must not mean "cannot be attached".
     */
    resumeRequirement?: 'hidden' | 'optional' | 'required'
    requireCoverLetter?: boolean
    aiScreeningEnabled?: boolean
    /**
     * True when a knockout rule can reject on submit. Folded into the same
     * acknowledgement line as AI screening: from the applicant's side both are
     * "something automated happens to what I am about to send", and the
     * privacy page separates them.
     */
    automatedRejectionEnabled?: boolean
    /** Months an opted-in applicant stays on file; null/absent hides the box. */
    talentBankMonths?: number | null
    /**
     * True on the org's open application, where the opt-in stops being
     * optional. There is no vacancy behind a speculative application, so the
     * pre-contractual basis that carries a normal one is not available and
     * consent is the only basis for keeping the CV — untick it and there is
     * nothing lawful to do with the submission. See shared/open-application.ts.
     */
    isOpenApplication?: boolean
    /** Days the employer promises to reply within. Shown next to the opt-in. */
    openApplicationResponseDays?: number | null
    /** The org's applicant file-size cap in MB; absent means the default. */
    maxUploadMb?: number
    /** A grants workspace's program: field labels use grant wording. */
    workspaceMode?: 'recruiting' | 'grants' | null
    questions?: Question[]
  }
  /**
   * `edit`: the applicant's own manage page (living application). Email is
   * read-only (it identifies them), the privacy and talent-bank boxes are not
   * asked again, the résumé shows the file on record, and the button saves.
   */
  mode?: 'live' | 'preview' | 'edit'
  /** Edit mode: the résumé already on file, shown until a new one is chosen. */
  currentResume?: { filename: string } | null
  /**
   * Live mode: the save-and-continue-later state. Absent hides the button
   * (preview, edit, and any embed that does not offer drafts).
   */
  draft?: ApplicationDraftState | null
  /** Question id → 0..1 while that question's file is uploading. */
  uploadProgress?: Record<string, number>
  errors?: Record<string, string>
  submitError?: string | null
  isSubmitting?: boolean
  /** Link to the Art. 13 notice at /jobs/:slug/privacy. Absent in preview,
   *  where there is no published job to point at yet. */
  privacyHref?: string
}>(), {
  mode: 'live',
  errors: () => ({}),
  submitError: null,
  isSubmitting: false,
  privacyHref: undefined,
  currentResume: null,
  draft: null,
})

const emit = defineEmits<{
  (e: 'file-selected', questionId: string, file: File | null): void
  (e: 'clear-error', key: string): void
  (e: 'submit'): void
  /** Preview mode: the recruiter clicked a field group to edit it. */
  (e: 'edit-field', field: string): void
  /** Live mode: "Save and continue later". */
  (e: 'save-draft'): void
}>()
const { tw } = usePublicWording(() => props.job.workspaceMode)

const form = defineModel<{
  firstName: string
  lastName: string
  email: string
  phone: string
  website: string
}>('form', { required: true })
const responses = defineModel<Record<string, string | string[] | number | boolean>>('responses', { required: true })
const resume = defineModel<File | null>('resume', { default: null })
const coverLetter = defineModel<string>('coverLetter', { default: '' })
/**
 * Confirmation that the candidate read the privacy notice. Lives here rather
 * than beside the submit button in the page, so the recruiter's preview shows
 * the same gate candidates hit — the whole point of one shared component.
 */
const privacyAccepted = defineModel<boolean>('privacyAccepted', { default: false })
/**
 * Optional, unticked by default, never gates submit: the talent-bank opt-in is
 * consent in the GDPR sense and has to be freely given, which it would not be
 * if it stood between the candidate and the application.
 */
const talentBankOptIn = defineModel<boolean>('talentBankOptIn', { default: false })

const { t, locale } = useI18n()

const isPreview = computed(() => props.mode === 'preview')
const isEdit = computed(() => props.mode === 'edit')
const maxUploadMb = computed(() => props.job.maxUploadMb ?? DEFAULT_UPLOAD_LIMIT_MB)

/**
 * The submit button is only ever dead while a submission is in flight.
 *
 * It used to be disabled until the privacy box was ticked, which failed the
 * candidate twice: a pale button with no explanation of what was missing, and —
 * because the browser suppresses implicit submission when the form's default
 * button is disabled — a form where pressing Enter in a field did nothing at
 * all. Let the click through and `validate()` in the parent says what is
 * missing, next to the thing that is missing. The endpoint refuses a
 * submission without the confirmation regardless; a `disabled` attribute never
 * proved anything about a public form.
 */
const canSubmit = computed(() => !props.isSubmitting)

/**
 * The questions this applicant is being asked right now. A conditional
 * question appears the moment the answer it waits for is given and goes again
 * if that answer changes. The recruiter's preview shows every question (each
 * conditional one labelled), since a preview with nothing filled in would
 * otherwise hide exactly the questions they are trying to check.
 */
const shownQuestions = computed(() => {
  const questions = props.job.questions ?? []
  if (isPreview.value) return questions
  const visible = visibleQuestionIds(questions, responses.value)
  return questions.filter(q => visible.has(q.id))
})

function conditionHint(q: Question): string | null {
  if (!q.showIf) return null
  const trigger = props.job.questions?.find(other => other.id === q.showIf!.questionId)
  return trigger ? t('jobs.form.conditionalHint', { question: trigger.label }) : null
}

/** The CV kept with a saved draft, shown until the applicant picks another. */
const draftResume = computed(() => (props.draft ? props.draft.files[DRAFT_RESUME_KEY] ?? null : null))

const showDraftControls = computed(() => props.mode === 'live' && !!props.draft)

const draftStatusText = computed(() => {
  const d = props.draft
  if (!d?.active) return null
  if (d.status === 'saving') return t('jobs.apply.draft.saving')
  if (d.status === 'error') return t('jobs.apply.draft.saveError')
  if (d.savedAt) {
    return t('jobs.apply.draft.savedAt', {
      time: d.savedAt.toLocaleTimeString(locale.value, { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
    })
  }
  return null
})

/** Answers to the button sit next to it; what happened on arrival sits on top. */
const draftNoticeNearButton = computed(() =>
  props.draft?.notice?.kind === 'created' || props.draft?.notice?.kind === 'emailed')

const draftNoticeText = computed(() => {
  const n = props.draft?.notice
  if (!n) return null
  switch (n.kind) {
    case 'created': return t('jobs.apply.draft.noticeCreated', { email: n.email })
    case 'emailed': return t('jobs.apply.draft.noticeEmailed', { email: n.email })
    case 'restored': return t('jobs.apply.draft.noticeRestored')
    case 'expired': return t('jobs.apply.draft.noticeExpired')
    case 'gone': return t('jobs.apply.draft.noticeGone')
    case 'closed': return t('jobs.apply.draft.noticeClosed')
  }
  return null
})

/** In preview mode, clicking a field group edits it instead of focusing the input. */
function onFieldClick(field: string) {
  if (isPreview.value) emit('edit-field', field)
}
</script>

<template>
  <!-- Application form card -->
  <div class="rounded-2xl border border-surface-200 dark:border-surface-800 bg-white dark:bg-surface-900 shadow-sm overflow-hidden">
    <!-- Card header -->
    <div class="border-b border-surface-100 dark:border-surface-800 px-6 sm:px-8 py-5">
      <h2 class="text-base font-semibold text-surface-900 dark:text-surface-100">{{ isEdit ? t('jobs.manage.cardTitle') : t('jobs.form.cardTitle') }}</h2>
      <i18n-t keypath="jobs.form.requiredHint" tag="p" class="mt-0.5 text-sm text-surface-500">
        <template #mark><span class="text-danger-500">*</span></template>
      </i18n-t>
    </div>

    <div class="px-6 sm:px-8 py-6 sm:py-8">
      <!-- Server error banner -->
      <div
        v-if="submitError"
        class="rounded-xl border border-danger-200 dark:border-danger-800 bg-danger-50 dark:bg-danger-950/50 px-4 py-3 text-sm text-danger-700 dark:text-danger-400 mb-6 flex items-start gap-3"
        role="alert"
      >
        <svg class="mt-0.5 size-4 shrink-0 text-danger-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
        </svg>
        <span>{{ submitError }}</span>
      </div>

      <!-- Saved-draft notice: what just happened to "save and continue later" -->
      <div
        v-if="showDraftControls && draftNoticeText && !draftNoticeNearButton"
        class="mb-6 rounded-xl border px-4 py-3 text-sm"
        :class="draft?.notice?.kind === 'expired' || draft?.notice?.kind === 'gone' || draft?.notice?.kind === 'closed'
          ? 'border-warning-200 dark:border-warning-800 bg-warning-50 dark:bg-warning-950/40 text-warning-800 dark:text-warning-300'
          : 'border-success-200 dark:border-success-900/60 bg-success-50 dark:bg-success-950/40 text-success-800 dark:text-success-300'"
        role="status"
      >
        {{ draftNoticeText }}
      </div>

      <!-- `novalidate`: the parent validates every field in one pass and
           scrolls to the first problem. Left to the browser, only the fields
           that happen to carry `required` would be checked, with a native
           bubble that skips the name and email at the top. -->
      <form
        class="space-y-5"
        :class="isPreview ? 'select-none' : ''"
        novalidate
        @submit.prevent="emit('submit')"
      >
        <!-- Honeypot (hidden from humans). Named so no browser autofill
             heuristic matches it: as "website" it was being filled in for
             real candidates, whose applications were then dropped as spam. -->
        <div class="absolute -left-[9999px]" aria-hidden="true">
          <label for="hp-leave-empty">Leave this field empty</label>
          <input id="hp-leave-empty" v-model="form.website" name="hp-leave-empty" type="text" tabindex="-1" autocomplete="off" />
        </div>

        <!-- Name row -->
        <div
          class="grid grid-cols-1 sm:grid-cols-2 gap-4"
          :class="isPreview ? 'cursor-pointer rounded-xl ring-offset-2 ring-offset-white dark:ring-offset-surface-900 hover:ring-2 hover:ring-brand-300 dark:hover:ring-brand-700 transition-shadow' : ''"
          @click="onFieldClick('name')"
        >
          <!-- First Name -->
          <div>
            <label for="firstName" class="block text-sm font-medium text-surface-700 dark:text-surface-300 mb-1.5">
              {{ t('jobs.form.firstName') }} <span class="text-danger-500">*</span>
            </label>
            <input
              id="firstName"
              v-model="form.firstName"
              type="text"
              maxlength="100"
              :placeholder="t('jobs.form.firstNamePlaceholder')"
              autocomplete="given-name"
              :tabindex="isPreview ? -1 : undefined"
              :aria-invalid="errors.firstName ? 'true' : undefined"
              :aria-describedby="errors.firstName ? 'firstName-error' : undefined"
              :class="[
                'w-full rounded-xl border px-3.5 py-2.5 text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-800 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors',
                errors.firstName ? 'border-danger-300 dark:border-danger-700 focus:ring-danger-500 focus:border-danger-500' : 'border-surface-300 dark:border-surface-700',
                isPreview ? 'pointer-events-none' : '',
              ]"
            />
            <p v-if="errors.firstName" id="firstName-error" class="mt-1.5 flex items-center gap-1 text-xs text-danger-600 dark:text-danger-400">
              <svg class="size-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
              {{ errors.firstName }}
            </p>
          </div>

          <!-- Last Name -->
          <div>
            <label for="lastName" class="block text-sm font-medium text-surface-700 dark:text-surface-300 mb-1.5">
              {{ t('jobs.form.lastName') }} <span class="text-danger-500">*</span>
            </label>
            <input
              id="lastName"
              v-model="form.lastName"
              type="text"
              maxlength="100"
              :placeholder="t('jobs.form.lastNamePlaceholder')"
              autocomplete="family-name"
              :tabindex="isPreview ? -1 : undefined"
              :aria-invalid="errors.lastName ? 'true' : undefined"
              :aria-describedby="errors.lastName ? 'lastName-error' : undefined"
              :class="[
                'w-full rounded-xl border px-3.5 py-2.5 text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-800 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors',
                errors.lastName ? 'border-danger-300 dark:border-danger-700 focus:ring-danger-500 focus:border-danger-500' : 'border-surface-300 dark:border-surface-700',
                isPreview ? 'pointer-events-none' : '',
              ]"
            />
            <p v-if="errors.lastName" id="lastName-error" class="mt-1.5 flex items-center gap-1 text-xs text-danger-600 dark:text-danger-400">
              <svg class="size-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
              {{ errors.lastName }}
            </p>
          </div>
        </div>

        <!-- Email -->
        <div
          :class="isPreview ? 'cursor-pointer rounded-xl ring-offset-2 ring-offset-white dark:ring-offset-surface-900 hover:ring-2 hover:ring-brand-300 dark:hover:ring-brand-700 transition-shadow' : ''"
          @click="onFieldClick('email')"
        >
          <label for="email" class="block text-sm font-medium text-surface-700 dark:text-surface-300 mb-1.5">
            {{ t('jobs.form.email') }} <span class="text-danger-500">*</span>
          </label>
          <input
            id="email"
            v-model="form.email"
            type="email"
            maxlength="254"
            :placeholder="t('jobs.form.emailPlaceholder')"
            autocomplete="email"
            :readonly="isEdit"
            :tabindex="isPreview ? -1 : undefined"
            :aria-invalid="errors.email ? 'true' : undefined"
            :aria-describedby="errors.email ? 'email-error' : undefined"
            :class="[
              'w-full rounded-xl border px-3.5 py-2.5 text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-800 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors',
              errors.email ? 'border-danger-300 dark:border-danger-700 focus:ring-danger-500 focus:border-danger-500' : 'border-surface-300 dark:border-surface-700',
              isPreview ? 'pointer-events-none' : '',
              isEdit ? 'cursor-default bg-surface-50! text-surface-600 focus:ring-0! dark:bg-surface-800/60! dark:text-surface-300' : '',
            ]"
          />
          <p v-if="isEdit" class="mt-1.5 text-xs text-surface-500">{{ t('jobs.manage.emailLocked') }}</p>
          <p v-if="errors.email" id="email-error" class="mt-1.5 flex items-center gap-1 text-xs text-danger-600 dark:text-danger-400">
            <svg class="size-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
            {{ errors.email }}
          </p>
        </div>

        <!-- Phone -->
        <div
          v-if="job.phoneRequirement !== 'hidden'"
          :class="isPreview ? 'cursor-pointer rounded-xl ring-offset-2 ring-offset-white dark:ring-offset-surface-900 hover:ring-2 hover:ring-brand-300 dark:hover:ring-brand-700 transition-shadow' : ''"
          @click="onFieldClick('phone')"
        >
          <label for="phone" class="block text-sm font-medium text-surface-700 dark:text-surface-300 mb-1.5">
            {{ t('jobs.form.phone') }}
            <span v-if="job.phoneRequirement === 'required'" class="text-danger-500">*</span>
            <span v-else class="text-surface-400 font-normal text-xs">{{ t('jobs.form.optional') }}</span>
          </label>
          <input
            id="phone"
            v-model="form.phone"
            type="tel"
            maxlength="50"
            :placeholder="t('jobs.form.phonePlaceholder')"
            autocomplete="tel"
            :tabindex="isPreview ? -1 : undefined"
            :aria-invalid="errors.phone ? 'true' : undefined"
            :aria-describedby="errors.phone ? 'phone-error' : undefined"
            @input="emit('clear-error', 'phone')"
            :class="[
              'w-full rounded-xl border px-3.5 py-2.5 text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-800 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors',
              errors.phone ? 'border-danger-300 dark:border-danger-700 focus:ring-danger-500 focus:border-danger-500' : 'border-surface-300 dark:border-surface-700',
              isPreview ? 'pointer-events-none' : '',
            ]"
          />
          <p v-if="errors.phone" id="phone-error" class="mt-1.5 flex items-center gap-1 text-xs text-danger-600 dark:text-danger-400">
            <svg class="size-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
            {{ errors.phone }}
          </p>
        </div>

        <!-- Resume / Cover Letter uploads -->
        <template v-if="job.resumeRequirement !== 'hidden' || job.requireCoverLetter">
          <div class="border-t border-surface-100 dark:border-surface-800 pt-5 space-y-5">
            <!-- Resume -->
            <div
              v-if="job.resumeRequirement !== 'hidden'"
              :class="isPreview ? 'cursor-pointer rounded-xl ring-offset-2 ring-offset-white dark:ring-offset-surface-900 hover:ring-2 hover:ring-brand-300 dark:hover:ring-brand-700 transition-shadow' : ''"
              @click="onFieldClick('resume')"
            >
              <label for="resume" class="block text-sm font-medium text-surface-700 dark:text-surface-300 mb-1.5">
                {{ tw('jobs.form.resume') }}
                <span v-if="job.resumeRequirement === 'required'" class="text-danger-500">*</span>
                <span v-else class="text-surface-400 font-normal text-xs">{{ t('jobs.form.optional') }}</span>
              </label>
              <div
                class="relative flex items-center gap-3 rounded-xl border border-dashed px-4 py-3 transition-colors"
                :class="errors.resume
                  ? 'border-danger-300 dark:border-danger-700 bg-danger-50/50 dark:bg-danger-950/20'
                  : 'border-surface-300 dark:border-surface-700 bg-surface-50 dark:bg-surface-800/50'
                "
              >
                <svg class="size-5 shrink-0 text-surface-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/>
                  <polyline points="14 2 14 8 20 8"/>
                </svg>
                <div class="flex-1 min-w-0">
                  <template v-if="resume">
                    <p class="text-sm text-surface-900 dark:text-surface-100 truncate">{{ resume.name }}</p>
                    <p v-if="isEdit && currentResume" class="text-xs text-surface-500 truncate">{{ t('jobs.manage.replacesFile', { file: currentResume.filename }) }}</p>
                  </template>
                  <template v-else-if="isEdit && currentResume">
                    <p class="text-sm text-surface-900 dark:text-surface-100 truncate">{{ currentResume.filename }}</p>
                    <p class="text-xs text-surface-500">{{ t('jobs.manage.currentFile') }}</p>
                  </template>
                  <template v-else-if="draftResume">
                    <p class="text-sm text-surface-900 dark:text-surface-100 truncate">{{ draftResume.filename }}</p>
                    <p class="text-xs text-surface-500">{{ t('jobs.apply.draft.fileKept') }}</p>
                  </template>
                  <p v-else class="text-sm text-surface-500">{{ t('jobs.form.resumeHelp', { max: maxUploadMb }) }}</p>
                </div>
                <label
                  for="resume"
                  class="shrink-0 rounded-lg bg-white dark:bg-surface-700 border border-surface-200 dark:border-surface-600 px-3 py-1.5 text-xs font-medium text-surface-700 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-600 transition-colors"
                  :class="isPreview ? 'pointer-events-none' : 'cursor-pointer'"
                >
                  {{ resume || (isEdit && currentResume) || draftResume ? (isEdit ? t('jobs.manage.replace') : t('jobs.form.change')) : t('jobs.form.chooseFile') }}
                </label>
                <input
                  id="resume"
                  type="file"
                  accept=".pdf,.doc,.docx"
                  class="sr-only"
                  :disabled="isPreview"
                  :aria-invalid="errors.resume ? 'true' : undefined"
                  :aria-describedby="errors.resume ? 'resume-error' : undefined"
                  @change="(e: Event) => { const t = e.target as HTMLInputElement; resume = t.files?.[0] ?? null; emit('clear-error', 'resume') }"
                />
              </div>
              <p v-if="errors.resume" id="resume-error" class="mt-1.5 flex items-center gap-1 text-xs text-danger-600 dark:text-danger-400">
                <svg class="size-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
                {{ errors.resume }}
              </p>
            </div>

            <!-- Cover Letter -->
            <div
              v-if="job.requireCoverLetter"
              :class="isPreview ? 'cursor-pointer rounded-xl ring-offset-2 ring-offset-white dark:ring-offset-surface-900 hover:ring-2 hover:ring-brand-300 dark:hover:ring-brand-700 transition-shadow' : ''"
              @click="onFieldClick('coverLetter')"
            >
              <label for="coverLetterText" class="block text-sm font-medium text-surface-700 dark:text-surface-300 mb-1.5">
                {{ t('jobs.form.coverLetter') }} <span class="text-danger-500">*</span>
              </label>
              <textarea
                id="coverLetterText"
                v-model="coverLetter"
                rows="6"
                maxlength="10000"
                :placeholder="t('jobs.form.coverLetterPlaceholder')"
                :tabindex="isPreview ? -1 : undefined"
                :aria-invalid="errors.coverLetter ? 'true' : undefined"
                :aria-describedby="errors.coverLetter ? 'coverLetter-error' : undefined"
                :class="[
                  'w-full rounded-xl border px-4 py-3 text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-800 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors',
                  errors.coverLetter ? 'border-danger-300 dark:border-danger-700' : 'border-surface-300 dark:border-surface-700',
                  isPreview ? 'pointer-events-none' : '',
                ]"
                @input="emit('clear-error', 'coverLetter')"
              />
              <p v-if="errors.coverLetter" id="coverLetter-error" class="mt-1.5 flex items-center gap-1 text-xs text-danger-600 dark:text-danger-400">
                <svg class="size-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
                {{ errors.coverLetter }}
              </p>
              <p v-else class="mt-1.5 text-xs text-surface-500">{{ t('jobs.form.coverLetterMax') }}</p>
            </div>
          </div>
        </template>

        <!-- Custom questions -->
        <template v-if="job.questions && job.questions.length > 0">
          <div class="border-t border-surface-100 dark:border-surface-800 pt-5">
            <p class="text-sm font-medium text-surface-700 dark:text-surface-300 mb-4">{{ t('jobs.form.additionalQuestions') }}</p>
            <div class="space-y-5">
              <div
                v-for="q in shownQuestions"
                :key="q.id"
                :class="isPreview ? 'cursor-pointer rounded-xl ring-offset-2 ring-offset-white dark:ring-offset-surface-900 hover:ring-2 hover:ring-brand-300 dark:hover:ring-brand-700 transition-shadow' : ''"
                @click="onFieldClick(`question:${q.id}`)"
              >
                <p
                  v-if="isPreview && conditionHint(q)"
                  class="mb-1.5 inline-flex items-center gap-1 rounded-full bg-info-50 dark:bg-info-950/40 px-2 py-0.5 text-2xs font-medium text-info-700 dark:text-info-300"
                >
                  {{ conditionHint(q) }}
                </p>
                <div :class="isPreview ? 'pointer-events-none' : ''">
                  <DynamicField
                    v-model="responses[q.id]"
                    :question="q"
                    :error="errors[`q-${q.id}`]"
                    :saved-file-name="draft?.files[q.id]?.filename ?? null"
                    :max-upload-mb="maxUploadMb"
                    :upload-progress="uploadProgress?.[q.id] ?? null"
                    @file-selected="(id: string, file: File | null) => emit('file-selected', id, file)"
                  />
                </div>
              </div>
            </div>
          </div>
        </template>

        <!-- Required acknowledgement of the notice shown to the applicant. This
             records receipt; it is deliberately not presented as consent.
             Not asked again when the applicant edits: it was recorded on submit. -->
        <div v-if="!isEdit" class="border-t border-surface-100 dark:border-surface-800 pt-5">
          <label
            class="flex items-start gap-2.5"
            :class="[
              isPreview ? 'pointer-events-none' : 'cursor-pointer',
            ]"
          >
            <input
              id="privacyAccepted"
              v-model="privacyAccepted"
              type="checkbox"
              required
              :disabled="isPreview"
              :tabindex="isPreview ? -1 : undefined"
              :aria-invalid="errors.privacyAccepted ? 'true' : undefined"
              :aria-describedby="errors.privacyAccepted ? 'privacyAccepted-error' : undefined"
              class="mt-0.5 size-4 shrink-0 accent-brand-600"
              :class="isPreview ? '' : 'cursor-pointer'"
              @change="emit('clear-error', 'privacyAccepted')"
            />
            <span class="text-sm leading-5 text-surface-700 dark:text-surface-300">
              {{ t(job.aiScreeningEnabled || job.automatedRejectionEnabled ? 'jobs.form.privacyAcknowledgementAutomated' : 'jobs.form.privacyAcknowledgement') }}
              <span class="text-danger-500">*</span>
              <NuxtLink
                v-if="privacyHref"
                :to="privacyHref"
                target="_blank"
                rel="noopener noreferrer"
                class="ml-1 text-brand-600 underline underline-offset-2 hover:text-brand-700 dark:text-brand-400 dark:hover:text-brand-300"
                @click.stop
              >{{ t('jobs.form.privacyConsentLink') }}</NuxtLink>
            </span>
          </label>
          <p v-if="errors.privacyAccepted" id="privacyAccepted-error" class="mt-1.5 flex items-center gap-1 text-xs text-danger-600 dark:text-danger-400">
            <svg class="size-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
            {{ errors.privacyAccepted }}
          </p>

          <!-- Talent bank opt-in. Separate from the acknowledgement above on
               purpose: that one records receipt, this one is real consent to
               be kept on file after the process ends.

               Optional on a role, because consent standing between someone and
               a job application would not be freely given. Required on an open
               application, because there is no vacancy behind it and therefore
               no other basis on which the CV could be kept at all — the
               required mark says so, and the help text explains it. -->
          <label
            v-if="job.talentBankMonths"
            class="mt-4 flex items-start gap-2.5"
            :class="[isPreview ? 'pointer-events-none' : 'cursor-pointer']"
          >
            <input
              id="talentBankOptIn"
              v-model="talentBankOptIn"
              type="checkbox"
              :required="job.isOpenApplication && !isPreview"
              :disabled="isPreview"
              :tabindex="isPreview ? -1 : undefined"
              :aria-invalid="errors.talentBankOptIn ? 'true' : undefined"
              :aria-describedby="errors.talentBankOptIn ? 'talentBankOptIn-error' : undefined"
              class="mt-0.5 size-4 shrink-0 accent-brand-600"
              :class="isPreview ? '' : 'cursor-pointer'"
            />
            <span class="text-sm leading-5 text-surface-700 dark:text-surface-300">
              {{ t('jobs.form.talentBankOptIn', { months: job.talentBankMonths }) }}
              <span v-if="job.isOpenApplication" class="text-danger-500">*</span>
              <span class="block text-xs text-surface-500 dark:text-surface-400 mt-0.5">
                {{
                  job.isOpenApplication
                    ? tw('jobs.form.openApplicationConsentHelp', { months: job.talentBankMonths })
                    : t('jobs.form.talentBankOptInHelp')
                }}
              </span>
              <span
                v-if="job.isOpenApplication && job.openApplicationResponseDays"
                class="block text-xs text-surface-500 dark:text-surface-400 mt-1"
              >
                {{ t('jobs.form.openApplicationResponsePromise', { days: job.openApplicationResponseDays }) }}
              </span>
            </span>
          </label>
          <p v-if="errors.talentBankOptIn" id="talentBankOptIn-error" class="mt-1.5 flex items-center gap-1 text-xs text-danger-600 dark:text-danger-400">
            <svg class="size-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
            {{ errors.talentBankOptIn }}
          </p>
        </div>

        <!-- Submit row -->
        <div class="border-t border-surface-100 dark:border-surface-800 pt-5 flex flex-col sm:flex-row sm:items-center gap-3">
          <button
            type="submit"
            :disabled="!canSubmit || isPreview"
            :tabindex="isPreview ? -1 : undefined"
            class="inline-flex items-center justify-center gap-2 rounded-xl bg-brand-600 px-7 py-3 text-sm font-semibold text-white shadow-sm hover:bg-brand-700 active:scale-[0.98] disabled:opacity-50 transition-all"
            :class="isPreview ? 'pointer-events-none' : ''"
          >
            <!-- Spinner -->
            <svg
              v-if="isSubmitting"
              class="size-4 animate-spin"
              xmlns="http://www.w3.org/2000/svg"
              fill="none"
              viewBox="0 0 24 24"
            >
              <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4" />
              <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
            </svg>
            <template v-if="isEdit">{{ isSubmitting ? t('jobs.manage.saving') : t('jobs.manage.save') }}</template>
            <template v-else>{{ isSubmitting ? t('jobs.form.submitting') : t('jobs.form.submit') }}</template>
          </button>
          <button
            v-if="showDraftControls"
            type="button"
            class="btn btn-secondary"
            :disabled="isSubmitting || draft?.starting || draft?.status === 'saving'"
            @click="emit('save-draft')"
          >
            {{ draft?.active ? t('jobs.apply.draft.saveNow') : t('jobs.apply.draft.saveForLater') }}
          </button>
          <p class="text-xs text-surface-400" aria-live="polite">
            <template v-if="showDraftControls && draftStatusText">{{ draftStatusText }}</template>
            <template v-else>{{ isEdit ? tw('jobs.manage.recruiterSeesChanges') : t('jobs.form.confidential') }}</template>
          </p>
        </div>
        <p
          v-if="showDraftControls && draftNoticeText && draftNoticeNearButton"
          class="rounded-xl border border-success-200 dark:border-success-900/60 bg-success-50 dark:bg-success-950/40 px-4 py-3 text-sm text-success-800 dark:text-success-300"
          role="status"
        >
          {{ draftNoticeText }}
        </p>
      </form>
    </div>
  </div>
</template>
