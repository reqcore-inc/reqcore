<script setup lang="ts">
/**
 * The rubric library: the questions this organization interviews against.
 *
 * The editor pushes hard on the per-criterion description, because that field
 * is what makes two interviewers' 3s mean the same thing. A rubric of five bare
 * nouns produces numbers that look comparable and are not.
 */
import {
  ClipboardCheck, Plus, Pencil, Trash2, Loader2, Lock, GripVertical, X, Check,
  ChevronUp, ChevronDown, Archive, Sparkles,
} from 'lucide-vue-next'
import {
  SCORECARD_DEFAULT_SCALE_LABELS,
  SCORECARD_DEFAULT_SCALE_MAX,
  SCORECARD_MAX_CRITERIA,
  SCORECARD_MAX_SCALE_MAX,
  SCORECARD_MIN_SCALE_MAX,
  SCORECARD_PRESETS,
  GRANT_REVIEW_PRESETS,
} from '~~/shared/scorecards'
import type { ScorecardTemplate } from '~/composables/useScorecards'

const props = defineProps<{
  /** Scope the library to one job. Omitted = the org-wide settings view. */
  jobId?: string
}>()

const { t } = useI18n()
const toast = useToast()

const { templates, status, createTemplate, updateTemplate, deleteTemplate } = useScorecardTemplates({
  jobId: () => props.jobId,
  includeArchived: true,
})

const { allowed: canManage } = usePermission({ scorecard: ['update'] })

const active = computed(() => templates.value.filter(tpl => !tpl.archivedAt))
const archived = computed(() => templates.value.filter(tpl => tpl.archivedAt))

// ─── Form ──────────────────────────────────────────────────────────

interface CriterionDraft {
  key?: string
  title: string
  description: string
}

const editing = ref<ScorecardTemplate | null>(null)
const showForm = ref(false)
const isSaving = ref(false)
const formError = ref<string | null>(null)

const form = reactive<{
  name: string
  description: string
  jobId: string | null
  scaleMax: number
  scaleLabels: string[]
  isDefault: boolean
  criteria: CriterionDraft[]
}>({
  name: '',
  description: '',
  jobId: null,
  scaleMax: SCORECARD_DEFAULT_SCALE_MAX,
  scaleLabels: [...SCORECARD_DEFAULT_SCALE_LABELS],
  isDefault: false,
  criteria: [],
})

function resetForm() {
  form.name = ''
  form.description = ''
  form.jobId = props.jobId ?? null
  form.scaleMax = SCORECARD_DEFAULT_SCALE_MAX
  form.scaleLabels = [...SCORECARD_DEFAULT_SCALE_LABELS]
  form.isDefault = false
  form.criteria = []
  formError.value = null
}

/** A grants workspace starts from the grant review rubric; recruiting keeps its own list unchanged. */
const { mode: workspaceMode, tw } = useAwardTerms()
const presets = computed(() => workspaceMode.value === 'grants'
  ? [...GRANT_REVIEW_PRESETS, ...SCORECARD_PRESETS]
  : SCORECARD_PRESETS)

function openCreate() {
  editing.value = null
  resetForm()
  applyPreset(presets.value[0]!.id)
  showForm.value = true
}

function openEdit(tpl: ScorecardTemplate) {
  editing.value = tpl
  form.name = tpl.name
  form.description = tpl.description ?? ''
  form.jobId = tpl.jobId
  form.scaleMax = tpl.scaleMax
  form.scaleLabels = tpl.scaleLabels?.length
    ? [...tpl.scaleLabels]
    : Array.from({ length: tpl.scaleMax }, (_, i) => SCORECARD_DEFAULT_SCALE_LABELS[i] ?? '')
  form.isDefault = tpl.isDefault
  form.criteria = tpl.criteria.map(c => ({ key: c.key, title: c.title, description: c.description ?? '' }))
  formError.value = null
  showForm.value = true
}

function closeForm() {
  showForm.value = false
  editing.value = null
}

function applyPreset(presetId: string) {
  const preset = presets.value.find(p => p.id === presetId)
  if (!preset) return
  if (preset.scaleMax && preset.scaleMax !== form.scaleMax) {
    form.scaleMax = preset.scaleMax
    // A numbered scale: the labels are the numbers themselves.
    form.scaleLabels = Array.from({ length: preset.scaleMax }, () => '')
  }
  if (!form.name) form.name = preset.name
  if (!form.description) form.description = preset.description
  // Presets replace the criteria wholesale — a half-merged rubric is worse than
  // either the preset or what the user wrote.
  form.criteria = preset.criteria.map(c => ({ title: c.title, description: c.description }))
}

function addCriterion() {
  if (form.criteria.length >= SCORECARD_MAX_CRITERIA) return
  form.criteria.push({ title: '', description: '' })
}

function removeCriterion(index: number) {
  form.criteria.splice(index, 1)
}

function move(index: number, delta: number) {
  const target = index + delta
  if (target < 0 || target >= form.criteria.length) return
  const [item] = form.criteria.splice(index, 1)
  if (item) form.criteria.splice(target, 0, item)
}

// Growing or shrinking the scale keeps the labels the user already wrote.
watch(() => form.scaleMax, (max) => {
  if (form.scaleLabels.length > max) form.scaleLabels = form.scaleLabels.slice(0, max)
  while (form.scaleLabels.length < max) form.scaleLabels.push('')
})

const labelsPartlyFilled = computed(() => {
  const filled = form.scaleLabels.filter(l => l.trim().length > 0).length
  return filled > 0 && filled < form.scaleMax
})

async function handleSave() {
  formError.value = null
  const criteria = form.criteria
    .map(c => ({ key: c.key, title: c.title.trim(), description: c.description.trim() || null }))
    .filter(c => c.title)

  if (!form.name.trim()) {
    formError.value = tw('dashboard.scorecards.editor.errName')
    return
  }
  if (!criteria.length) {
    formError.value = t('dashboard.scorecards.editor.errCriteria')
    return
  }
  if (labelsPartlyFilled.value) {
    formError.value = t('dashboard.scorecards.editor.errLabels')
    return
  }

  const labels = form.scaleLabels.map(l => l.trim()).filter(Boolean)
  const payload = {
    name: form.name.trim(),
    description: form.description.trim() || null,
    jobId: form.jobId,
    scaleMax: form.scaleMax,
    scaleLabels: labels.length ? labels : null,
    isDefault: form.isDefault,
    criteria,
  }

  isSaving.value = true
  try {
    if (editing.value) await updateTemplate(editing.value.id, payload)
    else await createTemplate(payload)
    toast.success(editing.value ? tw('dashboard.scorecards.editor.saved') : tw('dashboard.scorecards.editor.created'))
    closeForm()
  }
  catch (err: any) {
    formError.value = err?.data?.statusMessage ?? err?.message ?? tw('dashboard.scorecards.editor.errSave')
  }
  finally {
    isSaving.value = false
  }
}

const pendingDelete = ref<ScorecardTemplate | null>(null)

async function handleDelete() {
  const target = pendingDelete.value
  if (!target) return
  try {
    const result = await deleteTemplate(target.id)
    pendingDelete.value = null
    toast.success(result.archived
      ? tw('dashboard.scorecards.editor.archived')
      : tw('dashboard.scorecards.editor.deleted'))
  }
  catch (err: any) {
    toast.error(tw('dashboard.scorecards.editor.errSave'), { message: err?.data?.statusMessage ?? err?.message })
  }
}

async function restore(tpl: ScorecardTemplate) {
  try {
    await updateTemplate(tpl.id, {
      name: tpl.name,
      description: tpl.description,
      jobId: tpl.jobId,
      scaleMax: tpl.scaleMax,
      scaleLabels: tpl.scaleLabels,
      isDefault: false,
      criteria: tpl.criteria.map(c => ({ key: c.key, title: c.title, description: c.description })),
      archived: false,
    })
    toast.success(tw('dashboard.scorecards.editor.restored'))
  }
  catch (err: any) {
    toast.error(tw('dashboard.scorecards.editor.errSave'), { message: err?.data?.statusMessage ?? err?.message })
  }
}

const inputClass = 'w-full rounded-lg border border-surface-300 bg-white px-3 py-2 text-sm text-surface-800 placeholder:text-surface-400 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500 dark:border-surface-700 dark:bg-surface-900 dark:text-surface-100'
const primaryButtonClass = 'inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3.5 py-2 text-sm font-medium text-white shadow-sm shadow-brand-900/20 transition-colors hover:bg-brand-700 disabled:opacity-50'
const secondaryButtonClass = 'inline-flex items-center gap-1.5 rounded-lg border border-surface-300 px-3.5 py-2 text-sm font-medium text-surface-600 transition-colors hover:bg-surface-50 dark:border-surface-700 dark:text-surface-300 dark:hover:bg-surface-800 disabled:opacity-50'
</script>

<template>
  <div>
    <div v-if="!canManage" class="mb-5 flex items-start gap-2.5 rounded-lg border border-surface-200 bg-surface-50 px-4 py-3 text-sm text-surface-600 dark:border-surface-800 dark:bg-surface-900 dark:text-surface-300">
      <Lock class="mt-0.5 size-4 shrink-0 text-surface-400" />
      <span>{{ tw('dashboard.scorecards.editor.readOnlyNote') }}</span>
    </div>

    <div v-if="canManage && !showForm" class="mb-5">
      <button type="button" :class="primaryButtonClass" @click="openCreate">
        <Plus class="size-4" />
        {{ tw('dashboard.scorecards.editor.newScorecard') }}
      </button>
    </div>

    <!-- Editor -->
    <div v-if="showForm" class="mb-6 rounded-xl border border-surface-200/80 bg-white shadow-sm shadow-surface-900/[0.03] dark:border-surface-800/60 dark:bg-surface-900 dark:shadow-none">
      <div class="border-b border-surface-100 px-5 py-4 dark:border-surface-800/60">
        <h3 class="text-sm font-semibold text-surface-800 dark:text-surface-100">
          {{ editing ? tw('dashboard.scorecards.editor.editTitle') : tw('dashboard.scorecards.editor.createTitle') }}
        </h3>
      </div>

      <div class="space-y-5 px-5 py-5">
        <div v-if="!editing">
          <span class="mb-1.5 block text-2xs font-medium text-surface-500 dark:text-surface-400">{{ $t('dashboard.scorecards.editor.startFrom') }}</span>
          <div class="flex flex-wrap gap-2">
            <button
              v-for="preset in presets"
              :key="preset.id"
              type="button"
              class="inline-flex items-center gap-1.5 rounded-lg border border-surface-200 px-3 py-1.5 text-xs font-medium text-surface-600 transition-colors hover:border-brand-300 hover:bg-brand-50/50 dark:border-surface-700 dark:text-surface-300 dark:hover:border-brand-800 dark:hover:bg-brand-950/20"
              @click="applyPreset(preset.id)"
            >
              <Sparkles class="size-3" />
              {{ preset.name }}
            </button>
          </div>
        </div>

        <label class="block">
          <span class="mb-1.5 block text-2xs font-medium text-surface-500 dark:text-surface-400">{{ $t('dashboard.scorecards.editor.name') }}</span>
          <input v-model="form.name" type="text" maxlength="120" :class="inputClass" :placeholder="tw('dashboard.scorecards.editor.namePlaceholder')" />
        </label>

        <label class="block">
          <span class="mb-1.5 block text-2xs font-medium text-surface-500 dark:text-surface-400">{{ $t('dashboard.scorecards.editor.description') }}</span>
          <textarea v-model="form.description" rows="2" maxlength="1000" :class="[inputClass, 'resize-y']" />
        </label>

        <!-- Scale -->
        <div>
          <div class="flex flex-wrap items-end gap-3">
            <label class="block">
              <span class="mb-1.5 block text-2xs font-medium text-surface-500 dark:text-surface-400">{{ $t('dashboard.scorecards.editor.scale') }}</span>
              <select v-model.number="form.scaleMax" :class="[inputClass, 'w-32']">
                <option v-for="n in (SCORECARD_MAX_SCALE_MAX - SCORECARD_MIN_SCALE_MAX + 1)" :key="n" :value="n + SCORECARD_MIN_SCALE_MAX - 1">
                  1–{{ n + SCORECARD_MIN_SCALE_MAX - 1 }}
                </option>
              </select>
            </label>
            <p class="pb-2 text-2xs leading-relaxed text-surface-400 dark:text-surface-500">
              {{ tw('dashboard.scorecards.editor.scaleHint') }}
            </p>
          </div>

          <div class="mt-3 grid gap-2 sm:grid-cols-2">
            <label v-for="(_, index) in form.scaleLabels" :key="index" class="flex items-center gap-2">
              <span class="w-5 shrink-0 text-right text-2xs font-medium tabular-nums text-surface-400">{{ index + 1 }}</span>
              <input v-model="form.scaleLabels[index]" type="text" maxlength="60" :class="[inputClass, 'text-xs']" :placeholder="$t('dashboard.scorecards.editor.labelPlaceholder')" />
            </label>
          </div>
          <p v-if="labelsPartlyFilled" class="mt-1.5 text-2xs text-warning-600 dark:text-warning-400">
            {{ $t('dashboard.scorecards.editor.errLabels') }}
          </p>
        </div>

        <!-- Criteria -->
        <div>
          <div class="mb-2 flex items-center justify-between">
            <span class="text-2xs font-medium text-surface-500 dark:text-surface-400">{{ $t('dashboard.scorecards.editor.criteria') }}</span>
            <button
              type="button"
              class="inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:text-brand-700 disabled:opacity-40 dark:text-brand-400"
              :disabled="form.criteria.length >= SCORECARD_MAX_CRITERIA"
              @click="addCriterion"
            >
              <Plus class="size-3" />
              {{ $t('dashboard.scorecards.editor.addCriterion') }}
            </button>
          </div>

          <div class="space-y-2">
            <div
              v-for="(criterion, index) in form.criteria"
              :key="index"
              class="rounded-lg border border-surface-200 px-3 py-3 dark:border-surface-800"
            >
              <div class="flex items-start gap-2">
                <GripVertical class="mt-2 size-4 shrink-0 text-surface-300 dark:text-surface-600" />
                <div class="min-w-0 flex-1 space-y-2">
                  <input v-model="criterion.title" type="text" maxlength="120" :class="inputClass" :placeholder="$t('dashboard.scorecards.editor.criterionTitlePlaceholder')" />
                  <textarea
                    v-model="criterion.description"
                    rows="2"
                    maxlength="1000"
                    :class="[inputClass, 'resize-y text-xs']"
                    :placeholder="tw('dashboard.scorecards.editor.criterionDescriptionPlaceholder')"
                  />
                </div>
                <div class="flex shrink-0 flex-col gap-0.5">
                  <button type="button" class="grid size-7 place-items-center rounded text-surface-400 hover:bg-surface-100 disabled:opacity-30 dark:hover:bg-surface-800" :disabled="index === 0" @click="move(index, -1)">
                    <ChevronUp class="size-3.5" />
                  </button>
                  <button type="button" class="grid size-7 place-items-center rounded text-surface-400 hover:bg-surface-100 disabled:opacity-30 dark:hover:bg-surface-800" :disabled="index === form.criteria.length - 1" @click="move(index, 1)">
                    <ChevronDown class="size-3.5" />
                  </button>
                  <button type="button" class="grid size-7 place-items-center rounded text-surface-400 hover:bg-danger-50 hover:text-danger-600 dark:hover:bg-danger-950/30" @click="removeCriterion(index)">
                    <Trash2 class="size-3.5" />
                  </button>
                </div>
              </div>
            </div>
          </div>
          <p v-if="!form.criteria.length" class="rounded-lg border border-dashed border-surface-300 px-4 py-3 text-xs text-surface-400 dark:border-surface-700 dark:text-surface-500">
            {{ $t('dashboard.scorecards.editor.noCriteria') }}
          </p>
        </div>

        <label v-if="!form.jobId" class="flex items-start gap-2.5">
          <input v-model="form.isDefault" type="checkbox" class="mt-0.5 size-4 rounded border-surface-300 text-brand-600 focus:ring-brand-500 dark:border-surface-600 dark:bg-surface-800" />
          <span class="text-xs leading-relaxed text-surface-600 dark:text-surface-300">
            {{ tw('dashboard.scorecards.editor.makeDefault') }}
          </span>
        </label>

        <p v-if="formError" class="rounded-lg border border-danger-200 bg-danger-50 px-3.5 py-2.5 text-xs text-danger-700 dark:border-danger-900 dark:bg-danger-950/40 dark:text-danger-300">
          {{ formError }}
        </p>
      </div>

      <div class="flex justify-end gap-2 border-t border-surface-100 px-5 py-3.5 dark:border-surface-800/60">
        <button type="button" :class="secondaryButtonClass" @click="closeForm">
          <X class="size-4" />
          {{ $t('dashboard.actions.cancel') }}
        </button>
        <button type="button" :class="primaryButtonClass" :disabled="isSaving" @click="handleSave">
          <Loader2 v-if="isSaving" class="size-4 animate-spin" />
          <Check v-else class="size-4" />
          {{ $t('dashboard.actions.save') }}
        </button>
      </div>
    </div>

    <!-- Library -->
    <div v-if="status === 'pending'" class="flex items-center gap-2 text-sm text-surface-400">
      <Loader2 class="size-4 animate-spin" />
      {{ $t('dashboard.actions.loading') }}
    </div>

    <div v-else-if="!active.length && !showForm" class="rounded-xl border border-surface-200/80 bg-white px-6 py-9 text-center shadow-sm shadow-surface-900/[0.03] dark:border-surface-800/60 dark:bg-surface-900 dark:shadow-none">
      <div class="mx-auto mb-3 flex size-11 items-center justify-center rounded-xl bg-surface-100 dark:bg-surface-800/60">
        <ClipboardCheck class="size-5 text-surface-400 dark:text-surface-500" />
      </div>
      <p class="text-sm font-medium text-surface-600 dark:text-surface-300">{{ tw('dashboard.scorecards.editor.emptyTitle') }}</p>
      <p class="mx-auto mt-1 max-w-md text-xs leading-relaxed text-surface-400 dark:text-surface-500">{{ tw('dashboard.scorecards.editor.emptyBody') }}</p>
    </div>

    <div v-else class="space-y-3">
      <div
        v-for="tpl in active"
        :key="tpl.id"
        class="rounded-xl border border-surface-200/80 bg-white px-5 py-4 shadow-sm shadow-surface-900/[0.03] dark:border-surface-800/60 dark:bg-surface-900 dark:shadow-none"
      >
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div class="min-w-0">
            <div class="flex flex-wrap items-center gap-2">
              <p class="text-sm font-medium text-surface-800 dark:text-surface-100">{{ tpl.name }}</p>
              <span v-if="tpl.isDefault" class="rounded-full bg-brand-50 px-2 py-0.5 text-3xs font-medium text-brand-700 ring-1 ring-inset ring-brand-200 dark:bg-brand-950/40 dark:text-brand-300 dark:ring-brand-800">
                {{ $t('dashboard.scorecards.editor.defaultBadge') }}
              </span>
              <span v-if="tpl.jobId" class="rounded-full bg-surface-100 px-2 py-0.5 text-3xs font-medium text-surface-500 dark:bg-surface-800 dark:text-surface-400">
                {{ $t('dashboard.scorecards.thisRole') }}
              </span>
            </div>
            <p v-if="tpl.description" class="mt-1 text-xs leading-relaxed text-surface-500 dark:text-surface-400">{{ tpl.description }}</p>
            <p class="mt-2 text-2xs text-surface-400 dark:text-surface-500">
              {{ $t('dashboard.scorecards.editor.summary', { criteria: tpl.criteria.length, scale: tpl.scaleMax }) }}
            </p>
          </div>
          <div v-if="canManage" class="flex shrink-0 items-center gap-1">
            <button type="button" class="grid size-8 place-items-center rounded-lg text-surface-400 hover:bg-surface-100 hover:text-surface-600 dark:hover:bg-surface-800" @click="openEdit(tpl)">
              <Pencil class="size-4" />
            </button>
            <button type="button" class="grid size-8 place-items-center rounded-lg text-surface-400 hover:bg-danger-50 hover:text-danger-600 dark:hover:bg-danger-950/30" @click="pendingDelete = tpl">
              <Trash2 class="size-4" />
            </button>
          </div>
        </div>

        <ul class="mt-3 flex flex-wrap gap-1.5">
          <li
            v-for="criterion in tpl.criteria"
            :key="criterion.id"
            class="rounded-md bg-surface-50 px-2 py-1 text-2xs text-surface-600 dark:bg-surface-800/60 dark:text-surface-300"
            :title="criterion.description ?? undefined"
          >
            {{ criterion.title }}
          </li>
        </ul>
      </div>
    </div>

    <!-- Archived: kept because past interviews reference them -->
    <div v-if="archived.length" class="mt-6">
      <p class="mb-2 flex items-center gap-1.5 text-2xs font-medium uppercase tracking-wide text-surface-400 dark:text-surface-500">
        <Archive class="size-3" />
        {{ $t('dashboard.scorecards.editor.archivedTitle') }}
      </p>
      <div class="space-y-2">
        <div
          v-for="tpl in archived"
          :key="tpl.id"
          class="flex items-center justify-between gap-3 rounded-lg border border-surface-200/70 px-4 py-2.5 dark:border-surface-800/60"
        >
          <div class="min-w-0">
            <p class="truncate text-xs font-medium text-surface-500 dark:text-surface-400">{{ tpl.name }}</p>
            <p class="text-2xs text-surface-400 dark:text-surface-500">{{ tw('dashboard.scorecards.editor.archivedNote') }}</p>
          </div>
          <button v-if="canManage" type="button" class="shrink-0 text-xs font-medium text-brand-600 hover:underline dark:text-brand-400" @click="restore(tpl)">
            {{ $t('dashboard.scorecards.editor.restore') }}
          </button>
        </div>
      </div>
    </div>

    <Teleport to="body">
      <div v-if="pendingDelete" class="fixed inset-0 z-50 flex items-center justify-center bg-surface-950/40 px-4 backdrop-blur-sm">
        <div class="card w-full max-w-md p-6 shadow-xl">
          <h3 class="text-base font-semibold text-surface-900 dark:text-surface-50">
            {{ $t('dashboard.scorecards.editor.confirmDeleteTitle', { name: pendingDelete.name }) }}
          </h3>
          <p class="mt-2 text-sm leading-relaxed text-surface-600 dark:text-surface-300">
            {{ tw('dashboard.scorecards.editor.confirmDeleteBody') }}
          </p>
          <div class="mt-5 flex justify-end gap-2">
            <button type="button" :class="secondaryButtonClass" @click="pendingDelete = null">{{ $t('dashboard.actions.cancel') }}</button>
            <button
              type="button"
              class="inline-flex items-center gap-1.5 rounded-lg bg-danger-600 px-3.5 py-2 text-sm font-medium text-white transition-colors hover:bg-danger-700"
              @click="handleDelete"
            >
              <Trash2 class="size-4" />
              {{ $t('dashboard.actions.delete') }}
            </button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>
