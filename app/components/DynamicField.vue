<script setup lang="ts">
import { Upload, X } from 'lucide-vue-next'
import { answerMaxLength, isFreeTextAnswer } from '~~/shared/question-answers'
import { acceptAttribute, extensionList, type ApplicantFileKind } from '~~/shared/applicant-file-kinds'

/**
 * Renders a custom question as the appropriate form field based on its type.
 * Used on the public application form to display recruiter-configured questions.
 *
 * For `file_upload` type questions, emits `file-selected` with the File object.
 * The model value will be set to `"pending:<filename>"` to track selection state.
 */
const props = defineProps<{
  question: {
    id: string
    type: string
    label: string
    description?: string | null
    required: boolean
    options?: string[] | null
    /** File-upload questions: the kinds of file allowed (null = PDF and Word). */
    fileKinds?: ApplicantFileKind[] | null
  }
  error?: string
  /** 0..1 while the chosen file is uploading; null when idle. */
  uploadProgress?: number | null
  /** A file already kept with the applicant's saved draft, shown until replaced. */
  savedFileName?: string | null
  /** The org's applicant file-size cap in MB, for the hint. */
  maxUploadMb?: number
}>()

const emit = defineEmits<{
  (e: 'file-selected', questionId: string, file: File | null): void
}>()

const model = defineModel<string | string[] | number | boolean | undefined>()

const { t } = useI18n()

// String-coerced model for text inputs (avoids TS error with boolean in v-model on <input>)
const stringModel = computed({
  get: () => (model.value as string) ?? '',
  set: (v: string) => { model.value = v },
})

const numberModel = computed({
  get: () => (model.value as number) ?? undefined,
  set: (v: number) => { model.value = v },
})

const booleanModel = computed({
  get: () => (model.value as boolean) ?? false,
  set: (v: boolean) => { model.value = v },
})

/**
 * How long an answer to this question may be, and the counter that says so.
 *
 * `maxlength` alone is a silent wall — on a long answer the candidate keeps
 * typing and the characters simply stop appearing. The counter turns up once
 * they are close enough for it to matter, so the limit is visible before it
 * bites rather than after. The endpoint enforces the same number; this is the
 * courtesy copy of it.
 */
const maxLength = computed(() => answerMaxLength(props.question.type))
const remaining = computed(() => maxLength.value - stringModel.value.length)
const showCounter = computed(() =>
  isFreeTextAnswer(props.question.type) && remaining.value <= Math.min(200, maxLength.value / 4))

// For multi_select, ensure model value is always an array
if (props.question.type === 'multi_select' && !Array.isArray(model.value)) {
  model.value = []
}

// For checkbox, ensure model value is always a boolean
if (props.question.type === 'checkbox' && typeof model.value !== 'boolean') {
  model.value = false
}

function toggleMultiOption(option: string) {
  const current = Array.isArray(model.value) ? [...model.value] : []
  const idx = current.indexOf(option)
  if (idx >= 0) {
    current.splice(idx, 1)
  } else {
    current.push(option)
  }
  model.value = current
}

function isOptionSelected(option: string): boolean {
  return Array.isArray(model.value) && model.value.includes(option)
}

// ─────────────────────────────────────────────
// File upload handling
// ─────────────────────────────────────────────

const fileInputRef = ref<HTMLInputElement | null>(null)
const localFileName = ref<string | null>(null)
/** Removing a kept draft file hides it at once, before the server confirms. */
const savedFileCleared = ref(false)
const selectedFileName = computed(() =>
  localFileName.value ?? (savedFileCleared.value ? null : props.savedFileName ?? null))
watch(() => props.savedFileName, () => { savedFileCleared.value = false })

/** Accepted file types for file_upload questions: PDF and Word unless the question says otherwise. */
const acceptedFileTypes = computed(() => acceptAttribute(props.question.fileKinds))
const hasCustomKinds = computed(() => !!props.question.fileKinds?.length)

function handleFileChange(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0] ?? null

  if (file) {
    localFileName.value = file.name
    // Store a marker in the model so required-field validation knows a file is selected
    model.value = `pending:${file.name}`
    emit('file-selected', props.question.id, file)
  } else {
    clearFile()
  }
}

function clearFile() {
  localFileName.value = null
  savedFileCleared.value = true
  model.value = undefined
  emit('file-selected', props.question.id, null)
  if (fileInputRef.value) {
    fileInputRef.value.value = ''
  }
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/**
 * What a screen reader reads with the field: its help text and, when the form
 * comes back invalid, the error. Without this the error is a paragraph next to
 * the input that only a sighted user connects to it, and `aria-invalid` below
 * is what announces that something is wrong at all.
 */
const describedBy = computed(() => [
  props.question.description ? `q-${props.question.id}-help` : null,
  props.error ? `q-${props.question.id}-error` : null,
].filter(Boolean).join(' ') || undefined)

const inputClasses = 'w-full rounded-lg border px-3 py-2 text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-900 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-brand-500 transition-colors'
const errorBorderClass = 'border-danger-300 dark:border-danger-700'
const normalBorderClass = 'border-surface-300 dark:border-surface-700'
</script>

<template>
  <div>
    <label :id="`q-${question.id}-label`" :for="`q-${question.id}`" class="field-label">
      {{ question.label }}
      <span v-if="question.required" class="text-danger-500">*</span>
    </label>

    <!-- Short Text -->
    <input
      v-if="question.type === 'short_text'"
      :id="`q-${question.id}`"
      v-model="stringModel"
      type="text"
      :maxlength="maxLength"
      :required="question.required"
      :aria-invalid="error ? 'true' : undefined"
      :aria-describedby="describedBy"
      :class="[inputClasses, error ? errorBorderClass : normalBorderClass]"
    />

    <!-- Long Text -->
    <textarea
      v-else-if="question.type === 'long_text'"
      :id="`q-${question.id}`"
      v-model="stringModel"
      rows="4"
      :maxlength="maxLength"
      :required="question.required"
      :aria-invalid="error ? 'true' : undefined"
      :aria-describedby="describedBy"
      :class="[inputClasses, error ? errorBorderClass : normalBorderClass]"
    />

    <!-- Single Select -->
    <select
      v-else-if="question.type === 'single_select'"
      :id="`q-${question.id}`"
      v-model="stringModel"
      :required="question.required"
      :aria-invalid="error ? 'true' : undefined"
      :aria-describedby="describedBy"
      :class="[inputClasses, 'bg-white dark:bg-surface-900', error ? errorBorderClass : normalBorderClass]"
    >
      <option value="" disabled>{{ t('jobs.question.selectOption') }}</option>
      <option v-for="opt in question.options" :key="opt" :value="opt">
        {{ opt }}
      </option>
    </select>

    <!-- Multi Select (checkboxes). No single control to hang the label or the
         error on, so the group carries both. -->
    <div
      v-else-if="question.type === 'multi_select'"
      role="group"
      :aria-labelledby="`q-${question.id}-label`"
      :aria-describedby="describedBy"
      class="space-y-2 mt-1"
    >
      <label
        v-for="opt in question.options"
        :key="opt"
        class="flex items-center gap-2 cursor-pointer"
      >
        <input
          type="checkbox"
          :checked="isOptionSelected(opt)"
          class="size-4 rounded border-surface-300 dark:border-surface-700 text-brand-600 focus:ring-brand-500"
          @change="toggleMultiOption(opt)"
        />
        <span class="text-sm text-surface-700 dark:text-surface-300">{{ opt }}</span>
      </label>
    </div>

    <!-- Priority ranking: every item in order, most important first -->
    <RankingField
      v-else-if="question.type === 'ranking'"
      v-model="model"
      :question-id="question.id"
      :items="question.options ?? []"
      :required="question.required"
      :error="error"
      :described-by="describedBy ?? undefined"
    />

    <!-- Number -->
    <input
      v-else-if="question.type === 'number'"
      :id="`q-${question.id}`"
      v-model="numberModel"
      type="number"
      :required="question.required"
      :aria-invalid="error ? 'true' : undefined"
      :aria-describedby="describedBy"
      :class="[inputClasses, error ? errorBorderClass : normalBorderClass]"
    />

    <!-- Date -->
    <input
      v-else-if="question.type === 'date'"
      :id="`q-${question.id}`"
      v-model="stringModel"
      type="date"
      :required="question.required"
      :aria-invalid="error ? 'true' : undefined"
      :aria-describedby="describedBy"
      :class="[inputClasses, error ? errorBorderClass : normalBorderClass]"
    />

    <!-- URL -->
    <input
      v-else-if="question.type === 'url'"
      :id="`q-${question.id}`"
      v-model="stringModel"
      type="url"
      :maxlength="maxLength"
      :placeholder="t('jobs.question.urlPlaceholder')"
      :required="question.required"
      :aria-invalid="error ? 'true' : undefined"
      :aria-describedby="describedBy"
      :class="[inputClasses, error ? errorBorderClass : normalBorderClass]"
    />

    <!-- Checkbox (boolean) -->
    <label v-else-if="question.type === 'checkbox'" class="flex items-center gap-2 mt-1 cursor-pointer">
      <input
        :id="`q-${question.id}`"
        v-model="booleanModel"
        type="checkbox"
        :aria-invalid="error ? 'true' : undefined"
        :aria-describedby="describedBy"
        class="size-4 rounded border-surface-300 dark:border-surface-700 text-brand-600 focus:ring-brand-500"
      />
      <span class="text-sm text-surface-700 dark:text-surface-300">{{ t('jobs.question.yes') }}</span>
    </label>

    <!-- File Upload -->
    <div v-else-if="question.type === 'file_upload'" class="mt-1">
      <input
        ref="fileInputRef"
        type="file"
        :accept="acceptedFileTypes"
        class="hidden"
        @change="handleFileChange"
      />

      <!-- No file selected -->
      <button
        v-if="!selectedFileName"
        type="button"
        :aria-describedby="describedBy"
        class="flex items-center gap-2 rounded-lg border border-dashed px-4 py-3 text-sm transition-colors w-full justify-center"
        :class="error ? 'border-danger-300 dark:border-danger-700 text-danger-600 dark:text-danger-400' : 'border-surface-300 dark:border-surface-700 text-surface-500 dark:text-surface-400 hover:border-brand-400 dark:hover:border-brand-600 hover:text-brand-600 dark:hover:text-brand-400'"
        @click="fileInputRef?.click()"
      >
        <Upload class="size-4" />
        <template v-if="hasCustomKinds">{{ t('jobs.question.chooseFileHintTypes', { types: extensionList(question.fileKinds), max: maxUploadMb ?? 10 }) }}</template>
        <template v-else>{{ t('jobs.question.chooseFileHint', { max: maxUploadMb ?? 10 }) }}</template>
      </button>

      <!-- File selected -->
      <div
        v-else
        class="flex items-center justify-between rounded-lg border px-4 py-2.5 text-sm"
        :class="error ? 'border-danger-300 dark:border-danger-700' : 'border-surface-300 dark:border-surface-700'"
      >
        <span class="text-surface-700 dark:text-surface-300 truncate mr-2">{{ selectedFileName }}</span>
        <button
          type="button"
          class="shrink-0 rounded p-0.5 text-surface-400 hover:text-danger-600 transition-colors"
          :aria-label="t('jobs.question.removeFile')"
          :title="t('jobs.question.removeFile')"
          @click="clearFile"
        >
          <X class="size-4" />
        </button>
      </div>
      <!-- Upload progress: big files go up in pieces while the rest of the form is filled in. -->
      <div v-if="uploadProgress != null" class="mt-1.5" aria-live="polite">
        <div
          class="h-1.5 w-full overflow-hidden rounded-full bg-surface-100 dark:bg-surface-800"
          role="progressbar"
          :aria-valuenow="Math.round(uploadProgress * 100)"
          aria-valuemin="0"
          aria-valuemax="100"
          :aria-label="t('jobs.question.uploading', { percent: Math.round(uploadProgress * 100) })"
        >
          <div class="h-full rounded-full bg-brand-500 transition-[width]" :style="{ width: `${Math.round(uploadProgress * 100)}%` }" />
        </div>
        <p class="mt-1 text-xs text-surface-400">{{ t('jobs.question.uploading', { percent: Math.round(uploadProgress * 100) }) }}</p>
      </div>
    </div>

    <!-- Help text -->
    <p v-if="question.description" :id="`q-${question.id}-help`" class="mt-1 text-xs text-surface-400">
      {{ question.description }}
    </p>

    <!-- Characters left, once the cap is near enough to be worth knowing -->
    <p
      v-if="showCounter"
      class="mt-1 text-xs"
      :class="remaining === 0 ? 'text-danger-600 dark:text-danger-400' : 'text-surface-400'"
      aria-live="polite"
    >
      {{ t('jobs.question.charactersLeft', { count: remaining }) }}
    </p>

    <!-- Error message -->
    <p v-if="error" :id="`q-${question.id}-error`" class="mt-1 text-xs text-danger-600 dark:text-danger-400">{{ error }}</p>
  </div>
</template>
