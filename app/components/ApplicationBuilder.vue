<script setup lang="ts">
import type { ApplicantFileKind } from '~~/shared/applicant-file-kinds'
import {
  Lock, Upload, FileText, GripVertical, Plus, Pencil, Trash2,
  Zap, Sparkles, Loader2, ShieldCheck, ClipboardPaste, RotateCcw,
  Image as ImageIcon, ImagePlus, ImageUp, Crop, X, ExternalLink, AlertTriangle,
} from 'lucide-vue-next'
import { JOB_PAGE_DESIGNS, JOB_PAGE_DESIGN_META, type JobPageDesign } from '~~/shared/job-page-design'
import { protectedTraitCategoriesIn } from '~~/shared/protected-traits'
import {
  conditionCreatesCycle, isConditionTriggerType, pruneStaleConditions, type QuestionCondition,
} from '~~/shared/question-conditions'
import type { ImageEditorOptions } from '~/composables/useImageEditor'

/** Grant wording in a grants workspace; recruiting copy otherwise. */
const { tw } = useAwardTerms()

const { t } = useI18n()

/**
 * Live application builder: recruiter controls on the left, a real candidate
 * preview on the right. The preview renders the exact same ApplicationFormBody
 * candidates see, in `preview` mode, so the two can never drift. Clicking a
 * field in the preview opens its editor here.
 *
 * Shared between the create-job wizard (step 2) and the per-job application-form
 * page so there is a single application-builder surface across the app.
 */
type QuestionType =
  | 'short_text' | 'long_text' | 'single_select' | 'multi_select'
  | 'number' | 'date' | 'url' | 'checkbox' | 'file_upload' | 'ranking'

type DraftQuestion = {
  id: string
  label: string
  type: QuestionType
  description?: string | null
  required: boolean
  options?: string[] | null
  /** Branching rule — shown only when another answer matches. */
  showIf?: QuestionCondition | null
  /** File-upload questions: allowed kinds of file (null = PDF and Word). */
  fileKinds?: ApplicantFileKind[] | null
  /**
   * Applicant answers already stored against this question. Deleting the
   * question cascades them away, so bulk actions must warn with the real total.
   * Absent in the create-job wizard, where no applicants can exist yet.
   */
  responseCount?: number
}

type ApplicationForm = {
  phoneRequirement: 'hidden' | 'optional' | 'required'
  resumeRequirement: 'hidden' | 'optional' | 'required'
  requireCoverLetter: boolean
  questions: DraftQuestion[]
  /**
   * Public page design + premium hero photo (see shared/job-page-design.ts).
   * Only the per-job page edits these — the create-job wizard leaves them at
   * their defaults, so they are optional here.
   */
  pageDesign?: JobPageDesign
  heroAssetId?: string | null
  heroPosition?: number
}

/**
 * When provided, every edit is persisted immediately through these handlers
 * (used by the per-job application-form page). When omitted, edits are kept in
 * the in-memory model and persisted later by the parent (used by the create-job
 * wizard, which saves everything on job creation).
 */
type BuilderOperations = {
  addQuestion: (data: QuestionInput) => Promise<unknown>
  updateQuestion: (id: string, data: QuestionInput) => Promise<unknown>
  deleteQuestion: (id: string) => Promise<unknown>
  reorderQuestions: (order: { id: string; displayOrder: number }[]) => Promise<unknown>
  setPhoneRequirement: (value: 'hidden' | 'optional' | 'required') => Promise<unknown>
  setResumeRequirement: (value: 'hidden' | 'optional' | 'required') => Promise<unknown>
  setRequireCoverLetter: (value: boolean) => Promise<unknown>
  /** Page design controls appear only when these are provided (the per-job page). */
  setPageDesign?: (value: JobPageDesign) => Promise<unknown>
  setHeroAsset?: (assetId: string | null) => Promise<unknown>
  setHeroPosition?: (value: number) => Promise<unknown>
}

type QuestionInput = {
  label: string
  type: string
  description?: string
  required: boolean
  options?: string[]
  showIf?: QuestionCondition | null
  fileKinds?: ApplicantFileKind[] | null
}

type AiQuestionGenerationMode = 'fill_gaps' | 'replace'

const props = defineProps<{
  /** Optional job title, shown as context above the preview. */
  jobTitle?: string
  /** Immediate-persistence handlers; when absent, edits stay in the model. */
  operations?: BuilderOperations
  /** The create-job wizard renders its preview in a persistent side panel. */
  showPreview?: boolean
  /** Show the public page design picker without requiring immediate-persistence
   * operations (used while a new job still only exists in memory). */
  showPageDesign?: boolean
  /** Load the career-page media library so the premium hero photo can be
   * picked while edits stay in the model (the per-job page saves as a batch). */
  heroPhoto?: boolean
  /** Forwarded to the preview so it includes automated analysis in the privacy
   * acknowledgement exactly when the public listing does. */
  aiScreeningEnabled?: boolean
  /** Present only when the parent supports AI question generation. */
  aiQuestionGenerationState?: 'idle' | 'running' | 'done' | 'failed' | 'unavailable'
  aiQuestionGenerationError?: string | null
  /** Whether the parent can restore the questions from before the latest AI draft. */
  canUndoAiQuestionGeneration?: boolean
  aiQuestionImportState?: 'idle' | 'running' | 'done' | 'failed' | 'unavailable'
  aiQuestionImportError?: string | null
  /** Live public job URL, when the job is open — linked from the design controls. */
  publicJobUrl?: string | null
}>()

const emit = defineEmits<{
  generateAiQuestions: [mode: AiQuestionGenerationMode, acknowledgeAnswerDeletion: boolean]
  undoAiQuestionGeneration: []
  importAiQuestions: [sourceText: string, acknowledgeAnswerDeletion: boolean]
}>()

const model = defineModel<ApplicationForm>({ required: true })

const busy = ref(false)
const showQuestionGenerationModeModal = ref(false)
const showQuestionImportModal = ref(false)
const aiActionRunning = computed(() =>
  props.aiQuestionGenerationState === 'running' || props.aiQuestionImportState === 'running',
)

/** Applicant answers a bulk replace would permanently destroy. */
const applicantAnswerCount = computed(() =>
  model.value.questions.reduce((total, question) => total + (question.responseCount ?? 0), 0),
)

const questionTypeLabels = computed<Record<QuestionType, string>>(() => ({
  short_text: t('dashboard.questionTypes.short_text'),
  long_text: t('dashboard.questionTypes.long_text'),
  single_select: t('dashboard.questionTypes.single_select'),
  multi_select: t('dashboard.questionTypes.multi_select'),
  number: t('dashboard.questionTypes.number'),
  date: t('dashboard.questionTypes.date'),
  url: t('dashboard.questionTypes.url'),
  checkbox: t('dashboard.questionTypes.checkbox'),
  file_upload: t('dashboard.questionTypes.file_upload'),
  ranking: t('dashboard.questionTypes.ranking'),
}))

/**
 * Hidden / optional / required — shared by the phone and CV controls. The CV
 * used to be a two-state Required/Off switch, which made "not required" mean
 * "no upload field at all": a role that merely did not insist on a CV gave
 * candidates no way to send one. Off is now `hidden`, deliberately chosen.
 */
const fieldRequirementOptions = computed(() => [
  { value: 'hidden', label: t('dashboard.applicationBuilder.hidden') },
  { value: 'optional', label: t('dashboard.applicationBuilder.optional') },
  { value: 'required', label: t('dashboard.applicationBuilder.required') },
] as const)

// ─────────────────────────────────────────────
// Question CRUD (operates on the model in place)
// ─────────────────────────────────────────────
const showAddForm = ref(false)
const editingQuestion = ref<DraftQuestion | null>(null)
const questionActionError = ref<string | null>(null)
const draggedQuestionId = ref<string | null>(null)
const questionDropTarget = ref<{ id: string; position: 'before' | 'after' } | null>(null)
let nextQuestionId = 0

/**
 * Flags a question already on the form, not just the one being typed: most
 * protected-trait questions get here by import or AI draft, and the recruiter
 * reviewing the finished form is the last person who sees it before applicants
 * do. Computed from the draft so it covers unsaved questions too — the server
 * returns the same verdict on `protectedTraitCategories` for saved ones.
 */
function protectedTraitsOf(question: DraftQuestion) {
  return protectedTraitCategoriesIn(`${question.label}\n${question.description ?? ''}`)
}

function protectedTraitTitle(question: DraftQuestion) {
  const names = protectedTraitsOf(question)
    .map(category => t(`compliance.protectedTrait.categories.${category}`))
  return `${t('compliance.protectedTrait.categoriesLabel')} ${names.join(', ')}`
}

/**
 * Choice / checkbox questions the question being edited may depend on: any
 * other one on the form, except those that already depend on it (that would
 * be a loop). Null for a question being added — every existing one is fair.
 */
function conditionSourcesFor(questionId: string | null) {
  return model.value.questions
    .filter(q => q.id !== questionId && isConditionTriggerType(q.type))
    .filter(q => !questionId || !conditionCreatesCycle(model.value.questions, questionId, q.id))
    .map(q => ({ id: q.id, label: q.label, type: q.type, options: q.options ?? null }))
}

/** "Shown when <question>" for the list row; null when always shown. */
function conditionLabelOf(question: DraftQuestion): string | null {
  if (!question.showIf) return null
  const trigger = model.value.questions.find(q => q.id === question.showIf!.questionId)
  return trigger ? t('jobs.form.conditionalHint', { question: trigger.label }) : null
}

function newDraftId() {
  // Stable, collision-free across a session; distinct from server ids.
  return `draft-${Date.now()}-${nextQuestionId++}`
}

function startAdd() {
  if (model.value.questions.length >= 50) {
    questionActionError.value = t('dashboard.applicationBuilder.errQuestionLimit')
    return
  }
  editingQuestion.value = null
  showAddForm.value = true
  questionActionError.value = null
}

function startEdit(q: DraftQuestion) {
  editingQuestion.value = q
  showAddForm.value = false
  questionActionError.value = null
}

function requestAiQuestions() {
  if (model.value.questions.length > 0) {
    showQuestionGenerationModeModal.value = true
    return
  }
  emit('generateAiQuestions', 'replace', false)
}

function selectAiQuestionGenerationMode(mode: AiQuestionGenerationMode, acknowledgeAnswerDeletion: boolean) {
  showQuestionGenerationModeModal.value = false
  emit('generateAiQuestions', mode, acknowledgeAnswerDeletion)
}

/** Run a delegated persistence handler, surfacing failures inline. */
async function runOp(op: () => Promise<unknown>): Promise<boolean> {
  busy.value = true
  questionActionError.value = null
  try {
    await op()
    return true
  } catch (err: any) {
    questionActionError.value = err?.data?.statusMessage ?? t('dashboard.applicationBuilder.errGeneric')
    return false
  } finally {
    busy.value = false
  }
}

async function handleAddQuestion(data: QuestionInput) {
  if (props.operations) {
    if (await runOp(() => props.operations!.addQuestion(data))) showAddForm.value = false
    return
  }
  model.value.questions.push({
    id: newDraftId(),
    label: data.label,
    type: data.type as QuestionType,
    description: data.description ?? null,
    required: data.required,
    options: data.options ?? null,
    showIf: data.showIf ?? null,
    fileKinds: data.fileKinds ?? null,
  })
  showAddForm.value = false
  questionActionError.value = null
}

async function handleUpdateQuestion(data: QuestionInput) {
  if (!editingQuestion.value) return
  const id = editingQuestion.value.id
  if (props.operations) {
    if (await runOp(() => props.operations!.updateQuestion(id, data))) editingQuestion.value = null
    return
  }
  const index = model.value.questions.findIndex((q) => q.id === id)
  if (index === -1) return
  const existing = model.value.questions[index]
  if (!existing) return
  model.value.questions[index] = {
    id: existing.id,
    label: data.label,
    type: data.type as QuestionType,
    description: data.description ?? null,
    required: data.required,
    options: data.options ?? null,
    showIf: data.showIf ?? null,
    fileKinds: data.fileKinds ?? null,
    responseCount: existing.responseCount,
  }
  // A changed type or option list may strand rules that waited on it.
  model.value.questions = pruneStaleConditions(model.value.questions)
  editingQuestion.value = null
  questionActionError.value = null
}

async function handleDeleteQuestion(questionId: string) {
  if (props.operations) {
    if (await runOp(() => props.operations!.deleteQuestion(questionId)) && editingQuestion.value?.id === questionId) {
      editingQuestion.value = null
    }
    return
  }
  const index = model.value.questions.findIndex((q) => q.id === questionId)
  if (index === -1) return
  model.value.questions.splice(index, 1)
  // Questions that hung off this one now show to everyone.
  model.value.questions = pruneStaleConditions(model.value.questions)
  if (editingQuestion.value?.id === questionId) editingQuestion.value = null
  questionActionError.value = null
}

function questionDropPosition(event: DragEvent): 'before' | 'after' {
  const row = event.currentTarget as HTMLElement | null
  if (!row) return 'before'
  const bounds = row.getBoundingClientRect()
  return event.clientY < bounds.top + bounds.height / 2 ? 'before' : 'after'
}

function handleQuestionDragStart(event: DragEvent, questionId: string) {
  if (busy.value || !event.dataTransfer) {
    event.preventDefault()
    return
  }
  draggedQuestionId.value = questionId
  event.dataTransfer.effectAllowed = 'move'
  event.dataTransfer.setData('text/plain', questionId)
}

function handleQuestionDragOver(event: DragEvent, questionId: string) {
  event.preventDefault()
  if (!draggedQuestionId.value || draggedQuestionId.value === questionId) {
    questionDropTarget.value = null
    return
  }
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
  questionDropTarget.value = { id: questionId, position: questionDropPosition(event) }
}

function handleQuestionDragEnd() {
  draggedQuestionId.value = null
  questionDropTarget.value = null
}

async function handleQuestionDrop(event: DragEvent, targetQuestionId: string) {
  event.preventDefault()
  const sourceQuestionId = draggedQuestionId.value ?? event.dataTransfer?.getData('text/plain')
  const position = questionDropPosition(event)
  handleQuestionDragEnd()
  if (!sourceQuestionId || sourceQuestionId === targetQuestionId) return

  const previousQuestions = [...model.value.questions]
  const reorderedQuestions = [...previousQuestions]
  const sourceIndex = reorderedQuestions.findIndex((question) => question.id === sourceQuestionId)
  if (sourceIndex === -1) return

  const [movedQuestion] = reorderedQuestions.splice(sourceIndex, 1)
  if (!movedQuestion) return
  const targetIndex = reorderedQuestions.findIndex((question) => question.id === targetQuestionId)
  if (targetIndex === -1) return
  reorderedQuestions.splice(position === 'after' ? targetIndex + 1 : targetIndex, 0, movedQuestion)

  if (reorderedQuestions.every((question, index) => question.id === previousQuestions[index]?.id)) return
  model.value.questions = reorderedQuestions
  questionActionError.value = null

  if (!props.operations) return
  const order = reorderedQuestions.map((question, index) => ({ id: question.id, displayOrder: index }))
  if (!await runOp(() => props.operations!.reorderQuestions(order))) {
    model.value.questions = previousQuestions
  }
}

function setResumeRequirement(value: 'hidden' | 'optional' | 'required') {
  if (model.value.resumeRequirement === value) return
  if (props.operations) {
    const prev = model.value.resumeRequirement
    model.value.resumeRequirement = value
    runOp(() => props.operations!.setResumeRequirement(value)).then((ok) => {
      if (!ok) model.value.resumeRequirement = prev
    })
    return
  }
  model.value.resumeRequirement = value
}

function setPhoneRequirement(value: 'hidden' | 'optional' | 'required') {
  if (model.value.phoneRequirement === value) return
  if (props.operations) {
    const previous = model.value.phoneRequirement
    model.value.phoneRequirement = value
    runOp(() => props.operations!.setPhoneRequirement(value)).then((ok) => {
      if (!ok) model.value.phoneRequirement = previous
    })
    return
  }
  model.value.phoneRequirement = value
}

function setRequireCoverLetter(value: boolean) {
  if (model.value.requireCoverLetter === value) return
  if (props.operations) {
    const prev = model.value.requireCoverLetter
    model.value.requireCoverLetter = value
    runOp(() => props.operations!.setRequireCoverLetter(value)).then((ok) => {
      if (!ok) model.value.requireCoverLetter = prev
    })
    return
  }
  model.value.requireCoverLetter = value
}

// ─────────────────────────────────────────────
// Page design + premium hero photo
// ─────────────────────────────────────────────
const pageDesignVisible = computed(() => props.showPageDesign || !!props.operations?.setPageDesign)
// The hero photo comes from the career page's media library, so the picker
// is the same one the career builder uses. Fetched wherever page design shows —
// the per-job page and the create-job wizard — since the logo lives here too.
const careerPage = props.heroPhoto || props.showPageDesign || props.operations?.setPageDesign
  ? useCareerPage()
  : null
const currentDesign = computed<JobPageDesign>(() => model.value.pageDesign ?? 'classic')
const heroLibrary = computed(() => careerPage?.library.value ?? [])
const heroAsset = computed(() =>
  model.value.heroAssetId ? careerPage?.libraryMap.value[model.value.heroAssetId] ?? null : null)
const careerBannerUrl = computed(() => careerPage?.bannerUrl.value ?? null)
const showHeroPicker = ref(false)
// The slider edits a draft and persists on release, not on every pixel.
const heroPositionDraft = ref(model.value.heroPosition ?? 50)
watch(() => model.value.heroPosition, (v) => { heroPositionDraft.value = v ?? 50 })

// ─────────────────────────────────────────────
// Company logo
// ─────────────────────────────────────────────
/**
 * The logo candidates see above this job's page and its application form.
 *
 * It belongs to the career page, not to this job, which is why the controls
 * save on their own the moment they change rather than riding the page's save
 * bar — and why the copy says so. It is here anyway because this is the screen
 * a recruiter is on when they look at what candidates will see, and "no logo"
 * is the single most visible thing wrong with a new workspace's job page. The
 * alternative is a trip to Career page → Design for a one-time upload.
 */
const { activeOrg } = useCurrentOrg()
const { allowed: canManageBrand } = usePermission({ organization: ['update'] })
/** Shown wherever the career page is loaded, i.e. alongside the page design. */
const logoControlsVisible = computed(() => !!careerPage)
/** The org's own upload, which is the only one there is anything to remove. */
const careerLogoUrl = computed(() => careerPage?.logoUrl.value ?? null)
/** What the candidate actually sees: the upload, else the organization avatar. */
const displayLogoUrl = computed(() => careerLogoUrl.value ?? activeOrg.value?.logo ?? null)

const logoInput = ref<HTMLInputElement | null>(null)
const logoUploading = ref(false)
const logoError = ref('')
const {
  bindings: logoEditorBindings, edit: editLogoFile, editUrl: editLogoUrl,
  apply: applyLogoEdit, cancel: cancelLogoEdit, loadingSource: loadingLogoSource,
} = useImageEditor()

/** Crops that suit a mark or a wordmark, and an export inside the 2 MB limit. */
function logoEditorOptions(): ImageEditorOptions {
  return {
    title: t('dashboard.applicationBuilder.cropTitle'),
    description: t('dashboard.applicationBuilder.cropBody'),
    aspects: [IMAGE_ASPECTS.square, IMAGE_ASPECTS.wordmark, IMAGE_ASPECTS.original],
    initialAspectId: careerPage?.logoStyle.value === 'wordmark' ? 'wordmark' : 'square',
    outputMaxPx: 1200,
    outputMaxBytes: 2 * 1024 * 1024,
    applyLabel: t('dashboard.applicationBuilder.cropApply'),
    // The upload is the editor's submit step, so a failed upload keeps the crop.
    submit: uploadLogo,
  }
}

async function uploadLogo(file: File) {
  if (!careerPage) return
  logoUploading.value = true
  try {
    await careerPage.uploadAsset('logo', file)
  }
  finally {
    logoUploading.value = false
  }
}

function handleLogoFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return

  logoError.value = ''
  if (!EDITABLE_IMAGE_TYPES.includes(file.type)) {
    logoError.value = t('dashboard.applicationBuilder.errImageType')
    return
  }
  if (file.size > 2 * 1024 * 1024) {
    logoError.value = t('dashboard.applicationBuilder.errLogoSize')
    return
  }
  editLogoFile(file, logoEditorOptions())
}

/** Re-crop the logo already saved, without picking the file again. */
async function cropCurrentLogo() {
  const url = careerLogoUrl.value
  if (!url || loadingLogoSource.value) return
  logoError.value = ''
  try {
    await editLogoUrl(url, { ...logoEditorOptions(), fileName: 'logo' })
  }
  catch (err: any) {
    logoError.value = err?.message ?? t('dashboard.applicationBuilder.errLogoLoad')
  }
}

async function removeLogo() {
  if (!careerPage) return
  logoError.value = ''
  logoUploading.value = true
  try {
    await careerPage.removeAsset('logo')
  }
  catch (err: any) {
    logoError.value = err?.data?.statusMessage ?? err?.message ?? t('dashboard.applicationBuilder.errLogoRemove')
  }
  finally {
    logoUploading.value = false
  }
}

function setPageDesign(value: JobPageDesign) {
  if (currentDesign.value === value) return
  const prev = currentDesign.value
  model.value.pageDesign = value
  if (props.operations?.setPageDesign) {
    runOp(() => props.operations!.setPageDesign!(value)).then((ok) => {
      if (!ok) model.value.pageDesign = prev
    })
  }
}

function setHeroAsset(assetId: string | null) {
  showHeroPicker.value = false
  if ((model.value.heroAssetId ?? null) === assetId) return
  const prev = model.value.heroAssetId ?? null
  model.value.heroAssetId = assetId
  if (props.operations?.setHeroAsset) {
    runOp(() => props.operations!.setHeroAsset!(assetId)).then((ok) => {
      if (!ok) model.value.heroAssetId = prev
    })
  }
}

function commitHeroPosition() {
  const value = Math.min(100, Math.max(0, Math.round(Number(heroPositionDraft.value) || 0)))
  if ((model.value.heroPosition ?? 50) === value) return
  const prev = model.value.heroPosition ?? 50
  model.value.heroPosition = value
  if (props.operations?.setHeroPosition) {
    runOp(() => props.operations!.setHeroPosition!(value)).then((ok) => {
      if (!ok) {
        model.value.heroPosition = prev
        heroPositionDraft.value = prev
      }
    })
  }
}

const questionsAnchor = ref<HTMLElement | null>(null)
const documentsAnchor = ref<HTMLElement | null>(null)
const personalInformationAnchor = ref<HTMLElement | null>(null)

/** Clicking a field in the preview jumps to (and opens) its editor on the left. */
function handleEditField(field: string) {
  if (field === 'phone') {
    personalInformationAnchor.value?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    return
  }
  if (field === 'resume' || field === 'coverLetter') {
    documentsAnchor.value?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    return
  }
  if (field.startsWith('question:')) {
    const id = field.slice('question:'.length)
    const q = model.value.questions.find((qq) => qq.id === id)
    if (q) {
      startEdit(q)
      nextTick(() => questionsAnchor.value?.scrollIntoView({ behavior: 'smooth', block: 'center' }))
    }
    return
  }
  // Name and email are mandatory, fixed fields — nothing to edit.
}

// The AI question controls appear only when the parent wires them up and the
// org is not in AI-Free mode.
const { aiFeature } = useAiFeatures()
const showAiQuestions = computed(() => !!props.aiQuestionGenerationState && aiFeature('screeningQuestionGeneration'))
</script>

<template>
  <div
    class="grid grid-cols-1 items-start gap-6 lg:gap-8"
    :class="{ 'lg:grid-cols-2': showPreview !== false }"
    :aria-busy="busy"
  >
    <!-- ── Controls ─────────────────────────────── -->
    <div class="space-y-8">
      <!-- The wizard supplies its own heading and has no side-by-side preview to point at. -->
      <div v-if="showPreview !== false">
        <p class="text-xs font-semibold text-surface-400 dark:text-surface-500 uppercase tracking-wider mb-3">{{ $t('dashboard.applicationBuilder.title') }}</p>
        <p class="text-sm text-surface-500 dark:text-surface-400 leading-relaxed">
          {{ tw('dashboard.applicationBuilder.subtitle') }}
        </p>
      </div>

      <!-- Page design -->
      <div v-if="pageDesignVisible">
        <h2 class="text-base font-semibold text-surface-900 dark:text-surface-100 pb-3 border-b border-surface-100 dark:border-surface-800">{{ $t('dashboard.applicationBuilder.pageDesign') }}</h2>
        <p class="mt-3 text-xs text-surface-400 dark:text-surface-500">{{ tw('dashboard.applicationBuilder.pageDesignBody') }}</p>
        <div class="mt-3 grid gap-3 sm:grid-cols-2" role="radiogroup" :aria-label="$t('dashboard.applicationBuilder.pageDesign')">
          <button
            v-for="design in JOB_PAGE_DESIGNS"
            :key="design"
            type="button"
            role="radio"
            :aria-checked="currentDesign === design"
            class="rounded-xl border p-3.5 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
            :class="currentDesign === design
              ? 'border-brand-500 bg-brand-50/50 ring-2 ring-brand-500/25 dark:bg-brand-950/30'
              : 'border-surface-200 hover:border-surface-300 dark:border-surface-700 dark:hover:border-surface-600'"
            @click="setPageDesign(design)"
          >
            <!-- Thumbnail: the layout, at a glance -->
            <div
              v-if="design === 'classic'"
              class="mb-3 h-16 overflow-hidden rounded-lg border border-surface-200 bg-surface-50 p-2 dark:border-surface-700 dark:bg-surface-800"
            >
              <div class="h-full rounded-md border border-surface-200 bg-white p-1.5 dark:border-surface-700 dark:bg-surface-900">
                <div class="h-0.5 w-full rounded bg-brand-400" />
                <div class="mt-1.5 h-1.5 w-1/2 rounded bg-surface-300 dark:bg-surface-600" />
                <div class="mt-1 h-1 w-3/4 rounded bg-surface-200 dark:bg-surface-700" />
                <div class="mt-1.5 h-2 w-8 rounded-sm bg-brand-500" />
              </div>
            </div>
            <div
              v-else
              class="relative mb-3 h-16 overflow-hidden rounded-lg"
              style="background: linear-gradient(135deg, #1e293b 0%, #0f172a 100%)"
            >
              <div class="absolute inset-0 opacity-40" style="background-image: radial-gradient(circle at 30% 30%, #fff 0, transparent 45%), radial-gradient(circle at 80% 80%, #fff 0, transparent 40%)" />
              <div class="absolute inset-x-0 top-3 flex flex-col items-center gap-1">
                <div class="h-1 w-8 rounded bg-white/50" />
                <div class="h-2 w-16 rounded bg-white" />
                <div class="h-1 w-12 rounded bg-white/60" />
                <div class="mt-0.5 h-2.5 w-10 rounded-full bg-white" />
              </div>
            </div>
            <span class="flex items-center gap-2 text-sm font-semibold text-surface-900 dark:text-surface-100">
              {{ JOB_PAGE_DESIGN_META[design].label }}
              <span
                v-if="design === 'premium'"
                class="rounded-full bg-brand-100 px-1.5 py-0.5 text-3xs font-semibold uppercase tracking-wide text-brand-700 dark:bg-brand-900/60 dark:text-brand-300"
              >{{ $t('dashboard.applicationBuilder.new') }}</span>
            </span>
            <p class="mt-1 text-xs leading-relaxed text-surface-500 dark:text-surface-400">{{ JOB_PAGE_DESIGN_META[design].description }}</p>
          </button>
        </div>

        <!-- Company logo. Career-page wide, and saved on its own. -->
        <div
          v-if="logoControlsVisible"
          class="mt-4 rounded-xl border border-surface-200 p-4 dark:border-surface-700"
        >
          <div class="flex items-start gap-4">
            <div
              class="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-white px-2 dark:bg-surface-800"
              :class="displayLogoUrl
                ? 'border-surface-200 dark:border-surface-700'
                : 'border-dashed border-surface-300 dark:border-surface-600'"
            >
              <img v-if="displayLogoUrl" :src="displayLogoUrl" alt="" class="max-h-14 w-auto max-w-full object-contain">
              <ImageUp v-else class="size-6 text-surface-400" />
            </div>
            <div class="min-w-0 flex-1">
              <p class="text-sm font-medium text-surface-900 dark:text-surface-100">{{ $t('dashboard.applicationBuilder.companyLogo') }}</p>
              <p class="mt-0.5 text-xs leading-relaxed text-surface-400 dark:text-surface-500">
                <template v-if="displayLogoUrl">{{ tw('dashboard.applicationBuilder.companyLogoBody') }}</template>
                <template v-else>{{ tw('dashboard.applicationBuilder.companyLogoEmpty') }}</template>
              </p>
              <div class="mt-2.5 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  class="inline-flex items-center gap-1.5 rounded-lg border border-surface-200 bg-white px-3 py-1.5 text-xs font-medium text-surface-700 shadow-sm transition-colors hover:bg-surface-50 disabled:opacity-50 dark:border-surface-600 dark:bg-surface-800 dark:text-surface-200 dark:hover:bg-surface-700"
                  :disabled="busy || logoUploading || !canManageBrand"
                  @click="logoInput?.click()"
                >
                  <Loader2 v-if="logoUploading" class="size-3.5 animate-spin" />
                  <ImageUp v-else class="size-3.5" />
                  {{ logoUploading ? $t('dashboard.actions.saving') : (displayLogoUrl ? $t('dashboard.applicationBuilder.replaceLogo') : $t('dashboard.applicationBuilder.uploadLogo')) }}
                </button>
                <input
                  ref="logoInput"
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  class="hidden"
                  :disabled="busy || logoUploading || !canManageBrand"
                  @change="handleLogoFile"
                >
                <button
                  v-if="careerLogoUrl"
                  type="button"
                  class="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-surface-500 transition-colors hover:text-brand-600 disabled:opacity-50 dark:text-surface-400 dark:hover:text-brand-400"
                  :disabled="busy || logoUploading || loadingLogoSource || !canManageBrand"
                  @click="cropCurrentLogo"
                >
                  <Loader2 v-if="loadingLogoSource" class="size-3.5 animate-spin" />
                  <Crop v-else class="size-3.5" />
                  {{ loadingLogoSource ? $t('dashboard.actions.loading') : $t('dashboard.applicationBuilder.crop') }}
                </button>
                <button
                  v-if="careerLogoUrl"
                  type="button"
                  class="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-surface-500 transition-colors hover:text-danger-600 disabled:opacity-50 dark:text-surface-400 dark:hover:text-danger-400"
                  :disabled="busy || logoUploading || !canManageBrand"
                  @click="removeLogo"
                >
                  <X class="size-3.5" />
                  {{ $t('dashboard.applicationBuilder.remove') }}
                </button>
              </div>
              <p v-if="logoError" class="mt-2 text-xs text-danger-600 dark:text-danger-400">{{ logoError }}</p>
              <p v-else-if="!canManageBrand" class="mt-2 text-xs text-surface-400 dark:text-surface-500">
                {{ $t('dashboard.applicationBuilder.logoPermission') }}
              </p>
              <p v-else class="mt-2 text-xs text-surface-400 dark:text-surface-500">
                {{ tw('dashboard.applicationBuilder.logoScope') }}
              </p>
            </div>
          </div>
        </div>

        <!-- Premium: hero photo + focal point -->
        <div
          v-if="currentDesign === 'premium' && careerPage"
          class="mt-4 divide-y divide-surface-100 rounded-xl border border-surface-200 dark:divide-surface-800 dark:border-surface-700"
        >
          <div class="flex items-start gap-4 p-4">
            <div class="size-20 shrink-0 overflow-hidden rounded-lg border border-surface-200 bg-surface-100 dark:border-surface-700 dark:bg-surface-800">
              <img
                v-if="heroAsset"
                :src="heroAsset.url"
                :alt="heroAsset.alt"
                class="size-full object-cover"
                :style="{ objectPosition: `center ${heroPositionDraft}%` }"
              >
              <img
                v-else-if="careerBannerUrl"
                :src="careerBannerUrl"
                alt=""
                class="size-full object-cover opacity-60"
              >
              <div v-else class="flex size-full items-center justify-center">
                <ImageIcon class="size-6 text-surface-400" />
              </div>
            </div>
            <div class="min-w-0 flex-1">
              <p class="text-sm font-medium text-surface-900 dark:text-surface-100">{{ $t('dashboard.applicationBuilder.heroPhoto') }}</p>
              <p class="mt-0.5 text-xs leading-relaxed text-surface-400 dark:text-surface-500">
                <template v-if="heroAsset">{{ heroAsset.alt || $t('dashboard.applicationBuilder.photoFromLibrary') }}</template>
                <template v-else-if="careerBannerUrl">{{ tw('dashboard.applicationBuilder.heroFallback') }}</template>
                <template v-else>{{ $t('dashboard.applicationBuilder.heroEmpty') }}</template>
              </p>
              <div class="mt-2.5 flex flex-wrap gap-2">
                <button
                  type="button"
                  class="inline-flex items-center gap-1.5 rounded-lg border border-surface-200 bg-white px-3 py-1.5 text-xs font-medium text-surface-700 shadow-sm transition-colors hover:bg-surface-50 dark:border-surface-600 dark:bg-surface-800 dark:text-surface-200 dark:hover:bg-surface-700"
                  :disabled="busy"
                  @click="showHeroPicker = true"
                >
                  <ImagePlus class="size-3.5" />
                  {{ heroAsset ? $t('dashboard.applicationBuilder.changePhoto') : $t('dashboard.applicationBuilder.choosePhoto') }}
                </button>
                <button
                  v-if="heroAsset"
                  type="button"
                  class="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-surface-500 transition-colors hover:text-danger-600 dark:text-surface-400 dark:hover:text-danger-400"
                  :disabled="busy"
                  @click="setHeroAsset(null)"
                >
                  <X class="size-3.5" />
                  {{ $t('dashboard.applicationBuilder.remove') }}
                </button>
              </div>
            </div>
          </div>
          <div v-if="heroAsset" class="p-4">
            <label for="hero-position" class="flex items-center justify-between text-sm text-surface-900 dark:text-surface-100">
              <span>{{ $t('dashboard.applicationBuilder.focalPoint') }}</span>
              <span class="text-xs text-surface-400 dark:text-surface-500">{{ heroPositionDraft }}%</span>
            </label>
            <input
              id="hero-position"
              v-model.number="heroPositionDraft"
              type="range"
              min="0"
              max="100"
              class="mt-2 w-full accent-brand-600"
              @change="commitHeroPosition"
            >
            <p class="mt-1 text-xs text-surface-400 dark:text-surface-500">{{ $t('dashboard.applicationBuilder.focalPointHint') }}</p>
          </div>
          <div class="space-y-1 p-4 text-xs leading-relaxed text-surface-500 dark:text-surface-400">
            <p>
              {{ tw('dashboard.applicationBuilder.themeNote') }}
              <NuxtLink :to="$localePath('/dashboard/settings/career-page')" class="font-medium text-brand-600 hover:underline dark:text-brand-400">{{ tw('dashboard.applicationBuilder.editCareerPage') }}</NuxtLink>
            </p>
            <p v-if="publicJobUrl">
              <a :href="publicJobUrl" target="_blank" rel="noopener" class="inline-flex items-center gap-1 font-medium text-brand-600 hover:underline dark:text-brand-400">
                {{ $t('dashboard.applicationBuilder.openLivePage') }}
                <ExternalLink class="size-3" />
              </a>
            </p>
            <p v-else>{{ tw('dashboard.applicationBuilder.publishToSee') }}</p>
          </div>
        </div>
        <div
          v-else-if="currentDesign === 'premium'"
          class="mt-4 rounded-xl border border-brand-200 bg-brand-50/60 p-4 text-xs leading-relaxed text-brand-800 dark:border-brand-900 dark:bg-brand-950/30 dark:text-brand-200"
        >
          {{ tw('dashboard.applicationBuilder.premiumNote') }}
        </div>
      </div>

      <!-- Personal information -->
      <div ref="personalInformationAnchor">
        <h2 class="text-base font-semibold text-surface-900 dark:text-surface-100 pb-3 border-b border-surface-100 dark:border-surface-800">{{ $t('dashboard.applicationBuilder.personalInfo') }}</h2>
        <div class="divide-y divide-surface-100 dark:divide-surface-800">
          <div
            v-for="field in ['First name', 'Last name', 'Email']"
            :key="field"
            class="flex items-center justify-between py-3.5 px-1"
          >
            <div class="flex items-center gap-2.5">
              <span class="text-sm text-surface-900 dark:text-surface-100">{{ field }}</span>
              <Lock class="size-3 text-surface-300 dark:text-surface-600" />
            </div>
            <span
              class="inline-flex items-center rounded-md bg-brand-50 dark:bg-brand-950/50 px-2.5 py-1 text-xs font-medium text-brand-700 dark:text-brand-300 ring-1 ring-inset ring-brand-200 dark:ring-brand-800"
            >
              {{ $t('dashboard.applicationBuilder.mandatory') }}
            </span>
          </div>
          <div class="flex flex-col gap-3 py-3.5 px-1 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <span class="text-sm text-surface-900 dark:text-surface-100">{{ $t('dashboard.applicationBuilder.phone') }}</span>
              <p class="mt-0.5 text-xs text-surface-400 dark:text-surface-500">{{ tw('dashboard.applicationBuilder.phoneHint') }}</p>
            </div>
            <div class="inline-flex self-start rounded-lg bg-surface-100 p-0.5 dark:bg-surface-800" role="radiogroup" :aria-label="$t('dashboard.applicationBuilder.ariaPhoneRequirement')">
              <button
                v-for="option in fieldRequirementOptions"
                :key="option.value"
                type="button"
                role="radio"
                :aria-checked="model.phoneRequirement === option.value"
                class="rounded-md px-2.5 py-1.5 text-xs font-medium transition-all"
                :class="model.phoneRequirement === option.value
                  ? 'bg-white text-surface-900 shadow-sm dark:bg-surface-700 dark:text-surface-100'
                  : 'text-surface-500 hover:text-surface-700 dark:text-surface-400 dark:hover:text-surface-200'"
                @click="setPhoneRequirement(option.value)"
              >
                {{ option.label }}
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- Documents -->
      <div ref="documentsAnchor">
        <h2 class="text-base font-semibold text-surface-900 dark:text-surface-100 pb-3 border-b border-surface-100 dark:border-surface-800">{{ $t('dashboard.applicationBuilder.documents') }}</h2>
        <div class="divide-y divide-surface-100 dark:divide-surface-800">
          <!-- Resume -->
          <div class="flex items-center justify-between py-4 px-1">
            <div>
              <div class="flex items-center gap-2">
                <Upload class="size-4 text-surface-400 dark:text-surface-500" />
                <span class="text-sm font-medium text-surface-900 dark:text-surface-100">{{ tw('dashboard.applicationBuilder.resume') }}</span>
              </div>
              <p class="text-xs text-surface-400 dark:text-surface-500 mt-1 ml-6">{{ $t('dashboard.applicationBuilder.resumeHint') }}</p>
            </div>
            <div class="inline-flex items-center rounded-lg bg-surface-100 dark:bg-surface-800 p-0.5" role="radiogroup" :aria-label="tw('dashboard.applicationBuilder.ariaResumeRequirement')">
              <button
                v-for="option in fieldRequirementOptions"
                :key="option.value"
                type="button"
                role="radio"
                :aria-checked="model.resumeRequirement === option.value"
                class="rounded-md px-2.5 py-1.5 text-xs font-medium transition-all"
                :class="model.resumeRequirement === option.value
                  ? 'bg-white text-surface-900 shadow-sm dark:bg-surface-700 dark:text-surface-100'
                  : 'text-surface-500 hover:text-surface-700 dark:text-surface-400 dark:hover:text-surface-200'"
                @click="setResumeRequirement(option.value)"
              >
                {{ option.label }}
              </button>
            </div>
          </div>
          <!-- Cover letter -->
          <div class="flex items-center justify-between py-4 px-1">
            <div>
              <div class="flex items-center gap-2">
                <FileText class="size-4 text-surface-400 dark:text-surface-500" />
                <span class="text-sm font-medium text-surface-900 dark:text-surface-100">{{ $t('dashboard.applicationBuilder.coverLetter') }}</span>
              </div>
              <p class="text-xs text-surface-400 dark:text-surface-500 mt-1 ml-6">{{ $t('dashboard.applicationBuilder.coverLetterHint') }}</p>
            </div>
            <div class="inline-flex items-center rounded-lg bg-surface-100 dark:bg-surface-800 p-0.5" role="radiogroup" :aria-label="$t('dashboard.applicationBuilder.ariaCoverLetterRequirement')">
              <button
                type="button"
                role="radio"
                :aria-checked="model.requireCoverLetter"
                class="px-3 py-1.5 text-xs font-medium rounded-md transition-all"
                :class="model.requireCoverLetter ? 'bg-brand-600 text-white shadow-sm' : 'text-surface-500 dark:text-surface-400 hover:text-surface-700 dark:hover:text-surface-200'"
                @click="setRequireCoverLetter(true)"
              >
                {{ $t('dashboard.applicationBuilder.required') }}
              </button>
              <button
                type="button"
                role="radio"
                :aria-checked="!model.requireCoverLetter"
                class="px-3 py-1.5 text-xs font-medium rounded-md transition-all"
                :class="!model.requireCoverLetter ? 'bg-white dark:bg-surface-700 text-surface-700 dark:text-surface-300 shadow-sm' : 'text-surface-500 dark:text-surface-400 hover:text-surface-700 dark:hover:text-surface-200'"
                @click="setRequireCoverLetter(false)"
              >
                {{ $t('dashboard.applicationBuilder.off') }}
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- Screening questions -->
      <div ref="questionsAnchor">
        <div class="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-surface-100 dark:border-surface-800">
          <h2 class="text-base font-semibold text-surface-900 dark:text-surface-100">{{ $t('dashboard.applicationBuilder.screeningQuestions') }}</h2>
          <div class="flex items-center gap-3">
            <span
              v-if="aiActionRunning"
              class="inline-flex items-center gap-1.5 text-xs font-medium text-brand-600 dark:text-brand-400"
            >
              <Loader2 class="size-3.5 animate-spin" />
              <template v-if="props.aiQuestionImportState === 'running'">{{ $t('dashboard.applicationBuilder.analyzingPasted') }}</template>
              <template v-else>{{ tw('dashboard.applicationBuilder.writingFromDescription') }}</template>
            </span>
            <span v-else-if="model.questions.length > 0" class="text-xs font-medium text-surface-400 dark:text-surface-500 tabular-nums">
              {{ model.questions.length }} {{ model.questions.length === 1 ? 'question' : 'questions' }} added
            </span>
            <button
              v-if="showAiQuestions"
              type="button"
              :disabled="aiActionRunning || busy"
              class="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-brand-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-brand-700 transition-colors hover:bg-brand-50 disabled:opacity-60 dark:border-brand-800 dark:bg-surface-900 dark:text-brand-300 dark:hover:bg-brand-950/50"
              @click="requestAiQuestions"
            >
              <Loader2 v-if="props.aiQuestionGenerationState === 'running'" class="size-3.5 animate-spin" />
              <Sparkles v-else class="size-3.5" />
              <template v-if="props.aiQuestionGenerationState === 'running'">{{ $t('dashboard.applicationBuilder.generating') }}</template>
              <template v-else-if="props.aiQuestionGenerationState === 'failed' || props.aiQuestionGenerationState === 'unavailable'">{{ $t('dashboard.applicationBuilder.tryAgain') }}</template>
              <template v-else-if="model.questions.length > 0">{{ $t('dashboard.applicationBuilder.regenerateWithAi') }}</template>
              <template v-else>{{ $t('dashboard.applicationBuilder.generateWithAi') }}</template>
            </button>
            <button
              v-if="showAiQuestions"
              type="button"
              :disabled="props.aiQuestionImportState === 'running' || busy"
              class="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-surface-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-surface-700 transition-colors hover:border-brand-200 hover:bg-brand-50 hover:text-brand-700 disabled:opacity-60 dark:border-surface-700 dark:bg-surface-900 dark:text-surface-300 dark:hover:border-brand-800 dark:hover:bg-brand-950/50 dark:hover:text-brand-300"
              @click="showQuestionImportModal = true"
            >
              <ClipboardPaste class="size-3.5" />
              {{ $t('dashboard.applicationBuilder.pasteExisting') }}
            </button>
          </div>
        </div>

        <div
          v-if="showAiQuestions && (props.aiQuestionGenerationState !== 'idle' || model.questions.length === 0)"
          class="mt-4 rounded-lg border border-brand-100 bg-brand-50/60 p-3 dark:border-brand-900 dark:bg-brand-950/30"
        >
          <div class="flex items-start gap-2.5">
            <ShieldCheck class="mt-0.5 size-4 shrink-0 text-brand-600 dark:text-brand-400" />
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <p class="text-xs font-medium text-surface-700 dark:text-surface-300">
                  <template v-if="props.aiQuestionGenerationState === 'running'">{{ $t('dashboard.applicationBuilder.aiDrafting') }}</template>
                  <template v-else-if="props.aiQuestionGenerationState === 'done' && model.questions.length === 0">{{ $t('dashboard.applicationBuilder.aiNoQuestions') }}</template>
                  <template v-else-if="props.aiQuestionGenerationState === 'done'">{{ tw('dashboard.applicationBuilder.aiDrafted') }}</template>
                  <template v-else-if="props.aiQuestionGenerationState === 'failed'">{{ $t('dashboard.applicationBuilder.aiNoSafeQuestions') }}</template>
                  <template v-else-if="props.aiQuestionGenerationState === 'unavailable'">{{ $t('dashboard.applicationBuilder.aiNeedsProvider') }}</template>
                  <template v-else>{{ tw('dashboard.applicationBuilder.aiCanDraft') }}</template>
                </p>
                <button
                  v-if="props.aiQuestionGenerationState === 'done' && props.canUndoAiQuestionGeneration"
                  type="button"
                  :disabled="aiActionRunning || busy"
                  class="inline-flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1 text-xs font-semibold text-brand-700 transition-colors hover:bg-brand-100 disabled:opacity-60 dark:text-brand-300 dark:hover:bg-brand-900/60"
                  @click="emit('undoAiQuestionGeneration')"
                >
                  <RotateCcw class="size-3.5" />
                  {{ $t('dashboard.applicationBuilder.undoAiQuestions') }}
                </button>
              </div>
              <p class="mt-1 text-xs leading-relaxed text-surface-500 dark:text-surface-400">
                <template v-if="props.aiQuestionGenerationError">{{ props.aiQuestionGenerationError }}</template>
                <template v-else>{{ $t('dashboard.applicationBuilder.safetyNote') }}</template>
              </p>
            </div>
          </div>
        </div>

        <div
          v-if="questionActionError"
          class="rounded-lg border border-danger-200 dark:border-danger-800 bg-danger-50 dark:bg-danger-950 p-3 text-sm text-danger-700 dark:text-danger-400 mt-4"
        >
          {{ questionActionError }}
          <button class="ml-2 underline" @click="questionActionError = null">{{ $t('dashboard.applicationBuilder.dismiss') }}</button>
        </div>

        <div v-if="model.questions.length > 0" class="divide-y divide-surface-100 dark:divide-surface-800">
          <div
            v-for="q in model.questions"
            :key="q.id"
            class="relative flex items-center gap-3 py-3.5 px-1 group transition-opacity"
            :class="{ 'opacity-50': draggedQuestionId === q.id }"
            @dragover="handleQuestionDragOver($event, q.id)"
            @drop="handleQuestionDrop($event, q.id)"
          >
            <div
              v-if="questionDropTarget?.id === q.id"
              class="pointer-events-none absolute inset-x-0 z-10 h-0.5 rounded-full bg-brand-500"
              :class="questionDropTarget.position === 'before' ? 'top-0' : 'bottom-0'"
            />
            <button
              type="button"
              :draggable="!busy"
              class="cursor-grab rounded p-1 text-surface-300 hover:bg-surface-100 hover:text-surface-500 active:cursor-grabbing dark:text-surface-600 dark:hover:bg-surface-800 dark:hover:text-surface-400"
              :disabled="busy"
              :aria-label="$t('dashboard.applicationBuilder.ariaDragQuestion')"
              :title="$t('dashboard.applicationBuilder.dragToReorder')"
              @dragstart="handleQuestionDragStart($event, q.id)"
              @dragend="handleQuestionDragEnd"
            >
              <GripVertical class="size-4" />
            </button>
            <div class="flex-1 min-w-0">
              <div class="flex items-center gap-2">
                <span class="text-sm font-medium text-surface-900 dark:text-surface-100 truncate">{{ q.label }}</span>
                <span
                  v-if="q.required"
                  class="inline-flex items-center rounded-md bg-brand-50 dark:bg-brand-950/50 px-2 py-0.5 text-3xs font-medium text-brand-700 dark:text-brand-300 ring-1 ring-inset ring-brand-200 dark:ring-brand-800"
                >
                  {{ $t('dashboard.applicationBuilder.required') }}
                </span>
                <span
                  v-else
                  class="inline-flex items-center rounded-md bg-surface-100 dark:bg-surface-800 px-2 py-0.5 text-3xs font-medium text-surface-500 dark:text-surface-400 ring-1 ring-inset ring-surface-200 dark:ring-surface-700"
                >
                  {{ $t('dashboard.applicationBuilder.optional') }}
                </span>
                <span
                  v-if="conditionLabelOf(q)"
                  class="inline-flex items-center rounded-md bg-info-50 dark:bg-info-950/50 px-2 py-0.5 text-3xs font-medium text-info-700 dark:text-info-300 ring-1 ring-inset ring-info-200 dark:ring-info-800 truncate max-w-48"
                  :title="conditionLabelOf(q) ?? undefined"
                >
                  {{ $t('dashboard.applicationBuilder.conditional') }}
                </span>
                <span
                  v-if="protectedTraitsOf(q).length > 0"
                  class="inline-flex items-center gap-1 rounded-md bg-warning-50 dark:bg-warning-950/50 px-2 py-0.5 text-3xs font-medium text-warning-700 dark:text-warning-300 ring-1 ring-inset ring-warning-200 dark:ring-warning-800"
                  :title="protectedTraitTitle(q)"
                >
                  <AlertTriangle class="size-3" />
                  {{ $t('compliance.protectedTrait.badge') }}
                </span>
              </div>
              <div class="flex items-center gap-1.5 mt-0.5 ml-0">
                <span class="text-xs text-surface-400 dark:text-surface-500">{{ questionTypeLabels[q.type] ?? q.type }}</span>
                <span v-if="q.description" class="text-xs text-surface-400 dark:text-surface-500 truncate">
                  &middot; {{ q.description }}
                </span>
                <span
                  v-if="(q.type === 'single_select' || q.type === 'multi_select' || q.type === 'ranking') && q.options"
                  class="text-xs text-surface-400 dark:text-surface-500"
                >
                  &middot; {{ q.options.length }} options
                </span>
              </div>
            </div>
            <div class="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity shrink-0">
              <button
                type="button"
                class="rounded p-1.5 text-surface-400 hover:text-surface-600 dark:hover:text-surface-200 hover:bg-surface-100 dark:hover:bg-surface-800 transition-colors"
                :title="$t('dashboard.applicationBuilder.edit')"
                @click="startEdit(q)"
              >
                <Pencil class="size-4" />
              </button>
              <button
                type="button"
                class="rounded p-1.5 text-surface-400 hover:text-danger-600 dark:hover:text-danger-400 hover:bg-danger-50 dark:hover:bg-danger-950 transition-colors"
                :title="$t('dashboard.applicationBuilder.delete')"
                @click="handleDeleteQuestion(q.id)"
              >
                <Trash2 class="size-4" />
              </button>
            </div>
          </div>
        </div>

        <p v-else class="text-sm text-surface-400 dark:text-surface-500 py-6 text-center">
          {{ $t('dashboard.applicationBuilder.noQuestions') }}
        </p>

        <QuestionForm
          v-if="editingQuestion"
          :key="editingQuestion.id"
          :question="editingQuestion"
          :condition-sources="conditionSourcesFor(editingQuestion.id)"
          class="mt-4 mb-2"
          @save="handleUpdateQuestion"
          @cancel="editingQuestion = null"
        />

        <QuestionForm
          v-if="showAddForm && !editingQuestion"
          :condition-sources="conditionSourcesFor(null)"
          class="mt-4 mb-2"
          @save="handleAddQuestion"
          @cancel="showAddForm = false"
        />

        <div class="mt-4 flex items-center gap-3">
          <button
            v-if="!showAddForm && !editingQuestion"
            type="button"
            :disabled="model.questions.length >= 50"
            class="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-surface-300 dark:border-surface-700 px-3 py-2 text-sm font-medium text-surface-600 dark:text-surface-400 hover:border-brand-400 dark:hover:border-brand-600 hover:text-brand-600 dark:hover:text-brand-400 hover:bg-brand-50/50 dark:hover:bg-brand-950/30 transition-colors"
            @click="startAdd"
          >
            <Plus class="size-4" />
            {{ $t('dashboard.applicationBuilder.addQuestion') }}
          </button>
        </div>

        <p class="mt-4 flex items-start gap-1.5 text-xs text-surface-400 dark:text-surface-500 leading-relaxed">
          <Zap class="size-3.5 shrink-0 mt-0.5" />
          <span>{{ $t('dashboard.applicationBuilder.automationNote') }}</span>
        </p>
      </div>
    </div>

    <!-- ── Live preview ─────────────────────────── -->
    <div v-if="showPreview !== false" class="lg:sticky lg:top-4">
      <ApplicationBuilderPreview
        :application-form="model"
        :job-details="{ title: jobTitle }"
        :ai-screening-enabled="aiScreeningEnabled"
        :page-design="currentDesign"
        :public-job-url="publicJobUrl"
        @edit-field="handleEditField"
      />
    </div>
  </div>

  <ImageEditor v-bind="logoEditorBindings" @close="cancelLogoEdit" @apply="applyLogoEdit" />

  <CareerBuilderMediaPicker
    v-if="careerPage"
    :open="showHeroPicker"
    :assets="heroLibrary"
    :selected-ids="model.heroAssetId ? [model.heroAssetId] : []"
    :upload="careerPage.uploadLibraryImage"
    :remove="careerPage.deleteLibraryImage"
    :set-alt="careerPage.setLibraryImageAlt"
    :disabled="busy"
    @close="showHeroPicker = false"
    @select="setHeroAsset"
  />

  <ScreeningQuestionImportModal
    v-if="showQuestionImportModal"
    :state="props.aiQuestionImportState ?? 'idle'"
    :error="props.aiQuestionImportError"
    :existing-question-count="model.questions.length"
    :applicant-answer-count="applicantAnswerCount"
    @close="showQuestionImportModal = false"
    @import="(sourceText, acknowledged) => emit('importAiQuestions', sourceText, acknowledged)"
  />

  <ScreeningQuestionGenerationModeModal
    v-if="showQuestionGenerationModeModal"
    :existing-question-count="model.questions.length"
    :applicant-answer-count="applicantAnswerCount"
    @close="showQuestionGenerationModeModal = false"
    @select="selectAiQuestionGenerationMode"
  />
</template>
