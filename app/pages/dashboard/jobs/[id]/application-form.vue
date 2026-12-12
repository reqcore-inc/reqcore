<script setup lang="ts">
import { normalizeFileKinds, type ApplicantFileKind } from '~~/shared/applicant-file-kinds'
import { Link2, ClipboardCopy, LayoutTemplate, ChevronRight, Building2 } from 'lucide-vue-next'
import type { QuestionCondition } from '~~/shared/question-conditions'

/** Grant wording in a grants workspace; recruiting copy otherwise. */
const { tw } = useAwardTerms()

definePageMeta({
  layout: 'dashboard',
  middleware: ['auth', 'require-org'],
})

const route = useRoute()
const jobId = route.params.id as string
const toast = useToast()

const { job, status: fetchStatus, error, updateJob } = useJob(jobId)

const { t } = useI18n()

useSeoMeta({
  title: computed(() =>
    job.value
      ? `${t('dashboard.jobs.applicationForm.seoTitle')} — ${job.value.title}`
      : t('dashboard.jobs.applicationForm.seoTitle'),
  ),
})

// ─────────────────────────────────────────────
// Application link
// ─────────────────────────────────────────────

const requestUrl = useRequestURL()
const publicJobUrl = computed(() => {
  const base = `${requestUrl.protocol}//${requestUrl.host}`
  return `${base}/jobs/${job.value?.slug ?? jobId}`
})
// The premium design carries the form on the job page itself; /apply still
// works but only redirects there, so the link to share is the page.
const applicationUrl = computed(() =>
  job.value?.pageDesign === 'premium' ? publicJobUrl.value : `${publicJobUrl.value}/apply`)

const linkCopied = ref(false)

async function copyApplicationLink() {
  try {
    await navigator.clipboard.writeText(applicationUrl.value)
    linkCopied.value = true
    setTimeout(() => { linkCopied.value = false }, 2000)
  } catch {
    // Fallback for non-HTTPS contexts
    toast.info(applicationUrl.value)
  }
}

// ─────────────────────────────────────────────
// Application builder — shared with the create-job wizard.
// Edits stay in a draft until the recruiter confirms them from the sticky
// save bar; saving diffs the draft against the server and issues the
// question CRUD + job PATCH calls in one go.
// ─────────────────────────────────────────────

const {
  questions: jobQuestions,
  refresh: refreshJobQuestions,
  addQuestion,
  updateQuestion,
  deleteQuestion,
  reorderQuestions,
} = useJobQuestions(jobId)

type QuestionType =
  | 'short_text' | 'long_text' | 'single_select' | 'multi_select'
  | 'number' | 'date' | 'url' | 'checkbox' | 'file_upload' | 'ranking'

type BuilderQuestion = {
  id: string
  label: string
  type: QuestionType
  description?: string | null
  required: boolean
  options?: string[] | null
  showIf?: QuestionCondition | null
  fileKinds?: ApplicantFileKind[] | null
  /** Applicant answers that would be destroyed if this question is deleted. */
  responseCount?: number
}

type FormDraft = {
  phoneRequirement: 'hidden' | 'optional' | 'required'
  resumeRequirement: 'hidden' | 'optional' | 'required'
  requireCoverLetter: boolean
  questions: BuilderQuestion[]
  pageDesign: 'classic' | 'premium'
  heroAssetId: string | null
  heroPosition: number
}

const JOB_FORM_FIELDS = [
  'phoneRequirement', 'resumeRequirement', 'requireCoverLetter',
  'pageDesign', 'heroAssetId', 'heroPosition',
] as const

function formFromServer(j: any, qs: any[]): FormDraft {
  return {
    phoneRequirement: j?.phoneRequirement ?? 'optional',
    resumeRequirement: j?.resumeRequirement ?? 'optional',
    requireCoverLetter: j?.requireCoverLetter ?? false,
    pageDesign: j?.pageDesign ?? 'classic',
    heroAssetId: j?.heroAssetId ?? null,
    heroPosition: j?.heroPosition ?? 50,
    questions: (qs ?? []).map((q: any) => ({
      id: q.id,
      label: q.label,
      type: q.type as QuestionType,
      description: q.description ?? null,
      required: q.required,
      options: q.options ?? null,
      showIf: q.showIf ?? null,
      fileKinds: q.fileKinds ?? null,
      responseCount: q.responseCount ?? 0,
    })),
  }
}

/** The fields the server compares on; answers counts and key order are ignored. */
function normalizeQuestion(q: BuilderQuestion) {
  return {
    id: q.id,
    label: q.label.trim(),
    type: q.type,
    description: q.description?.trim() || null,
    required: !!q.required,
    options: q.options?.length ? [...q.options] : null,
    showIf: q.showIf ? { questionId: q.showIf.questionId, values: [...q.showIf.values] } : null,
    fileKinds: q.type === 'file_upload' ? normalizeFileKinds(q.fileKinds) : null,
  }
}

function questionFingerprint(q: BuilderQuestion) {
  const { id: _id, ...rest } = normalizeQuestion(q)
  return JSON.stringify(rest)
}

function formFingerprint(form: FormDraft) {
  return JSON.stringify({
    ...Object.fromEntries(JOB_FORM_FIELDS.map(key => [key, form[key]])),
    questions: form.questions.map(normalizeQuestion),
  })
}

const serverForm = computed<FormDraft | null>(() =>
  job.value ? formFromServer(job.value, jobQuestions.value ?? []) : null)

const builderModel = ref<FormDraft>(formFromServer(null, []))

const isSaving = ref(false)
const saved = ref(false)
const saveError = ref<string | null>(null)

const isDirty = computed(() =>
  !!serverForm.value && formFingerprint(builderModel.value) !== formFingerprint(serverForm.value))

function resetDraft() {
  if (!serverForm.value) return
  builderModel.value = JSON.parse(JSON.stringify(serverForm.value))
  saveError.value = null
}

// Only a real server change (our own save, or an AI action that writes
// questions directly) replaces the draft — a no-op refresh must not wipe
// unsaved edits, and neither must the per-operation refreshes mid-save.
let lastServerFingerprint: string | null = null
watch(serverForm, (form) => {
  if (!form || isSaving.value) return
  const fingerprint = formFingerprint(form)
  if (fingerprint === lastServerFingerprint) return
  lastServerFingerprint = fingerprint
  resetDraft()
}, { immediate: true })

/**
 * Persist the draft: job-level flags in one PATCH, then question deletes,
 * updates and creates, then a reorder if the sequence changed. Created
 * questions swap their draft id for the real one as they land, so a retry
 * after a partial failure never duplicates them.
 */
async function saveChanges(): Promise<boolean> {
  if (isSaving.value) return false
  if (!isDirty.value || !serverForm.value) return true

  isSaving.value = true
  saveError.value = null
  const server = serverForm.value
  const draft = builderModel.value

  try {
    const jobPatch: Record<string, unknown> = {}
    for (const key of JOB_FORM_FIELDS) {
      if (draft[key] !== server[key]) jobPatch[key] = draft[key]
    }
    if (Object.keys(jobPatch).length > 0) await updateJob(jobPatch)

    const serverById = new Map(server.questions.map(q => [q.id, q]))
    const draftIds = new Set(draft.questions.map(q => q.id))

    for (const q of server.questions) {
      if (!draftIds.has(q.id)) await deleteQuestion(q.id)
    }

    // Rules may point at questions that only get their real id below, so they
    // are written in a last pass once every question exists.
    const idMap = new Map<string, string>()

    for (const [index, q] of draft.questions.entries()) {
      const existing = serverById.get(q.id)
      const next = normalizeQuestion(q)
      if (!existing) {
        const created = await addQuestion({
          label: next.label,
          type: next.type,
          description: next.description ?? undefined,
          required: next.required,
          options: next.options ?? undefined,
          fileKinds: next.fileKinds,
          displayOrder: index,
        }) as { id: string }
        idMap.set(q.id, created.id)
        q.id = created.id
      }
      else if (questionFingerprint(q) !== questionFingerprint(existing)) {
        await updateQuestion(q.id, {
          label: next.label,
          type: next.type,
          description: next.description,
          required: next.required,
          options: next.options,
          fileKinds: next.fileKinds,
        })
      }
    }

    const previousOrder = server.questions.map(q => q.id).join('\n')
    const nextOrder = draft.questions.map(q => q.id).join('\n')
    if (draft.questions.length > 0 && nextOrder !== previousOrder) {
      await reorderQuestions(draft.questions.map((q, index) => ({ id: q.id, displayOrder: index })))
    }

    for (const q of draft.questions) {
      const wanted = q.showIf
        ? { questionId: idMap.get(q.showIf.questionId) ?? q.showIf.questionId, values: q.showIf.values }
        : null
      q.showIf = wanted
      const before = serverById.get(q.id)?.showIf ?? null
      if (JSON.stringify(before) !== JSON.stringify(wanted)) {
        await updateQuestion(q.id, { showIf: wanted })
      }
    }

    isSaving.value = false
    if (serverForm.value) lastServerFingerprint = formFingerprint(serverForm.value)
    resetDraft()
    saved.value = true
    setTimeout(() => { saved.value = false }, 2000)
    return true
  }
  catch (err: any) {
    const statusCode = err?.data?.statusCode ?? err?.statusCode
    const statusMessage = err?.data?.statusMessage ?? err?.statusMessage ?? err?.message
    saveError.value = statusMessage || t('dashboard.jobs.applicationForm.errSaveBody')
    toast.error(t('dashboard.jobs.applicationForm.errSave'), {
      message: t('dashboard.jobs.applicationForm.errPartial'),
      details: statusMessage || `${statusCode ?? 'Unknown'} error — no additional details from server.`,
      statusCode,
    })
    return false
  }
  finally {
    isSaving.value = false
    // Whatever landed before a failure is now the baseline the draft is compared to.
    if (serverForm.value) lastServerFingerprint = formFingerprint(serverForm.value)
  }
}

function discardChanges() {
  resetDraft()
}

// Warn before navigating away from unsaved edits.
onBeforeRouteLeave(() => {
  if (!isDirty.value) return true
  return window.confirm(t('dashboard.jobs.applicationForm.confirmLeave'))
})

function warnBeforeUnload(event: BeforeUnloadEvent) {
  if (!isDirty.value) return
  event.preventDefault()
  event.returnValue = ''
}
onMounted(() => window.addEventListener('beforeunload', warnBeforeUnload))
onBeforeUnmount(() => window.removeEventListener('beforeunload', warnBeforeUnload))

type AiQuestionGenerationState = 'idle' | 'running' | 'done' | 'failed' | 'unavailable'
type AiQuestionGenerationMode = 'fill_gaps' | 'replace'
type GeneratedQuestionsResponse = {
  questions: BuilderQuestion[]
  source: 'ai' | 'ai_import'
  mode?: AiQuestionGenerationMode
  emptyReason?: 'insufficient_description' | 'no_grounded_questions' | 'no_gaps' | null
}

/**
 * The server refuses to cascade-delete applicant answers without an explicit
 * acknowledgement of the count. Confirming in the dialog normally satisfies it,
 * so this only fires when answers landed while the model was still working.
 */
function unacknowledgedAnswerDeletion(err: any): boolean {
  return (err?.data?.data ?? err?.data)?.code === 'applicant_answers_will_be_deleted'
}

const aiQuestionGenerationState = ref<AiQuestionGenerationState>('idle')
const aiQuestionGenerationError = ref<string | null>(null)
const aiQuestionImportState = ref<AiQuestionGenerationState>('idle')
const aiQuestionImportError = ref<string | null>(null)

async function generateAiQuestions(
  mode: AiQuestionGenerationMode = 'replace',
  acknowledgeAnswerDeletion = false,
) {
  if (aiQuestionGenerationState.value === 'running' || aiQuestionImportState.value === 'running') return
  // Generation writes questions straight to the server; save pending edits
  // first so they are not silently dropped when the draft is reloaded.
  if (isDirty.value && !await saveChanges()) return

  const replacing = mode === 'replace' && builderModel.value.questions.length > 0

  aiQuestionGenerationState.value = 'running'
  aiQuestionGenerationError.value = null

  try {
    const result = await $fetch<GeneratedQuestionsResponse>(`/api/jobs/${jobId}/questions/generate`, {
      method: 'POST',
      body: { mode, acknowledgeAnswerDeletion },
    })
    await refreshJobQuestions()
    aiQuestionGenerationState.value = 'done'
    if (result.questions.length === 0) {
      if (result.emptyReason === 'insufficient_description') {
        aiQuestionGenerationError.value = tw('dashboard.jobs.applicationForm.aiNoDetail')
        toast.info(tw('dashboard.jobs.applicationForm.qNotEnoughDetail'), t('dashboard.jobs.applicationForm.qNotEnoughDetailBody'))
      }
      else if (mode === 'fill_gaps') {
        aiQuestionGenerationError.value = t('dashboard.jobs.applicationForm.aiAlreadyCovered')
        toast.info(t('dashboard.jobs.applicationForm.qNoMissing'), tw('dashboard.jobs.applicationForm.qNoMissingBody'))
      }
      else {
        aiQuestionGenerationError.value = t('dashboard.jobs.applicationForm.aiNotSupported')
        toast.info(t('dashboard.jobs.applicationForm.qNoGrounded'), tw('dashboard.jobs.applicationForm.qNoGroundedBody'))
      }
    }
    else if (mode === 'fill_gaps') {
      toast.success(t('dashboard.jobs.applicationForm.aiMissingAdded', result.questions.length))
    }
    else {
      toast.success(replacing ? t('dashboard.jobs.applicationForm.qReplaced') : t('dashboard.jobs.applicationForm.qGenerated'))
    }
  }
  catch (err: any) {
    const statusCode = err?.data?.statusCode ?? err?.statusCode
    const statusMessage = err?.data?.statusMessage ?? err?.statusMessage ?? err?.message
    const providerUnavailable = statusCode === 422 && /provider|openrouter|ai is not available|removed/i.test(statusMessage ?? '')
    const staleAnswerCount = unacknowledgedAnswerDeletion(err)

    // Pull the newer answer count in so the next confirmation names it.
    if (staleAnswerCount) await refreshJobQuestions()

    aiQuestionGenerationState.value = providerUnavailable ? 'unavailable' : 'failed'
    aiQuestionGenerationError.value = providerUnavailable
      ? t('dashboard.jobs.applicationForm.qNoProvider')
      : staleAnswerCount
        ? t('dashboard.jobs.applicationForm.qStaleCount')
        : t('dashboard.jobs.applicationForm.qNoneChangedEdit')
    toast.error(t('dashboard.jobs.applicationForm.qGenerateFailed'), {
      message: aiQuestionGenerationError.value,
      details: statusMessage || `${statusCode ?? 'Unknown'} error — no additional details from server.`,
      statusCode,
    })
  }
}

async function importAiQuestions(sourceText: string, acknowledgeAnswerDeletion = false) {
  if (aiQuestionImportState.value === 'running' || aiQuestionGenerationState.value === 'running') return
  if (isDirty.value && !await saveChanges()) return

  const replacing = builderModel.value.questions.length > 0
  aiQuestionImportState.value = 'running'
  aiQuestionImportError.value = null

  try {
    const result = await $fetch<GeneratedQuestionsResponse>(`/api/jobs/${jobId}/questions/import`, {
      method: 'POST',
      body: { sourceText, replaceExisting: replacing, acknowledgeAnswerDeletion },
    })
    await refreshJobQuestions()
    aiQuestionGenerationState.value = 'idle'
    aiQuestionGenerationError.value = null
    aiQuestionImportState.value = 'done'
    toast.success(t('dashboard.jobs.applicationForm.aiImported', result.questions.length))
  }
  catch (err: any) {
    const statusCode = err?.data?.statusCode ?? err?.statusCode
    const statusMessage = err?.data?.statusMessage ?? err?.statusMessage ?? err?.message
    const providerUnavailable = statusCode === 422 && /provider|openrouter|ai is not available|removed/i.test(statusMessage ?? '')
    const staleAnswerCount = unacknowledgedAnswerDeletion(err)

    // Pull the newer answer count in so the next confirmation names it.
    if (staleAnswerCount) await refreshJobQuestions()

    aiQuestionImportState.value = providerUnavailable ? 'unavailable' : 'failed'
    aiQuestionImportError.value = providerUnavailable
      ? t('dashboard.jobs.applicationForm.qNoProvider')
      : staleAnswerCount
        ? t('dashboard.jobs.applicationForm.qStaleCount')
        : t('dashboard.jobs.applicationForm.qNoneChangedPaste')
    toast.error(t('dashboard.jobs.applicationForm.qImportFailed'), {
      message: aiQuestionImportError.value,
      details: statusMessage || `${statusCode ?? 'Unknown'} error — no additional details from server.`,
      statusCode,
    })
  }
}

</script>

<template>
  <div class="mx-auto max-w-6xl">
    <JobSubNavActions :job-id="jobId" />

    <!-- Loading -->
    <div v-if="fetchStatus === 'pending'" class="text-center py-12 text-surface-400">
      {{ $t('dashboard.jobs.applicationForm.loading') }}
    </div>

    <!-- Error -->
    <div
      v-else-if="error"
      class="rounded-lg border border-danger-200 dark:border-danger-800 bg-danger-50 dark:bg-danger-950 p-4 text-sm text-danger-700 dark:text-danger-400"
    >
      {{ error.statusCode === 404 ? tw('dashboard.actions.jobNotFound') : tw('dashboard.actions.jobLoadFailed') }}
      <NuxtLink :to="$localePath('/dashboard')" class="underline ml-1">{{ tw('dashboard.jobs.applicationForm.back') }}</NuxtLink>
    </div>

    <template v-else-if="job">
      <!-- Header -->

      <!-- Application builder -->
      <div class="mx-auto mb-6 w-full max-w-3xl">
        <div class="rounded-lg border border-surface-200 dark:border-surface-800 bg-white dark:bg-surface-900 min-w-0 overflow-hidden">
          <!-- Application link pinned to top of the form card -->
          <div v-if="job.status === 'open' && job.visibility !== 'internal'" class="flex items-center gap-3 px-5 py-3 bg-brand-50 dark:bg-brand-950/50 border-b border-brand-100 dark:border-brand-900">
            <Link2 class="size-4 text-brand-500 dark:text-brand-400 shrink-0" />
            <div class="flex-1 min-w-0">
              <p class="text-3xs font-semibold uppercase tracking-wider text-brand-500 dark:text-brand-400 mb-0.5">{{ $t('dashboard.jobs.applicationForm.applicationLink') }}</p>
              <input
                type="text"
                readonly
                :value="applicationUrl"
                class="w-full bg-transparent text-xs text-brand-700 dark:text-brand-300 select-all outline-none font-mono"
              />
            </div>
            <button
              class="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-700 transition-colors shrink-0"
              @click="copyApplicationLink"
            >
              <ClipboardCopy class="size-3.5" />
              {{ linkCopied ? $t('dashboard.actions.copied') : $t('dashboard.actions.copyLink') }}
            </button>
          </div>
          <!-- Where the rest of the candidate's experience is designed. This
               form is only the fields; the page around it and the branding
               behind it are built elsewhere, so say so here rather than
               leaving both builders to be stumbled upon. -->
          <div class="divide-y divide-surface-100 border-b border-surface-100 dark:divide-surface-800 dark:border-surface-800">
            <NuxtLink
              :to="$localePath(`/dashboard/jobs/${jobId}/page-builder`)"
              class="flex items-center gap-3 px-5 py-3 no-underline transition-colors hover:bg-surface-50 dark:hover:bg-surface-800/50"
            >
              <LayoutTemplate class="size-4 shrink-0 text-surface-400" />
              <span class="min-w-0 flex-1">
                <span class="block text-sm font-medium text-surface-800 dark:text-surface-100">{{ tw('dashboard.jobs.applicationForm.designPage') }}</span>
                <span class="block text-xs text-surface-500 dark:text-surface-400">
                  <template v-if="builderModel.pageDesign === 'premium'">{{ $t('dashboard.jobs.applicationForm.designPageBody') }}</template>
                  <template v-else>{{ tw('dashboard.jobs.applicationForm.designPageLocked') }}</template>
                </span>
              </span>
              <ChevronRight class="size-4 shrink-0 text-surface-400" />
            </NuxtLink>

            <NuxtLink
              :to="$localePath('/dashboard/settings/career-page')"
              class="flex items-center gap-3 px-5 py-3 no-underline transition-colors hover:bg-surface-50 dark:hover:bg-surface-800/50"
            >
              <Building2 class="size-4 shrink-0 text-surface-400" />
              <span class="min-w-0 flex-1">
                <span class="block text-sm font-medium text-surface-800 dark:text-surface-100">{{ tw('dashboard.jobs.applicationForm.careerBuilder') }}</span>
                <span class="block text-xs text-surface-500 dark:text-surface-400">{{ tw('dashboard.jobs.applicationForm.careerBuilderBody') }}</span>
              </span>
              <ChevronRight class="size-4 shrink-0 text-surface-400" />
            </NuxtLink>
          </div>

          <div class="p-5" :class="{ 'pointer-events-none opacity-60': isSaving }" :aria-busy="isSaving">
            <ApplicationBuilder
              v-model="builderModel"
              :job-title="job.title"
              :show-preview="false"
              show-page-design
              hero-photo
              :ai-question-generation-state="aiQuestionGenerationState"
              :ai-question-generation-error="aiQuestionGenerationError"
              :ai-question-import-state="aiQuestionImportState"
              :ai-question-import-error="aiQuestionImportError"
              :public-job-url="job.status === 'open' ? publicJobUrl : null"
              @generate-ai-questions="generateAiQuestions"
              @import-ai-questions="importAiQuestions"
            />
          </div>
        </div>
      </div>

      <!-- Last child of the page so it sticks to the bottom of the viewport
           for the whole scroll height. Nothing persists until Save is clicked. -->
      <StickySaveBar
        :dirty="isDirty"
        :saving="isSaving"
        :saved="saved"
        :error="saveError"
        class="-mt-6 mb-2"
        @save="saveChanges"
        @discard="discardChanges"
      />
    </template>
  </div>
</template>
