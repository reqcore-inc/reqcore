<script setup lang="ts">
/**
 * The applicant's manage page — the living application. Reached from the
 * receipt email or "find my application". The signed token in the URL is the
 * only credential; the server decides whether the application can still be
 * changed and records every change for the recruiter.
 */
import { CalendarClock, Check, Clock, Lock, LogOut, Mail, RefreshCw } from 'lucide-vue-next'
import { isAnswerBlank } from '~~/shared/question-answers'
import { isCompleteRanking, isRankingType } from '~~/shared/ranking'
import { WITHDRAWAL_REASON_MAX } from '~~/shared/application-revisions'
import { visibleQuestionIds, type QuestionCondition } from '~~/shared/question-conditions'

definePageMeta({ layout: 'public' })

const route = useRoute()
const token = route.params.token as string
const { t, locale } = useI18n()
const localePath = useLocalePath()

useSeoMeta({ title: () => t('jobs.manage.metaTitle'), robots: 'noindex, nofollow' })
// The URL is the applicant's credential: never send it on as a referrer, not
// even same-origin (the next page's analytics would record it).
useHead({ meta: [{ name: 'referrer', content: 'no-referrer' }] })

type AnswerValue = string | string[] | number | boolean
interface ManagePayload {
  editable: boolean
  editBlock: 'job_closed' | 'decided' | 'disabled' | null
  canWithdraw: boolean
  withdrawnAt: string | null
  organizationName: string
  workspaceMode?: 'recruiting' | 'grants'
  job: { slug: string, title: string, isPublic: boolean }
  submittedAt: string
  lastUpdatedAt: string | null
  values: { firstName: string, lastName: string, email: string, phone: string, coverLetterText: string }
  responses: Record<string, AnswerValue>
  resume: { filename: string, uploadedAt: string } | null
  form: {
    phoneRequirement: 'hidden' | 'optional' | 'required'
    resumeRequirement: 'hidden' | 'optional' | 'required'
    requireCoverLetter: boolean
    /** The org's applicant file-size cap in MB. */
    maxUploadMb: number
    questions: {
      id: string, type: string, label: string, description: string | null, required: boolean, options: string[] | null
      showIf: QuestionCondition | null
    }[]
  }
}

const apiUrl = `/api/public/applications/${encodeURIComponent(token)}`
const { data, error, refresh } = await useFetch<ManagePayload>(apiUrl, { key: `manage-${token}` })
const { tw } = usePublicWording(() => data.value?.workspaceMode)

const errorCode = computed(() => (error.value?.data as { data?: { code?: string } } | undefined)?.data?.code ?? null)

// Branding: borrow the public job page's header while it exists.
const publicSlug = computed(() => (data.value?.job.isPublic ? data.value.job.slug : null))
const { data: publicJob } = await useAsyncData(
  `manage-job-${token}`,
  () => (publicSlug.value ? $fetch<any>(`/api/public/jobs/${publicSlug.value}`).catch(() => null) : Promise.resolve(null)),
  { watch: [publicSlug] },
)
useContentLanguage(() => publicJob.value?.contentLanguage)
const poweredBy = usePublicPoweredBy()
watchEffect(() => { poweredBy.value = publicJob.value?.poweredBy !== false })

// ── Form state ──
const form = ref({ firstName: '', lastName: '', email: '', phone: '', website: '' })
const responses = ref<Record<string, AnswerValue>>({})
const resumeFile = ref<File | null>(null)
const coverLetter = ref('')
const errors = ref<Record<string, string>>({})
const submitError = ref<string | null>(null)
const isSaving = ref(false)
const saveResult = ref<'saved' | 'unchanged' | null>(null)
const snapshot = ref('')

function currentSnapshot(): string {
  return JSON.stringify([form.value.firstName, form.value.lastName, form.value.phone, coverLetter.value, responses.value])
}

function hydrate() {
  const d = data.value
  if (!d) return
  form.value = { ...d.values, website: '' }
  coverLetter.value = d.values.coverLetterText
  const next: Record<string, AnswerValue> = {}
  for (const q of d.form.questions) {
    if (q.id in d.responses) next[q.id] = d.responses[q.id]!
    else if (q.type === 'checkbox') next[q.id] = false
  }
  responses.value = next
  resumeFile.value = null
  errors.value = {}
  snapshot.value = currentSnapshot()
}
watch(data, hydrate, { immediate: true })

const isDirty = computed(() => resumeFile.value !== null || currentSnapshot() !== snapshot.value)
watch(isDirty, (dirty) => { if (dirty) saveResult.value = null })

function warnBeforeUnload(event: BeforeUnloadEvent) {
  if (!isDirty.value || !data.value?.editable) return
  event.preventDefault()
  event.returnValue = ''
}
onMounted(() => window.addEventListener('beforeunload', warnBeforeUnload))
onBeforeUnmount(() => window.removeEventListener('beforeunload', warnBeforeUnload))
onBeforeRouteLeave(() => {
  if (!import.meta.client || !isDirty.value || !data.value?.editable) return true
  return window.confirm(t('jobs.manage.unsavedWarning'))
})

const formJob = computed(() => data.value ? { ...data.value.form, questions: data.value.form.questions, workspaceMode: data.value.workspaceMode ?? null } : null)

function validate(): boolean {
  const d = data.value
  errors.value = {}
  if (!d) return false
  if (!form.value.firstName.trim()) errors.value.firstName = t('jobs.apply.validation.firstNameRequired')
  if (!form.value.lastName.trim()) errors.value.lastName = t('jobs.apply.validation.lastNameRequired')
  if (d.form.phoneRequirement === 'required' && !form.value.phone.trim()) errors.value.phone = t('jobs.apply.validation.phoneRequired')
  if (d.form.requireCoverLetter && !coverLetter.value.trim()) errors.value.coverLetter = t('jobs.apply.validation.coverLetterRequired')
  if (resumeFile.value && resumeFile.value.size > d.form.maxUploadMb * 1024 * 1024) errors.value.resume = t('jobs.apply.validation.fileTooLarge', { max: d.form.maxUploadMb })
  const visible = visibleQuestionIds(d.form.questions, responses.value)
  for (const q of d.form.questions) {
    if (!visible.has(q.id)) continue
    const value = responses.value[q.id]
    if (isRankingType(q.type) && !isAnswerBlank(value) && !isCompleteRanking(value, q.options)) {
      errors.value[`q-${q.id}`] = t('jobs.apply.validation.rankingIncomplete')
      continue
    }
    if (!q.required) continue
    const missing = q.type === 'checkbox' ? value !== true : isAnswerBlank(value)
    if (missing) errors.value[`q-${q.id}`] = t('jobs.apply.validation.fieldRequired')
  }
  return Object.keys(errors.value).length === 0
}

function revealFirstProblem() {
  nextTick(() => {
    const el = document.querySelector<HTMLElement>('[aria-invalid="true"], [role="alert"]')
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) el.focus({ preventScroll: true })
  })
}

async function save() {
  submitError.value = null
  saveResult.value = null
  if (!validate()) return revealFirstProblem()
  const d = data.value!

  const body = new FormData()
  body.append('firstName', form.value.firstName.trim())
  body.append('lastName', form.value.lastName.trim())
  if (d.form.phoneRequirement !== 'hidden') body.append('phone', form.value.phone.trim())
  if (d.form.requireCoverLetter) body.append('coverLetterText', coverLetter.value.trim())
  const answerMap: Record<string, AnswerValue | null> = {}
  for (const q of d.form.questions) {
    const v = responses.value[q.id]
    answerMap[q.id] = v === undefined || isAnswerBlank(v) ? null : (typeof v === 'string' ? v.trim() : v)
  }
  body.append('responses', JSON.stringify(answerMap))
  if (resumeFile.value) body.append('resume', resumeFile.value)

  isSaving.value = true
  try {
    const res = await $fetch<{ changed: boolean }>(apiUrl, { method: 'POST', body })
    await refresh()
    saveResult.value = res.changed ? 'saved' : 'unchanged'
    if (import.meta.client) window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  catch (err: any) {
    const status = err?.statusCode ?? err?.response?.status
    const detail = err?.data?.data ?? {}
    const code = detail.code as string | undefined
    if (status === 429) submitError.value = t('jobs.apply.errors.rate_limited')
    else if (code === 'not_editable' || code === 'link_expired') await refresh()
    else if (code === 'required_question_missing' && detail.questionId) errors.value[`q-${detail.questionId}`] = t('jobs.apply.validation.fieldRequired')
    else if (code === 'answer_too_long' && detail.questionId) errors.value[`q-${detail.questionId}`] = t('jobs.apply.validation.answerTooLong', { max: detail.max })
    else if (code === 'invalid_ranking' && detail.questionId) errors.value[`q-${detail.questionId}`] = t('jobs.apply.validation.rankingIncomplete')
    else if (code === 'invalid_resume_file_type') errors.value.resume = t('jobs.manage.invalidFileType')
    else if (code === 'file_too_large') errors.value.resume = t('jobs.apply.validation.fileTooLarge', { max: detail.maxMb ?? data.value?.form.maxUploadMb })
    else if (code === 'cover_letter_required') errors.value.coverLetter = t('jobs.apply.validation.coverLetterRequired')
    else if (code === 'field_required' && detail.field === 'phone') errors.value.phone = t('jobs.apply.validation.phoneRequired')
    else if (code === 'field_required' && detail.field === 'resume') errors.value.resume = tw('jobs.apply.validation.resumeRequired')
    else submitError.value = t('jobs.manage.genericError')
    revealFirstProblem()
  }
  finally {
    isSaving.value = false
  }
}

// ── Withdraw: the applicant takes themselves out of the running ──
const withdrawOpen = ref(false)
const withdrawReason = ref('')
const withdrawing = ref(false)
const withdrawError = ref<string | null>(null)
async function withdraw() {
  withdrawing.value = true
  withdrawError.value = null
  try {
    await $fetch(apiUrl, {
      method: 'POST',
      body: { withdraw: true, reason: withdrawReason.value.trim() || undefined },
    })
    withdrawOpen.value = false
    await refresh()
    if (import.meta.client) window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  catch (err: any) {
    const code = err?.data?.data?.code as string | undefined
    if (code === 'not_withdrawable') await refresh()
    withdrawError.value = err?.statusCode === 429 ? t('jobs.apply.errors.rate_limited') : t('jobs.manage.withdrawFailed')
  }
  finally {
    withdrawing.value = false
  }
}

/** Read-only view: questions their answers hid were never asked. */
const answeredQuestions = computed(() => {
  const d = data.value
  if (!d) return []
  const visible = visibleQuestionIds(d.form.questions, d.responses)
  return d.form.questions.filter(q => visible.has(q.id))
})

// ── Expired link: one click to a fresh one ──
const resendState = ref<'idle' | 'sending' | 'sent'>('idle')
async function resend() {
  resendState.value = 'sending'
  try {
    await $fetch(apiUrl, { method: 'POST', body: { resend: true } })
  }
  catch { /* same answer either way */ }
  resendState.value = 'sent'
}

// ── Display helpers ──
function formatDate(value: string | null | undefined): string {
  if (!value) return ''
  return new Date(value).toLocaleDateString(locale.value, { day: 'numeric', month: 'long', year: 'numeric' })
}
function formatAnswer(value: AnswerValue | undefined): string {
  if (value === undefined || isAnswerBlank(value)) return '—'
  if (Array.isArray(value)) return value.join(', ')
  if (typeof value === 'boolean') return value ? t('jobs.manage.yes') : t('jobs.manage.no')
  return String(value)
}
</script>

<template>
  <div>
    <!-- Link expired -->
    <div v-if="errorCode === 'link_expired'" class="mx-auto max-w-md py-12 text-center">
      <div class="mx-auto mb-5 flex size-14 items-center justify-center rounded-full bg-warning-50 dark:bg-warning-950/50">
        <Clock class="size-6 text-warning-600 dark:text-warning-400" />
      </div>
      <h1 class="text-xl font-bold text-surface-900 dark:text-surface-100">{{ t('jobs.manage.expiredTitle') }}</h1>
      <p class="mt-2 text-sm leading-6 text-surface-500 dark:text-surface-400">{{ t('jobs.manage.expiredBody') }}</p>
      <p v-if="resendState === 'sent'" class="mt-6 inline-flex items-center gap-2 rounded-xl bg-success-50 px-4 py-3 text-sm text-success-800 dark:bg-success-950/50 dark:text-success-300" role="status">
        <Mail class="size-4 shrink-0" /> {{ t('jobs.manage.newLinkSent') }}
      </p>
      <button
        v-else
        type="button"
        class="btn btn-primary mt-6"
        :disabled="resendState === 'sending'"
        @click="resend"
      >
        <RefreshCw class="size-4" :class="resendState === 'sending' ? 'animate-spin' : ''" />
        {{ t('jobs.manage.sendNewLink') }}
      </button>
    </div>

    <!-- Invalid or missing -->
    <div v-else-if="error || !data" class="mx-auto max-w-md py-12 text-center">
      <div class="mx-auto mb-5 flex size-14 items-center justify-center rounded-full bg-surface-100 dark:bg-surface-800">
        <Lock class="size-6 text-surface-400" />
      </div>
      <h1 class="text-xl font-bold text-surface-900 dark:text-surface-100">{{ t('jobs.manage.invalidTitle') }}</h1>
      <p class="mt-2 text-sm leading-6 text-surface-500 dark:text-surface-400">{{ t('jobs.manage.invalidBody') }}</p>
      <NuxtLink :to="localePath('/application')" class="btn btn-primary mt-6">
        {{ t('jobs.manage.findTitle') }}
      </NuxtLink>
    </div>

    <template v-else>
      <!-- Header: the job's own branding while its page exists -->
      <PublicJobApplicationHeader v-if="publicJob" :job="publicJob" />
      <div v-else class="mb-6">
        <p class="text-sm font-medium text-surface-500 dark:text-surface-400">{{ data.organizationName }}</p>
        <h1 class="mt-1 text-2xl font-bold tracking-tight text-surface-900 dark:text-surface-50">{{ data.job.title }}</h1>
      </div>

      <!-- Status strip -->
      <div class="mb-5 flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-xl border border-surface-200 bg-surface-50 px-4 py-3 text-sm text-surface-600 dark:border-surface-800 dark:bg-surface-900/60 dark:text-surface-300">
        <span class="inline-flex items-center gap-1.5">
          <CalendarClock class="size-4 text-surface-400" />
          {{ t('jobs.manage.submittedOn', { date: formatDate(data.submittedAt) }) }}
        </span>
        <span v-if="data.lastUpdatedAt" class="inline-flex items-center gap-1.5">
          <RefreshCw class="size-3.5 text-surface-400" />
          {{ t('jobs.manage.updatedOn', { date: formatDate(data.lastUpdatedAt) }) }}
        </span>
        <span v-if="data.editable" class="w-full text-xs text-surface-500 dark:text-surface-400">
          {{ tw('jobs.manage.editableHint') }}
        </span>
      </div>

      <!-- Save feedback -->
      <div
        v-if="saveResult"
        class="mb-5 flex items-start gap-3 rounded-xl border px-4 py-3 text-sm"
        :class="saveResult === 'saved'
          ? 'border-success-200 bg-success-50 text-success-800 dark:border-success-900/60 dark:bg-success-950/40 dark:text-success-300'
          : 'border-surface-200 bg-surface-50 text-surface-600 dark:border-surface-800 dark:bg-surface-900/60 dark:text-surface-300'"
        role="status"
      >
        <Check class="mt-0.5 size-4 shrink-0" />
        {{ saveResult === 'saved' ? tw('jobs.manage.saved') : t('jobs.manage.unchanged') }}
      </div>

      <!-- Editable: the same form they applied with -->
      <ApplicationFormBody
        v-if="data.editable && formJob"
        v-model:form="form"
        v-model:responses="responses"
        v-model:resume="resumeFile"
        v-model:cover-letter="coverLetter"
        mode="edit"
        :job="formJob"
        :current-resume="data.resume"
        :errors="errors"
        :submit-error="submitError"
        :is-submitting="isSaving"
        @clear-error="(key: string) => delete errors[key]"
        @submit="save"
      />

      <!-- Locked: what they sent, read-only -->
      <template v-else>
        <div class="mb-5 flex items-start gap-3 rounded-xl border border-surface-200 bg-white px-4 py-3 text-sm text-surface-700 dark:border-surface-800 dark:bg-surface-900 dark:text-surface-300" role="status">
          <Lock class="mt-0.5 size-4 shrink-0 text-surface-400" />
          {{ data.withdrawnAt ? t('jobs.manage.withdrawnOn', { date: formatDate(data.withdrawnAt) }) : data.editBlock === 'decided' ? t('jobs.manage.lockedDecided') : data.editBlock === 'disabled' ? tw('jobs.manage.lockedDisabled') : tw('jobs.manage.lockedJobClosed') }}
        </div>
        <div class="card overflow-hidden">
          <div class="border-b border-surface-100 px-6 py-4 dark:border-surface-800">
            <h2 class="text-base font-semibold text-surface-900 dark:text-surface-100">{{ t('jobs.manage.readOnlyTitle') }}</h2>
          </div>
          <dl class="divide-y divide-surface-100 dark:divide-surface-800">
            <div class="grid gap-1 px-6 py-3 sm:grid-cols-3">
              <dt class="text-sm text-surface-500">{{ t('jobs.form.firstName') }} / {{ t('jobs.form.lastName') }}</dt>
              <dd class="text-sm text-surface-900 sm:col-span-2 dark:text-surface-100">{{ data.values.firstName }} {{ data.values.lastName }}</dd>
            </div>
            <div class="grid gap-1 px-6 py-3 sm:grid-cols-3">
              <dt class="text-sm text-surface-500">{{ t('jobs.form.email') }}</dt>
              <dd class="text-sm text-surface-900 sm:col-span-2 dark:text-surface-100">{{ data.values.email }}</dd>
            </div>
            <div v-if="data.form.phoneRequirement !== 'hidden'" class="grid gap-1 px-6 py-3 sm:grid-cols-3">
              <dt class="text-sm text-surface-500">{{ t('jobs.form.phone') }}</dt>
              <dd class="text-sm text-surface-900 sm:col-span-2 dark:text-surface-100">{{ data.values.phone || '—' }}</dd>
            </div>
            <div v-if="data.resume" class="grid gap-1 px-6 py-3 sm:grid-cols-3">
              <dt class="text-sm text-surface-500">{{ tw('jobs.form.resume') }}</dt>
              <dd class="truncate text-sm text-surface-900 sm:col-span-2 dark:text-surface-100">{{ data.resume.filename }}</dd>
            </div>
            <div v-if="data.values.coverLetterText" class="grid gap-1 px-6 py-3 sm:grid-cols-3">
              <dt class="text-sm text-surface-500">{{ t('jobs.form.coverLetter') }}</dt>
              <dd class="whitespace-pre-wrap text-sm text-surface-900 sm:col-span-2 dark:text-surface-100">{{ data.values.coverLetterText }}</dd>
            </div>
            <div v-for="q in answeredQuestions" :key="q.id" class="grid gap-1 px-6 py-3 sm:grid-cols-3">
              <dt class="text-sm text-surface-500">{{ q.label }}</dt>
              <dd class="whitespace-pre-wrap text-sm text-surface-900 sm:col-span-2 dark:text-surface-100">
                <RankingAnswer v-if="q.type === 'ranking' && Array.isArray(data.responses[q.id])" :items="data.responses[q.id] as string[]" class="whitespace-normal" />
                <template v-else>{{ formatAnswer(data.responses[q.id]) }}</template>
              </dd>
            </div>
          </dl>
        </div>
      </template>

      <!-- Withdraw: available until a decision is made -->
      <div v-if="data.canWithdraw" class="card mt-6 p-5">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div class="min-w-0">
            <h2 class="text-sm font-semibold text-surface-900 dark:text-surface-100">{{ t('jobs.manage.withdrawTitle') }}</h2>
            <p class="mt-1 text-sm text-surface-500 dark:text-surface-400">{{ t('jobs.manage.withdrawBody', { organization: data.organizationName }) }}</p>
          </div>
          <button v-if="!withdrawOpen" type="button" class="btn btn-secondary btn-sm" @click="withdrawOpen = true">
            <LogOut class="size-4" />
            {{ t('jobs.manage.withdrawButton') }}
          </button>
        </div>
        <div v-if="withdrawOpen" class="mt-4 space-y-3">
          <div>
            <label for="withdraw-reason" class="field-label">
              {{ t('jobs.manage.withdrawReason') }} <span class="font-normal text-surface-400">{{ t('jobs.form.optional') }}</span>
            </label>
            <textarea
              id="withdraw-reason"
              v-model="withdrawReason"
              rows="3"
              :maxlength="WITHDRAWAL_REASON_MAX"
              class="input"
            />
          </div>
          <p v-if="withdrawError" class="text-sm text-danger-600 dark:text-danger-400" role="alert">{{ withdrawError }}</p>
          <div class="flex flex-wrap gap-2">
            <button type="button" class="btn btn-danger btn-sm" :disabled="withdrawing" @click="withdraw">
              {{ t('jobs.manage.withdrawConfirm') }}
            </button>
            <button type="button" class="btn btn-ghost btn-sm" :disabled="withdrawing" @click="withdrawOpen = false">
              {{ t('jobs.manage.withdrawCancel') }}
            </button>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>
