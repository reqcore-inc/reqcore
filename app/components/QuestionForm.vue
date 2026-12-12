<script setup lang="ts">
import { APPLICANT_FILE_KINDS, extensionList, normalizeFileKinds, type ApplicantFileKind } from '~~/shared/applicant-file-kinds'
import { X, Plus, Trash2 } from 'lucide-vue-next'
import { protectedTraitCategoriesIn } from '~~/shared/protected-traits'
import {
  CHECKBOX_CHECKED, conditionValueChoices, type QuestionCondition,
} from '~~/shared/question-conditions'
import { RANKING_MAX_ITEMS, RANKING_MIN_ITEMS, isRankingType } from '~~/shared/ranking'

type ConditionSource = { id: string; label: string; type: string; options?: string[] | null }

const { t } = useI18n()

const props = defineProps<{
  /** If provided, we're editing an existing question */
  question?: {
    id: string
    label: string
    type: string
    description?: string | null
    required: boolean
    options?: string[] | null
    showIf?: QuestionCondition | null
    fileKinds?: ApplicantFileKind[] | null
  }
  /**
   * Choice and checkbox questions this one may depend on. Empty or absent
   * hides the "show only when" section (nothing on the form can drive it).
   */
  conditionSources?: ConditionSource[]
}>()

const emit = defineEmits<{
  (e: 'save', data: {
    label: string
    type: string
    description?: string
    required: boolean
    options?: string[]
    showIf: QuestionCondition | null
    fileKinds?: ApplicantFileKind[] | null
  }): void
  (e: 'cancel'): void
}>()

const questionTypes = [
  { value: 'short_text', label: t('dashboard.questionTypes.short_text') },
  { value: 'long_text', label: t('dashboard.questionTypes.long_text') },
  { value: 'single_select', label: t('dashboard.questionTypes.single_select') },
  { value: 'multi_select', label: t('dashboard.questionTypes.multi_select') },
  { value: 'number', label: 'Number' },
  { value: 'date', label: 'Date' },
  { value: 'url', label: 'URL' },
  { value: 'checkbox', label: t('dashboard.questionForm.typeCheckbox') },
  { value: 'file_upload', label: t('dashboard.questionTypes.file_upload') },
  { value: 'ranking', label: t('dashboard.questionTypes.ranking') },
]

const form = ref({
  label: props.question?.label ?? '',
  type: props.question?.type ?? 'short_text',
  description: props.question?.description ?? '',
  required: props.question?.required ?? false,
  options: props.question?.options ?? [''],
  conditionOn: props.question?.showIf?.questionId ?? '',
  conditionValues: [...(props.question?.showIf?.values ?? [])] as string[],
  /** Empty = the default (PDF and Word only), as on every question made before this existed. */
  fileKinds: [...(props.question?.fileKinds ?? [])] as ApplicantFileKind[],
})

function toggleFileKind(kind: ApplicantFileKind) {
  const list = form.value.fileKinds
  form.value.fileKinds = list.includes(kind) ? list.filter(k => k !== kind) : [...list, kind]
}

const conditionTrigger = computed(() =>
  props.conditionSources?.find(source => source.id === form.value.conditionOn) ?? null)

const conditionChoices = computed(() =>
  conditionTrigger.value
    ? conditionValueChoices(conditionTrigger.value).map(choice => ({
        value: choice.value,
        label: choice.isCheckbox
          ? t(choice.value === CHECKBOX_CHECKED ? 'dashboard.questionForm.conditionTicked' : 'dashboard.questionForm.conditionUnticked')
          : choice.value,
      }))
    : [])

// A different trigger has different answers; keep only those that still fit.
watch(() => form.value.conditionOn, () => {
  const allowed = new Set(conditionChoices.value.map(choice => choice.value))
  form.value.conditionValues = form.value.conditionValues.filter(value => allowed.has(value))
})

function toggleConditionValue(value: string) {
  const values = form.value.conditionValues
  const index = values.indexOf(value)
  if (index === -1) values.push(value)
  else values.splice(index, 1)
}

const errors = ref<Record<string, string>>({})

const isRanking = computed(() => isRankingType(form.value.type))

/** Types that carry a list the recruiter writes: choices, or items to rank. */
const isSelectType = computed(() =>
  form.value.type === 'single_select' || form.value.type === 'multi_select' || isRanking.value,
)
const maxOptions = computed(() => (isRanking.value ? RANKING_MAX_ITEMS : 50))

// A ranking needs at least two items to put in order.
watch(isRanking, (ranking) => {
  if (ranking) while (form.value.options.length < RANKING_MIN_ITEMS) form.value.options.push('')
})

/**
 * Live rather than on submit: the point is to catch the question while the
 * recruiter is still deciding what to ask, not to reject it once they think
 * they are done. Checks label plus help text — the same text the server checks,
 * and the same the AI question generator is already filtered against.
 */
const protectedTraitCategories = computed(() =>
  protectedTraitCategoriesIn(`${form.value.label}\n${form.value.description}`),
)

function addOption() {
  if (form.value.options.length >= maxOptions.value) return
  form.value.options.push('')
}

function removeOption(index: number) {
  if (form.value.options.length > (isRanking.value ? RANKING_MIN_ITEMS : 1)) {
    form.value.options.splice(index, 1)
  }
}

function validate(): boolean {
  errors.value = {}

  if (!form.value.label.trim()) {
    errors.value.label = t('dashboard.questionForm.errLabelRequired')
  } else if (form.value.label.trim().length > 500) {
    errors.value.label = t('dashboard.questionForm.errLabelTooLong')
  }

  if (form.value.description.trim().length > 1000) {
    errors.value.description = t('dashboard.questionForm.errHelpTooLong')
  }

  if (isSelectType.value) {
    const nonEmpty = form.value.options.map(o => o.trim()).filter(Boolean)
    if (nonEmpty.length === 0) {
      errors.value.options = t('dashboard.questionForm.errOptionRequired')
    } else if (isRanking.value && nonEmpty.length < RANKING_MIN_ITEMS) {
      errors.value.options = t('dashboard.questionForm.errRankingMin', { min: RANKING_MIN_ITEMS })
    } else if (isRanking.value && nonEmpty.length > RANKING_MAX_ITEMS) {
      errors.value.options = t('dashboard.questionForm.errRankingMax', { max: RANKING_MAX_ITEMS })
    } else if (nonEmpty.some(option => option.length > 200)) {
      errors.value.options = t('dashboard.questionForm.errOptionTooLong')
    } else if (new Set(nonEmpty.map(option => option.toLocaleLowerCase())).size !== nonEmpty.length) {
      errors.value.options = t('dashboard.questionForm.errOptionUnique')
    }
  }

  if (form.value.conditionOn && form.value.conditionValues.length === 0) {
    errors.value.condition = t('dashboard.questionForm.errConditionValue')
  }

  return Object.keys(errors.value).length === 0
}

function handleSubmit() {
  if (!validate()) return

  const data: {
    label: string
    type: string
    description?: string
    required: boolean
    options?: string[]
    showIf: QuestionCondition | null
    fileKinds?: ApplicantFileKind[] | null
  } = {
    label: form.value.label.trim(),
    type: form.value.type,
    required: form.value.required,
    showIf: conditionTrigger.value && form.value.conditionValues.length
      ? { questionId: conditionTrigger.value.id, values: [...form.value.conditionValues] }
      : null,
  }

  if (form.value.description.trim()) {
    data.description = form.value.description.trim()
  }

  if (form.value.type === 'file_upload') {
    data.fileKinds = normalizeFileKinds(form.value.fileKinds)
  }

  if (isSelectType.value) {
    data.options = form.value.options
      .map((o) => o.trim())
      .filter((o) => o.length > 0)
  }

  emit('save', data)
}

const isEditing = computed(() => !!props.question)
</script>

<template>
  <div class="rounded-lg border border-surface-200 dark:border-surface-800 bg-surface-50 dark:bg-surface-900 p-4">
    <div class="flex items-center justify-between mb-4">
      <h3 class="text-sm font-semibold text-surface-700 dark:text-surface-300">
        {{ isEditing ? $t('dashboard.questionForm.editQuestion') : $t('dashboard.questionForm.addQuestion') }}
      </h3>
      <button
        type="button"
        class="rounded p-1 text-surface-400 hover:text-surface-600 dark:hover:text-surface-200 hover:bg-surface-100 dark:hover:bg-surface-800 transition-colors"
        @click="emit('cancel')"
      >
        <X class="size-4" />
      </button>
    </div>

    <form class="space-y-4" @submit.prevent="handleSubmit">
      <!-- Label -->
      <div>
        <label for="q-label" class="field-label">
          {{ $t('dashboard.questionForm.question') }} <span class="text-danger-500">*</span>
        </label>
        <input
          id="q-label"
          v-model="form.label"
          type="text"
          maxlength="500"
          :placeholder="$t('dashboard.questionForm.phQuestion')"
          class="w-full rounded-lg border px-3 py-2 text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-800 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-brand-500 transition-colors"
          :class="errors.label ? 'border-danger-300' : 'border-surface-300 dark:border-surface-700'"
        />
        <p v-if="errors.label" class="mt-1 text-xs text-danger-600 dark:text-danger-400">{{ errors.label }}</p>
      </div>

      <!-- Type -->
      <div>
        <label for="q-type" class="field-label">
          {{ $t('dashboard.questionForm.fieldType') }}
        </label>
        <select
          id="q-type"
          v-model="form.type"
          class="w-full rounded-lg border border-surface-300 dark:border-surface-700 px-3 py-2 text-sm text-surface-900 dark:text-surface-100 focus:outline-none focus:ring-2 focus:ring-brand-500 transition-colors bg-white dark:bg-surface-800"
        >
          <option v-for="qt in questionTypes" :key="qt.value" :value="qt.value">
            {{ qt.label }}
          </option>
        </select>
      </div>

      <!-- Description / help text -->
      <div>
        <label for="q-desc" class="field-label">
          {{ $t('dashboard.questionForm.helpText') }} <span class="text-surface-400 font-normal">{{ $t('dashboard.questionForm.optional') }}</span>
        </label>
        <input
          id="q-desc"
          v-model="form.description"
          type="text"
          maxlength="1000"
          :placeholder="$t('dashboard.questionForm.phHelpText')"
          class="w-full rounded-lg border border-surface-300 dark:border-surface-700 px-3 py-2 text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-800 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-brand-500 transition-colors"
        />
        <p v-if="errors.description" class="mt-1 text-xs text-danger-600 dark:text-danger-400">{{ errors.description }}</p>
      </div>

      <!-- Options (for select types) -->
      <div v-if="isSelectType">
        <label class="field-label">
          {{ isRanking ? $t('dashboard.questionForm.rankingItems') : $t('dashboard.questionForm.options') }} <span class="text-danger-500">*</span>
        </label>
        <p v-if="isRanking" class="-mt-1 mb-2 text-xs text-surface-500 dark:text-surface-400">
          {{ $t('dashboard.questionForm.rankingItemsHelp') }}
        </p>
        <div class="space-y-2">
          <div v-for="(_, index) in form.options" :key="index" class="flex items-center gap-2">
            <input
              v-model="form.options[index]"
              type="text"
              maxlength="200"
              :placeholder="isRanking ? $t('dashboard.questionForm.phRankingItem', { n: index + 1 }) : `Option ${index + 1}`"
              class="flex-1 rounded-lg border border-surface-300 dark:border-surface-700 px-3 py-1.5 text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-800 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-brand-500 transition-colors"
            />
            <button
              type="button"
              class="rounded p-1 text-surface-400 hover:text-danger-600 transition-colors disabled:opacity-30"
              :disabled="form.options.length <= (isRanking ? RANKING_MIN_ITEMS : 1)"
              :aria-label="$t('dashboard.questionForm.removeOption', { n: index + 1 })"
              @click="removeOption(index)"
            >
              <Trash2 class="size-4" />
            </button>
          </div>
        </div>
        <button
          type="button"
          :disabled="form.options.length >= maxOptions"
          class="mt-2 inline-flex items-center gap-1 text-sm text-brand-600 hover:text-brand-700 transition-colors"
          @click="addOption"
        >
          <Plus class="size-3.5" />
          {{ isRanking ? $t('dashboard.questionForm.addRankingItem') : $t('dashboard.questionForm.addOption') }}
        </button>
        <p v-if="errors.options" class="mt-1 text-xs text-danger-600 dark:text-danger-400">{{ errors.options }}</p>
      </div>

      <!-- File questions: which kinds of file the applicant may attach -->
      <fieldset v-if="form.type === 'file_upload'">
        <legend class="field-label">{{ $t('dashboard.questionForm.fileKinds.label') }}</legend>
        <p class="-mt-1 mb-2 text-xs text-surface-500 dark:text-surface-400">{{ $t('dashboard.questionForm.fileKinds.help') }}</p>
        <div class="flex flex-wrap gap-x-4 gap-y-2">
          <label v-for="kind in APPLICANT_FILE_KINDS" :key="kind" class="inline-flex items-center gap-2 text-sm text-surface-700 dark:text-surface-300">
            <input
              type="checkbox"
              class="size-4 rounded border-surface-300 text-brand-600 focus:ring-brand-500 dark:border-surface-700"
              :checked="form.fileKinds.includes(kind)"
              @change="toggleFileKind(kind)"
            />
            <span>{{ $t(`dashboard.questionForm.fileKinds.kinds.${kind}`) }}</span>
          </label>
        </div>
        <p class="mt-1.5 text-xs text-surface-400">
          {{ $t('dashboard.questionForm.fileKinds.accepted', { types: extensionList(normalizeFileKinds(form.fileKinds)) }) }}
        </p>
      </fieldset>

      <ProtectedTraitWarning
        v-if="protectedTraitCategories.length > 0"
        :categories="protectedTraitCategories"
        context="question"
      />

      <!-- Branching: show only when an earlier answer calls for it -->
      <div v-if="conditionSources && conditionSources.length > 0">
        <label for="q-condition" class="field-label">
          {{ $t('dashboard.questionForm.conditionLabel') }} <span class="text-surface-400 font-normal">{{ $t('dashboard.questionForm.optional') }}</span>
        </label>
        <select id="q-condition" v-model="form.conditionOn" class="input">
          <option value="">{{ $t('dashboard.questionForm.conditionAlways') }}</option>
          <option v-for="source in conditionSources" :key="source.id" :value="source.id">
            {{ $t('dashboard.questionForm.conditionWhen', { question: source.label }) }}
          </option>
        </select>
        <div v-if="conditionTrigger" class="mt-2">
          <p class="text-xs text-surface-500 dark:text-surface-400 mb-1.5">{{ $t('dashboard.questionForm.conditionAnswerIs') }}</p>
          <div class="flex flex-wrap gap-1.5">
            <button
              v-for="choice in conditionChoices"
              :key="choice.value"
              type="button"
              class="btn btn-sm"
              :class="form.conditionValues.includes(choice.value) ? 'btn-primary' : 'btn-secondary'"
              :aria-pressed="form.conditionValues.includes(choice.value)"
              @click="toggleConditionValue(choice.value)"
            >
              {{ choice.label }}
            </button>
          </div>
        </div>
        <p v-if="errors.condition" class="mt-1 text-xs text-danger-600 dark:text-danger-400">{{ errors.condition }}</p>
      </div>

      <!-- Required -->
      <label class="flex items-center gap-2 cursor-pointer">
        <input
          v-model="form.required"
          type="checkbox"
          class="size-4 rounded border-surface-300 dark:border-surface-700 text-brand-600 focus:ring-brand-500"
        />
        <span class="text-sm text-surface-700 dark:text-surface-300">{{ $t('dashboard.questionForm.required') }}</span>
      </label>

      <!-- Actions -->
      <div class="flex items-center gap-2 pt-1">
        <button
          type="submit"
          class="inline-flex items-center rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-700 transition-colors"
        >
          {{ isEditing ? $t('dashboard.actions.update') : $t('dashboard.questionForm.addQuestion') }}
        </button>
        <button
          type="button"
          class="rounded-lg border border-surface-300 dark:border-surface-700 px-3 py-1.5 text-sm font-medium text-surface-700 dark:text-surface-300 hover:bg-surface-100 dark:hover:bg-surface-800 transition-colors"
          @click="emit('cancel')"
        >
          {{ $t('dashboard.questionForm.cancel') }}
        </button>
      </div>
    </form>
  </div>
</template>
