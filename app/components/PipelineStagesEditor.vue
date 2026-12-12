<script setup lang="ts">
/**
 * Editor for a pipeline: the organization's shared one (no `jobId`) or one
 * job's own (`jobId`). Both read and write through usePipelineStages(), so the
 * rest of the app picks the change up on refresh.
 *
 * Shared pipeline: adding a stage asks for confirmation first, because the
 * change lands on every job that follows the shared pipeline at once.
 *
 * Job pipeline: a job starts on the shared pipeline and shows it read-only
 * here, with the option to give the job its own copy. Once it has one, the
 * copy is edited in place; the three system stages stay shared with every
 * job and are shown locked. The job can go back to the shared pipeline, which
 * moves its candidates to the shared stage of the same name.
 */
import {
  Columns3, Plus, Pencil, Trash2, Check, X, Loader2, Lock, ChevronUp, ChevronDown, AlertTriangle, Info,
  GitBranch, Undo2, Building2,
} from 'lucide-vue-next'
import {
  CUSTOM_STAGE_CATEGORIES,
  MAX_STAGES_PER_ORG,
  STAGE_CATEGORY_DESCRIPTIONS,
  GRANTS_STAGE_CATEGORY_DESCRIPTIONS,
  GRANTS_STAGE_CATEGORY_LABELS,
  STAGE_CATEGORY_LABELS,
  STAGE_COLORS,
  STAGE_COLOR_CLASSES,
  STAGE_NAME_MAX_LENGTH,
  isInterviewStageKey,
  stageClasses,
  stageCreationViolation,
  type PipelineStage,
  type StageCategory,
  type StageColor,
} from '~~/shared/pipeline-stages'

/** Grant wording in a grants workspace; recruiting copy otherwise. */
const { tw, mode: workspaceMode } = useAwardTerms()
const isGrantsWorkspace = computed(() => workspaceMode.value === 'grants')
/** Category names and help as a grants workspace reads them. */
const categoryLabels = computed(() => isGrantsWorkspace.value ? GRANTS_STAGE_CATEGORY_LABELS : STAGE_CATEGORY_LABELS)
const categoryDescriptions = computed(() => isGrantsWorkspace.value ? GRANTS_STAGE_CATEGORY_DESCRIPTIONS : STAGE_CATEGORY_DESCRIPTIONS)

const { t } = useI18n()

const props = defineProps<{
  /** Edit this job's pipeline instead of the organization's shared one. */
  jobId?: string
  /** Shown in confirmations when editing a job's pipeline. */
  jobTitle?: string
}>()

const { allowed: canManage } = usePermission({ pipelineStage: ['update'] })
const { track } = useTrack()
const toast = useToast()
const localePath = useLocalePath()

const {
  stages,
  sharedStages,
  isCustomPipeline,
  sharedJobCount,
  applicationCounts,
  status: loadStatus,
  createStage,
  updateStage,
  deleteStage,
  reorderStages,
  customizeJobPipeline,
  resetJobPipeline,
} = usePipelineStages(() => props.jobId)

type CustomCategory = Exclude<StageCategory, 'new'>

const isJobScope = computed(() => !!props.jobId)
/** A job on the shared pipeline only looks at it here; edits happen on the organization page. */
const isReadOnlyView = computed(() => isJobScope.value && !isCustomPipeline.value)
const canEdit = computed(() => canManage.value && !isReadOnlyView.value)

/** Stages this pipeline owns and may change here; system stages in a job's pipeline are shared. */
function isOwnStage(stage: PipelineStage): boolean {
  return isJobScope.value ? stage.jobId === props.jobId : stage.jobId === null
}

const isBusy = ref(false)
const errorMessage = ref('')

async function run(action: () => Promise<unknown>, successMessage: string) {
  if (!canManage.value || isBusy.value) return false
  isBusy.value = true
  errorMessage.value = ''
  try {
    await action()
    toast.success(successMessage)
    return true
  }
  catch (err: any) {
    errorMessage.value = err?.data?.statusMessage ?? err?.message ?? t('dashboard.pipelineStages.errGeneric')
    return false
  }
  finally {
    isBusy.value = false
  }
}

// ─── Add ────────────────────────────────────────────────────────────

const showAddForm = ref(false)
const showAddConfirm = ref(false)
const newName = ref('')
const newColor = ref<StageColor>('indigo')
const newCategory = ref<CustomCategory>('in_progress')

const addViolation = computed(() => newName.value.trim()
  ? stageCreationViolation(stages.value, newName.value)
  : null)

const canAddMore = computed(() => stages.value.length < MAX_STAGES_PER_ORG)

function openAddForm() {
  // Pick the first palette colour not already in use, so new stages stay distinct.
  const used = new Set(stages.value.map(s => s.color))
  newColor.value = STAGE_COLORS.find(c => !used.has(c)) ?? 'indigo'
  newName.value = ''
  newCategory.value = 'in_progress'
  showAddForm.value = true
}

/**
 * On the shared pipeline the stage lands on every job at once, so the form
 * hands over to a confirmation first. A job's own pipeline only affects that
 * job and adds straight away.
 */
function requestAdd() {
  const name = newName.value.trim()
  if (!name || addViolation.value) return
  if (isJobScope.value) {
    void submitAdd()
    return
  }
  showAddConfirm.value = true
}

async function submitAdd() {
  const name = newName.value.trim()
  if (!name || addViolation.value) return
  showAddConfirm.value = false
  const ok = await run(
    () => createStage({ name, color: newColor.value, category: newCategory.value, jobId: props.jobId }),
    `Added "${name}"`,
  )
  if (ok) {
    track('pipeline_stage_created', { category: newCategory.value, scope: isJobScope.value ? 'job' : 'organization' })
    showAddForm.value = false
  }
}

// ─── Edit ───────────────────────────────────────────────────────────

const editingId = ref<string | null>(null)
const editName = ref('')
const editColor = ref<StageColor>('gray')
const editCategory = ref<CustomCategory>('in_progress')

function startEdit(stage: PipelineStage) {
  editingId.value = stage.id
  editName.value = stage.name
  editColor.value = stage.color
  editCategory.value = (stage.category === 'new' ? 'in_progress' : stage.category) as CustomCategory
}

function cancelEdit() {
  editingId.value = null
}

const editViolation = computed(() => {
  const current = stages.value.find(s => s.id === editingId.value)
  if (!current || !editName.value.trim()) return null
  if (editName.value.trim().toLowerCase() === current.name.toLowerCase()) return null
  return stageCreationViolation(stages.value.filter(s => s.id !== current.id), editName.value)
})

async function submitEdit() {
  const current = stages.value.find(s => s.id === editingId.value)
  if (!current || editViolation.value) return
  const name = editName.value.trim()
  if (!name) return
  const payload: { name?: string, color?: StageColor, category?: CustomCategory } = {}
  if (name !== current.name) payload.name = name
  if (editColor.value !== current.color) payload.color = editColor.value
  if (!current.isSystem && editCategory.value !== current.category) payload.category = editCategory.value
  if (Object.keys(payload).length === 0) {
    editingId.value = null
    return
  }
  const ok = await run(() => updateStage(current.id, payload), `Saved "${name}"`)
  if (ok) {
    track('pipeline_stage_updated', { fields: Object.keys(payload), scope: isJobScope.value ? 'job' : 'organization' })
    editingId.value = null
  }
}

// ─── Reorder ────────────────────────────────────────────────────────

/** Stages that can swap places with `stage`: same category, adjacent, and both owned by this pipeline. */
function neighbour(stage: PipelineStage, direction: -1 | 1): PipelineStage | null {
  if (!isOwnStage(stage)) return null
  const index = stages.value.findIndex(s => s.id === stage.id)
  const other = stages.value[index + direction]
  return other && other.category === stage.category && isOwnStage(other) ? other : null
}

async function move(stage: PipelineStage, direction: -1 | 1) {
  const other = neighbour(stage, direction)
  if (!other) return
  const ids = stages.value.map(s => s.id)
  const a = ids.indexOf(stage.id)
  const b = ids.indexOf(other.id)
  ;[ids[a], ids[b]] = [ids[b]!, ids[a]!]
  const ok = await run(() => reorderStages(ids, props.jobId), t('dashboard.pipelineStages.orderSaved'))
  if (ok) track('pipeline_stage_reordered', { scope: isJobScope.value ? 'job' : 'organization' })
}

// ─── Delete ─────────────────────────────────────────────────────────

const deletingStage = ref<PipelineStage | null>(null)
const deleteTarget = ref('')

const deleteTargets = computed(() => stages.value.filter(s => s.id !== deletingStage.value?.id))
const deletingCount = computed(() => deletingStage.value ? (applicationCounts.value[deletingStage.value.key] ?? 0) : 0)

function startDelete(stage: PipelineStage) {
  deletingStage.value = stage
  // Default: the stage right before it in the pipeline, else the inbox.
  const index = stages.value.findIndex(s => s.id === stage.id)
  const previous = stages.value[index - 1] ?? stages.value.find(s => s.category === 'new')
  deleteTarget.value = previous?.key ?? 'new'
}

async function confirmDelete() {
  const stage = deletingStage.value
  if (!stage || !deleteTarget.value) return
  const ok = await run(
    () => deleteStage(stage.id, deleteTarget.value),
    `Deleted "${stage.name}"`,
  )
  if (ok) {
    track('pipeline_stage_deleted', { moved_applications: deletingCount.value, scope: isJobScope.value ? 'job' : 'organization' })
    deletingStage.value = null
  }
}

// ─── Own pipeline on / off (job scope) ──────────────────────────────

const showCustomizeConfirm = ref(false)
const showResetConfirm = ref(false)

/** Applications of this job currently in stages its own pipeline would replace. */
const jobApplicationCount = computed(() => stages.value.reduce((sum, stage) => sum + (applicationCounts.value[stage.key] ?? 0), 0))

async function confirmCustomize() {
  if (!props.jobId) return
  const id = props.jobId
  const ok = await run(() => customizeJobPipeline(id), tw('dashboard.pipelineStages.nowOwnPipeline'))
  if (ok) {
    track('job_pipeline_customized', { job_id: id })
    showCustomizeConfirm.value = false
  }
}

async function confirmReset() {
  if (!props.jobId) return
  const id = props.jobId
  const ok = await run(() => resetJobPipeline(id), t('dashboard.pipelineStages.backOnShared'))
  if (ok) {
    track('job_pipeline_reset', { job_id: id })
    showResetConfirm.value = false
  }
}

// ─── Presentation ───────────────────────────────────────────────────

const groups = computed(() => {
  const order: StageCategory[] = ['new', 'in_progress', 'hired', 'rejected']
  return order
    .map(category => ({
      category,
      label: categoryLabels.value[category],
      description: categoryDescriptions.value[category],
      stages: stages.value.filter(s => s.category === category),
    }))
    .filter(group => group.stages.length > 0)
})

const categoryOptions = CUSTOM_STAGE_CATEGORIES.map(category => ({
  value: category,
  label: categoryLabels.value[category],
  description: categoryDescriptions.value[category],
}))

function sharedLockTitle(stage: PipelineStage): string {
  if (isJobScope.value && stage.isSystem) return tw('dashboard.pipelineStages.sharedLockTitle')
  return t('dashboard.pipelineStages.builtInLockTitle')
}

const inputClass = 'rounded-md border border-surface-300 dark:border-surface-600 bg-white dark:bg-surface-900 px-2.5 py-1.5 text-sm text-surface-800 dark:text-surface-200 focus:outline-none focus:ring-2 focus:ring-brand-500/40'
const modalCardClass = 'w-full max-w-md rounded-2xl border border-surface-200 dark:border-surface-800 bg-white dark:bg-surface-900 p-6 shadow-xl'
const secondaryButtonClass = 'rounded-lg px-3.5 py-2 text-sm font-medium text-surface-600 dark:text-surface-300 hover:bg-surface-100 dark:hover:bg-surface-800 transition-colors'
const primaryButtonClass = 'inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-brand-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed'
</script>

<template>
  <div>
    <!-- Header: scope notice on its own row, actions beneath it -->
    <div class="mb-6 space-y-4">
      <div v-if="isJobScope || sharedJobCount > 0">
        <template v-if="isJobScope">
          <div
            v-if="isCustomPipeline"
            class="flex items-start gap-2.5 rounded-lg border border-brand-200 dark:border-brand-900 bg-brand-50/60 dark:bg-brand-950/20 px-4 py-3 text-sm text-surface-700 dark:text-surface-200"
          >
            <GitBranch class="mt-0.5 size-4 shrink-0 text-brand-600 dark:text-brand-400" />
            <span>
              {{ tw('dashboard.pipelineStages.ownPipelineNote') }}
            </span>
          </div>
          <div
            v-else
            class="flex items-start gap-2.5 rounded-lg border border-surface-200 dark:border-surface-800 bg-surface-50 dark:bg-surface-900 px-4 py-3 text-sm text-surface-600 dark:text-surface-300"
          >
            <Building2 class="mt-0.5 size-4 shrink-0 text-surface-400" />
            <span>
              <i18n-t keypath="dashboard.pipelineStages.sharedNote" tag="span" scope="global">
                <template #link>
                  <NuxtLink :to="localePath('/dashboard/settings/pipeline')" class="font-medium text-brand-600 dark:text-brand-400 hover:underline">{{ $t('dashboard.pipelineStages.orgPipelineLink') }}</NuxtLink>
                </template>
              </i18n-t>
            </span>
          </div>
        </template>
        <div
          v-else-if="sharedJobCount > 0"
          class="flex items-start gap-2.5 rounded-lg border border-surface-200 dark:border-surface-800 bg-surface-50 dark:bg-surface-900 px-4 py-3 text-sm text-surface-600 dark:text-surface-300"
        >
          <Building2 class="mt-0.5 size-4 shrink-0 text-surface-400" />
          <span>
            {{ tw('dashboard.pipelineStages.jobsFollow', sharedJobCount) }}
            <template v-if="isGrantsWorkspace">A program that needs different stages can get its own pipeline from its pipeline page.</template>
            <template v-else>A job that needs different stages can get its own pipeline from its pipeline page.</template>
          </span>
        </div>
      </div>

      <div v-if="canManage" class="flex flex-wrap items-center gap-2">
        <template v-if="isReadOnlyView">
          <button
            type="button"
            :class="primaryButtonClass"
            :disabled="isBusy"
            @click="showCustomizeConfirm = true"
          >
            <GitBranch class="size-4" />
            {{ tw('dashboard.pipelineStages.giveOwnPipeline') }}
          </button>
        </template>
        <template v-else>
          <button
            v-if="isJobScope"
            type="button"
            class="inline-flex items-center gap-1.5 rounded-lg border border-surface-300 dark:border-surface-700 px-3.5 py-2 text-sm font-medium text-surface-600 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-800 transition-colors disabled:opacity-50"
            :disabled="isBusy"
            @click="showResetConfirm = true"
          >
            <Undo2 class="size-4" />
            {{ $t('dashboard.pipelineStages.useShared') }}
          </button>
          <button
            type="button"
            :class="primaryButtonClass"
            :disabled="!canAddMore || isBusy"
            :title="canAddMore ? undefined : $t('dashboard.pipelineStages.maxStages', { max: MAX_STAGES_PER_ORG })"
            @click="openAddForm"
          >
            <Plus class="size-4" />
            {{ $t('dashboard.pipelineStages.addStage') }}
          </button>
        </template>
      </div>
    </div>

    <div
      v-if="!canManage"
      class="mb-5 flex items-start gap-2.5 rounded-lg border border-surface-200 dark:border-surface-800 bg-surface-50 dark:bg-surface-900 px-4 py-3 text-sm text-surface-600 dark:text-surface-300"
    >
      <Lock class="mt-0.5 size-4 shrink-0 text-surface-400" />
      <span>{{ $t('dashboard.pipelineStages.readOnlyNote') }}</span>
    </div>

    <div
      v-if="errorMessage"
      class="mb-5 flex items-start gap-2.5 rounded-lg border border-danger-200 dark:border-danger-900 bg-danger-50 dark:bg-danger-950/40 px-4 py-3 text-sm text-danger-700 dark:text-danger-300"
    >
      <AlertTriangle class="mt-0.5 size-4 shrink-0" />
      <span>{{ errorMessage }}</span>
    </div>

    <!-- Add form -->
    <div
      v-if="showAddForm && canEdit"
      class="mb-6 rounded-xl border border-brand-200 dark:border-brand-900 bg-brand-50/40 dark:bg-brand-950/20 p-4"
    >
      <h2 class="text-sm font-semibold text-surface-900 dark:text-surface-100 mb-3">{{ $t('dashboard.pipelineStages.newStage') }}</h2>
      <div class="grid gap-3 sm:grid-cols-[1fr_auto]">
        <div>
          <label class="block text-xs font-medium text-surface-500 dark:text-surface-400 mb-1">{{ $t('dashboard.pipelineStages.name') }}</label>
          <input
            v-model="newName"
            type="text"
            :maxlength="STAGE_NAME_MAX_LENGTH"
            :placeholder="$t('dashboard.pipelineStages.phStageName')"
            class="w-full"
            :class="inputClass"
            autofocus
            @keydown.enter.prevent="requestAdd"
            @keydown.esc="showAddForm = false"
          >
          <p v-if="addViolation" class="mt-1 text-xs text-danger-600 dark:text-danger-400">{{ addViolation.message }}</p>
        </div>
        <div>
          <label class="block text-xs font-medium text-surface-500 dark:text-surface-400 mb-1">{{ $t('dashboard.pipelineStages.type') }}</label>
          <select v-model="newCategory" :class="inputClass">
            <option v-for="option in categoryOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
          </select>
        </div>
      </div>
      <p class="mt-1.5 text-xs text-surface-500 dark:text-surface-400">
        {{ categoryDescriptions[newCategory] }}
      </p>
      <div class="mt-3">
        <label class="block text-xs font-medium text-surface-500 dark:text-surface-400 mb-1.5">{{ $t('dashboard.pipelineStages.colour') }}</label>
        <div class="flex flex-wrap gap-1.5">
          <button
            v-for="color in STAGE_COLORS"
            :key="color"
            type="button"
            class="size-6 rounded-full ring-2 ring-offset-2 ring-offset-white dark:ring-offset-surface-900 transition-transform hover:scale-110"
            :class="[STAGE_COLOR_CLASSES[color].dot, newColor === color ? 'ring-surface-900 dark:ring-surface-100' : 'ring-transparent']"
            :title="color"
            :aria-label="color"
            :aria-pressed="newColor === color"
            @click="newColor = color"
          />
        </div>
      </div>
      <div class="mt-4 flex items-center gap-2">
        <button
          type="button"
          :class="primaryButtonClass"
          :disabled="!newName.trim() || !!addViolation || isBusy"
          @click="requestAdd"
        >
          <Loader2 v-if="isBusy" class="size-4 animate-spin" />
          <Check v-else class="size-4" />
          {{ $t('dashboard.pipelineStages.addStage') }}
        </button>
        <button type="button" :class="secondaryButtonClass" @click="showAddForm = false">
          {{ $t('dashboard.pipelineStages.cancel') }}
        </button>
      </div>
    </div>

    <!-- Loading -->
    <div v-if="loadStatus === 'pending' && stages.length === 0" class="py-16 text-center text-sm text-surface-400">
      <Loader2 class="mx-auto mb-2 size-5 animate-spin" />
      {{ $t('dashboard.pipelineStages.loading') }}
    </div>

    <!-- Groups -->
    <div v-else class="space-y-6">
      <section v-for="group in groups" :key="group.category">
        <div class="mb-2 flex items-baseline gap-2">
          <h2 class="text-xs font-semibold uppercase tracking-wide text-surface-500 dark:text-surface-400">{{ group.label }}</h2>
          <span class="text-xs text-surface-400 dark:text-surface-500">{{ group.description }}</span>
        </div>

        <ul class="card divide-y divide-surface-100 dark:divide-surface-800 overflow-hidden">
          <li
            v-for="stage in group.stages"
            :key="stage.id"
            class="px-4 py-3"
          >
            <!-- Edit row -->
            <div v-if="editingId === stage.id" class="space-y-3">
              <div class="grid gap-3 sm:grid-cols-[1fr_auto]">
                <div>
                  <label class="block text-xs font-medium text-surface-500 dark:text-surface-400 mb-1">{{ $t('dashboard.pipelineStages.name') }}</label>
                  <input
                    v-model="editName"
                    type="text"
                    :maxlength="STAGE_NAME_MAX_LENGTH"
                    class="w-full"
                    :class="inputClass"
                    @keydown.enter.prevent="submitEdit"
                    @keydown.esc="cancelEdit"
                  >
                  <p v-if="editViolation" class="mt-1 text-xs text-danger-600 dark:text-danger-400">{{ editViolation.message }}</p>
                </div>
                <div v-if="!stage.isSystem">
                  <label class="block text-xs font-medium text-surface-500 dark:text-surface-400 mb-1">{{ $t('dashboard.pipelineStages.type') }}</label>
                  <select v-model="editCategory" :class="inputClass">
                    <option v-for="option in categoryOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
                  </select>
                </div>
              </div>
              <div>
                <label class="block text-xs font-medium text-surface-500 dark:text-surface-400 mb-1.5">{{ $t('dashboard.pipelineStages.colour') }}</label>
                <div class="flex flex-wrap gap-1.5">
                  <button
                    v-for="color in STAGE_COLORS"
                    :key="color"
                    type="button"
                    class="size-6 rounded-full ring-2 ring-offset-2 ring-offset-white dark:ring-offset-surface-900 transition-transform hover:scale-110"
                    :class="[STAGE_COLOR_CLASSES[color].dot, editColor === color ? 'ring-surface-900 dark:ring-surface-100' : 'ring-transparent']"
                    :title="color"
                    :aria-label="color"
                    :aria-pressed="editColor === color"
                    @click="editColor = color"
                  />
                </div>
              </div>
              <div class="flex items-center gap-2">
                <button
                  type="button"
                  class="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-700 transition-colors disabled:opacity-50"
                  :disabled="!editName.trim() || !!editViolation || isBusy"
                  @click="submitEdit"
                >
                  <Loader2 v-if="isBusy" class="size-4 animate-spin" />
                  <Check v-else class="size-4" />
                  {{ $t('dashboard.pipelineStages.save') }}
                </button>
                <button
                  type="button"
                  class="rounded-lg px-3 py-1.5 text-sm font-medium text-surface-600 dark:text-surface-300 hover:bg-surface-100 dark:hover:bg-surface-800 transition-colors"
                  @click="cancelEdit"
                >
                  {{ $t('dashboard.pipelineStages.cancel') }}
                </button>
              </div>
            </div>

            <!-- Display row -->
            <div v-else class="flex items-center gap-3">
              <span class="size-3 shrink-0 rounded-full" :class="stageClasses(stage).dot" />
              <div class="min-w-0 flex-1">
                <div class="flex flex-wrap items-center gap-2">
                  <span class="text-sm font-medium text-surface-900 dark:text-surface-100">{{ stage.name }}</span>
                  <span
                    class="inline-flex items-center rounded-md px-1.5 py-0.5 text-3xs font-medium ring-1 ring-inset"
                    :class="stageClasses(stage).badge"
                  >
                    {{ applicationCounts[stage.key] ?? 0 }} {{ (applicationCounts[stage.key] ?? 0) === 1 ? 'application' : 'applications' }}
                  </span>
                  <span
                    v-if="stage.isSystem"
                    class="inline-flex items-center gap-1 text-3xs font-medium text-surface-400 dark:text-surface-500"
                    :title="sharedLockTitle(stage)"
                  >
                    <Lock class="size-3" /> {{ isJobScope ? tw('dashboard.pipelineStages.sharedWithEveryJob') : $t('dashboard.pipelineStages.builtIn') }}
                  </span>
                  <span
                    v-if="isInterviewStageKey(stage.key)"
                    class="inline-flex items-center gap-1 text-3xs font-medium text-surface-400 dark:text-surface-500"
                    :title="tw('dashboard.pipelineStages.interviewStageHint')"
                  >
                    <Info class="size-3" /> {{ tw('dashboard.pipelineStages.interviewLandsHere') }}
                  </span>
                </div>
                <p class="text-xs text-surface-400 dark:text-surface-500 font-mono">{{ stage.key }}</p>
              </div>

              <div v-if="canEdit && isOwnStage(stage)" class="flex shrink-0 items-center gap-0.5">
                <button
                  type="button"
                  class="rounded-md p-1.5 text-surface-400 hover:bg-surface-100 hover:text-surface-700 dark:hover:bg-surface-800 dark:hover:text-surface-200 transition-colors disabled:opacity-30 disabled:hover:bg-transparent"
                  :disabled="!neighbour(stage, -1) || isBusy"
                  :title="$t('dashboard.pipelineStages.moveUp')"
                  @click="move(stage, -1)"
                >
                  <ChevronUp class="size-4" />
                </button>
                <button
                  type="button"
                  class="rounded-md p-1.5 text-surface-400 hover:bg-surface-100 hover:text-surface-700 dark:hover:bg-surface-800 dark:hover:text-surface-200 transition-colors disabled:opacity-30 disabled:hover:bg-transparent"
                  :disabled="!neighbour(stage, 1) || isBusy"
                  :title="$t('dashboard.pipelineStages.moveDown')"
                  @click="move(stage, 1)"
                >
                  <ChevronDown class="size-4" />
                </button>
                <button
                  type="button"
                  class="rounded-md p-1.5 text-surface-400 hover:bg-surface-100 hover:text-surface-700 dark:hover:bg-surface-800 dark:hover:text-surface-200 transition-colors"
                  :title="$t('dashboard.pipelineStages.edit')"
                  @click="startEdit(stage)"
                >
                  <Pencil class="size-4" />
                </button>
                <button
                  v-if="!stage.isSystem"
                  type="button"
                  class="rounded-md p-1.5 text-surface-400 hover:bg-danger-50 hover:text-danger-600 dark:hover:bg-danger-950/40 dark:hover:text-danger-400 transition-colors"
                  :title="$t('dashboard.pipelineStages.delete')"
                  @click="startDelete(stage)"
                >
                  <Trash2 class="size-4" />
                </button>
              </div>
            </div>
          </li>
        </ul>
      </section>

      <p class="flex items-start gap-2 text-xs text-surface-400 dark:text-surface-500">
        <Columns3 class="mt-0.5 size-3.5 shrink-0" />
        <span>
          {{ tw('dashboard.pipelineStages.moveHint') }}
        </span>
      </p>
    </div>

    <!-- Confirm: add a stage to the shared pipeline -->
    <Teleport to="body">
      <div
        v-if="showAddConfirm"
        class="fixed inset-0 z-50 flex items-center justify-center bg-surface-900/50 p-4"
        @click.self="showAddConfirm = false"
      >
        <div :class="modalCardClass">
          <h2 class="text-base font-semibold text-surface-900 dark:text-surface-50">
            {{ tw('dashboard.pipelineStages.addConfirmTitle', { name: newName.trim() }) }}
          </h2>
          <p class="mt-2 text-sm text-surface-600 dark:text-surface-300">
            {{ $t('dashboard.pipelineStages.sharedPipelineNote') }}
            <template v-if="sharedJobCount > 0">
              {{ tw('dashboard.pipelineStages.newStageOnJobs', sharedJobCount) }}
            </template>
            <template v-else>
              {{ tw('dashboard.pipelineStages.newStageEverywhere') }}
            </template>
            {{ tw('dashboard.pipelineStages.ownPipelineUnaffected') }}
          </p>
          <p class="mt-2 text-xs text-surface-500 dark:text-surface-400">
            {{ tw('dashboard.pipelineStages.singleJobHint') }}
          </p>
          <div class="mt-5 flex items-center justify-end gap-2">
            <button type="button" :class="secondaryButtonClass" @click="showAddConfirm = false">
              {{ $t('dashboard.pipelineStages.cancel') }}
            </button>
            <button type="button" :class="primaryButtonClass" :disabled="isBusy" @click="submitAdd">
              <Loader2 v-if="isBusy" class="size-4 animate-spin" />
              <Check v-else class="size-4" />
              {{ tw('dashboard.pipelineStages.addToAllJobs') }}
            </button>
          </div>
        </div>
      </div>
    </Teleport>

    <!-- Confirm: give the job its own pipeline -->
    <Teleport to="body">
      <div
        v-if="showCustomizeConfirm"
        class="fixed inset-0 z-50 flex items-center justify-center bg-surface-900/50 p-4"
        @click.self="showCustomizeConfirm = false"
      >
        <div :class="modalCardClass">
          <h2 class="text-base font-semibold text-surface-900 dark:text-surface-50">
            {{ $t('dashboard.pipelineStages.customizeConfirmTitle', { job: jobTitle ? `“${jobTitle}”` : tw('dashboard.pipelineStages.thisJob') }) }}
          </h2>
          <p class="mt-2 text-sm text-surface-600 dark:text-surface-300">
            {{ tw('dashboard.pipelineStages.customizeConfirmBody', { stages: sharedStages.length }) }}
            {{ $t('dashboard.pipelineStages.candidatesStay', jobApplicationCount) }}
          </p>
          <p class="mt-2 text-sm text-surface-600 dark:text-surface-300">
            {{ tw('dashboard.pipelineStages.detachNote') }}
          </p>
          <div class="mt-5 flex items-center justify-end gap-2">
            <button type="button" :class="secondaryButtonClass" @click="showCustomizeConfirm = false">
              {{ $t('dashboard.pipelineStages.cancel') }}
            </button>
            <button type="button" :class="primaryButtonClass" :disabled="isBusy" @click="confirmCustomize">
              <Loader2 v-if="isBusy" class="size-4 animate-spin" />
              <GitBranch v-else class="size-4" />
              {{ $t('dashboard.pipelineStages.createOwnPipeline') }}
            </button>
          </div>
        </div>
      </div>
    </Teleport>

    <!-- Confirm: back to the shared pipeline -->
    <Teleport to="body">
      <div
        v-if="showResetConfirm"
        class="fixed inset-0 z-50 flex items-center justify-center bg-surface-900/50 p-4"
        @click.self="showResetConfirm = false"
      >
        <div :class="modalCardClass">
          <h2 class="text-base font-semibold text-surface-900 dark:text-surface-50">
            {{ $t('dashboard.pipelineStages.resetConfirmTitle', { job: jobTitle ? `“${jobTitle}”` : tw('dashboard.pipelineStages.thisJob') }) }}
          </h2>
          <p class="mt-2 text-sm text-surface-600 dark:text-surface-300">
            {{ tw('dashboard.pipelineStages.resetConfirmBody') }}
          </p>
          <p class="mt-2 text-sm text-surface-600 dark:text-surface-300">
            {{ tw('dashboard.pipelineStages.candidatesInPipeline', jobApplicationCount) }}
          </p>
          <div class="mt-5 flex items-center justify-end gap-2">
            <button type="button" :class="secondaryButtonClass" @click="showResetConfirm = false">
              {{ $t('dashboard.pipelineStages.cancel') }}
            </button>
            <button
              type="button"
              class="inline-flex items-center gap-1.5 rounded-lg bg-danger-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-danger-700 transition-colors disabled:opacity-50"
              :disabled="isBusy"
              @click="confirmReset"
            >
              <Loader2 v-if="isBusy" class="size-4 animate-spin" />
              <Undo2 v-else class="size-4" />
              {{ $t('dashboard.pipelineStages.useShared') }}
            </button>
          </div>
        </div>
      </div>
    </Teleport>

    <!-- Delete confirmation -->
    <Teleport to="body">
      <div
        v-if="deletingStage"
        class="fixed inset-0 z-50 flex items-center justify-center bg-surface-900/50 p-4"
        @click.self="deletingStage = null"
      >
        <div :class="modalCardClass">
          <h2 class="text-base font-semibold text-surface-900 dark:text-surface-50">
            {{ $t('dashboard.pipelineStages.deleteConfirmTitle', { name: deletingStage.name }) }}
          </h2>
          <p class="mt-2 text-sm text-surface-600 dark:text-surface-300">
            <template v-if="deletingCount > 0">
              {{ $t('dashboard.pipelineStages.deleteWithApplications', deletingCount) }}
            </template>
            <template v-else>
              {{ $t('dashboard.pipelineStages.deleteNoApplications') }}
            </template>
          </p>
          <label class="mt-4 block text-xs font-medium text-surface-500 dark:text-surface-400 mb-1">{{ $t('dashboard.pipelineStages.moveApplicationsTo') }}</label>
          <select v-model="deleteTarget" class="w-full" :class="inputClass">
            <option v-for="target in deleteTargets" :key="target.id" :value="target.key">{{ target.name }}</option>
          </select>
          <div class="mt-5 flex items-center justify-end gap-2">
            <button type="button" :class="secondaryButtonClass" @click="deletingStage = null">
              {{ $t('dashboard.pipelineStages.cancel') }}
            </button>
            <button
              type="button"
              class="inline-flex items-center gap-1.5 rounded-lg bg-danger-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-danger-700 transition-colors disabled:opacity-50"
              :disabled="!deleteTarget || isBusy"
              @click="confirmDelete"
            >
              <Loader2 v-if="isBusy" class="size-4 animate-spin" />
              <Trash2 v-else class="size-4" />
              {{ deletingCount > 0 ? $t('dashboard.pipelineStages.deleteAndMoveCount', { count: deletingCount }) : $t('dashboard.pipelineStages.deleteAndMove') }}
            </button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>
