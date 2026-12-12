<script setup lang="ts">
import { ArrowLeft, FileText, Loader2, UploadCloud, X } from 'lucide-vue-next'
import { z } from 'zod'

definePageMeta({
  layout: 'dashboard',
  middleware: ['auth', 'require-org'],
})

const { t } = useI18n()
const { tw } = useAwardTerms()

useSeoMeta({
  title: () => tw('dashboard.candidates.new.title'),
  description: () => tw('dashboard.candidates.new.seoDescription'),
})

const localePath = useLocalePath()
const { createCandidate } = useCandidates()
const { uploadDocument } = useDocuments()
const { track } = useTrack()
const toast = useToast()

// Form state
const form = ref({
  firstName: '',
  lastName: '',
  displayName: '',
  email: '',
  phone: '',
  gender: '' as '' | 'male' | 'female' | 'other' | 'prefer_not_to_say',
  dateOfBirth: '',
})

const isSubmitting = ref(false)
const errors = ref<Record<string, string>>({})
const submitError = ref<string | null>(null)

// ─────────────────────────────────────────────
// Fill from CV
// ─────────────────────────────────────────────
// Drop a CV and the form is filled from it. The file is held client-side and
// attached to the candidate as their résumé once the record exists — so a bad
// extraction leaves nothing behind, and the recruiter always confirms before
// anything is written. Works with LinkedIn's own "Save to PDF" profile export.

const CV_MIME_TYPES = [
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]
const CV_MAX_BYTES = 10 * 1024 * 1024

const cvFile = ref<File | null>(null)
const isExtracting = ref(false)
const cvError = ref<string | null>(null)
const isDraggingCv = ref(false)
const filledFields = ref<string[]>([])

/** `.doc` files report an empty or generic MIME type in some browsers. */
function looksLikeCv(file: File) {
  return CV_MIME_TYPES.includes(file.type) || /\.(pdf|docx?)$/i.test(file.name)
}

const { aiFeature } = useAiFeatures()

async function handleCvFile(file: File | null | undefined) {
  if (!file) return

  cvError.value = null
  filledFields.value = []

  if (!looksLikeCv(file)) {
    cvError.value = t('dashboard.candidates.new.cvUnsupported')
    return
  }
  if (file.size > CV_MAX_BYTES) {
    cvError.value = t('dashboard.candidates.new.cvTooLarge', { size: CV_MAX_BYTES / 1024 / 1024 })
    return
  }

  // AI-Free mode: the CV is attached as-is and nothing is read out of it.
  if (!aiFeature('cvExtraction')) {
    cvFile.value = file
    return
  }

  isExtracting.value = true
  try {
    const formData = new FormData()
    formData.append('file', file)

    const extracted = await $fetch<{
      firstName: string | null
      lastName: string | null
      email: string | null
      phone: string | null
    }>('/api/candidates/extract-cv', { method: 'POST', body: formData })

    // Only overwrite fields the CV actually answered — anything already typed
    // stays put when the document is silent on it.
    const filled: string[] = []
    for (const field of ['firstName', 'lastName', 'email', 'phone'] as const) {
      const value = extracted[field]?.trim()
      if (value) {
        form.value[field] = value
        filled.push(field)
      }
    }

    cvFile.value = file
    filledFields.value = filled
    errors.value = {}
    track('candidate_cv_extracted', { fields_filled: filled.length })

    if (filled.length === 0) {
      cvError.value = tw('dashboard.candidates.new.cvNoContact')
    }
  } catch (err: any) {
    cvError.value = err.data?.statusMessage ?? t('dashboard.candidates.new.cvUnreadable')
  } finally {
    isExtracting.value = false
  }
}

function onCvDrop(event: DragEvent) {
  isDraggingCv.value = false
  handleCvFile(event.dataTransfer?.files?.[0])
}

function onCvSelected(event: Event) {
  const input = event.target as HTMLInputElement
  handleCvFile(input.files?.[0])
  // Reset so re-picking the same file fires `change` again.
  input.value = ''
}

function clearCv() {
  cvFile.value = null
  cvError.value = null
  filledFields.value = []
}

const formSchema = computed(() => z.object({
  firstName: z.string().min(1, t('dashboard.candidates.new.errFirstName')).max(100),
  lastName: z.string().min(1, t('dashboard.candidates.new.errLastName')).max(100),
  displayName: z.string().max(200).optional(),
  email: z.string().min(1, t('dashboard.candidates.new.errEmailRequired')).email(t('dashboard.candidates.new.errEmailInvalid')).max(255),
  phone: z.string().max(50).optional(),
  gender: z.enum(['male', 'female', 'other', 'prefer_not_to_say']).optional(),
  dateOfBirth: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, t('dashboard.candidates.new.errDateFormat'))
    .refine((v) => {
      const d = new Date(v)
      return !isNaN(d.getTime()) && d.getFullYear() >= 1900 && d <= new Date()
    }, t('dashboard.candidates.new.errDatePast'))
    .optional(),
}))

function validate(): boolean {
  const result = formSchema.value.safeParse({
    ...form.value,
    gender: form.value.gender || undefined,
    dateOfBirth: form.value.dateOfBirth || undefined,
    displayName: form.value.displayName || undefined,
  })
  if (!result.success) {
    errors.value = {}
    for (const issue of result.error.issues) {
      const field = issue.path[0]?.toString()
      if (field) errors.value[field] = issue.message
    }
    return false
  }
  errors.value = {}
  return true
}

async function handleSubmit() {
  submitError.value = null
  if (!validate()) return

  isSubmitting.value = true
  try {
    const created = await createCandidate({
      firstName: form.value.firstName,
      lastName: form.value.lastName,
      displayName: form.value.displayName || undefined,
      email: form.value.email,
      phone: form.value.phone || undefined,
      gender: (form.value.gender as 'male' | 'female' | 'other' | 'prefer_not_to_say') || undefined,
      dateOfBirth: form.value.dateOfBirth || undefined,
    })
    track('candidate_added', { from_cv: !!cvFile.value })

    // The candidate exists either way — a failed attachment is worth saying out
    // loud, but it must not look like the candidate wasn't created.
    if (cvFile.value && created?.id) {
      try {
        await uploadDocument(created.id, cvFile.value, 'resume')
      } catch {
        toast.error(tw('dashboard.candidates.new.cvAttachFailed'), {
          message: tw('dashboard.candidates.new.cvAttachFailedHint'),
        })
      }
    }

    await navigateTo(localePath('/dashboard/candidates'))
  } catch (err: any) {
    const message = err.data?.statusMessage ?? t('dashboard.candidates.new.genericError')
    // Show email conflict as a field-level error
    if (err.statusCode === 409 || err.data?.statusCode === 409) {
      errors.value.email = message
    } else {
      submitError.value = message
    }
  } finally {
    isSubmitting.value = false
  }
}
</script>

<template>
  <div class="mx-auto max-w-2xl">
    <!-- Back link -->
    <NuxtLink
      :to="$localePath('/dashboard/candidates')"
      class="inline-flex items-center gap-1 text-sm text-surface-500 dark:text-surface-400 hover:text-surface-700 dark:hover:text-surface-200 mb-6 transition-colors"
    >
      <ArrowLeft class="size-4" />
      {{ tw('dashboard.candidates.new.back') }}
    </NuxtLink>

    <h1 class="text-2xl font-bold text-surface-900 dark:text-surface-100 mb-6">{{ tw('dashboard.candidates.new.title') }}</h1>

    <!-- Server error -->
    <div
      v-if="submitError"
      class="rounded-lg border border-danger-200 dark:border-danger-800 bg-danger-50 dark:bg-danger-950 p-3 text-sm text-danger-700 dark:text-danger-400 mb-4"
    >
      {{ submitError }}
    </div>

    <!-- Fill from CV -->
    <div class="mb-6">
      <div
        class="rounded-xl border border-dashed px-5 py-6 text-center transition-colors"
        :class="isDraggingCv
          ? 'border-brand-400 bg-brand-50/60 dark:border-brand-600 dark:bg-brand-950/30'
          : 'border-surface-300 bg-surface-50/60 dark:border-surface-700 dark:bg-surface-900/40'"
        @dragover.prevent="isDraggingCv = true"
        @dragleave.prevent="isDraggingCv = false"
        @drop.prevent="onCvDrop"
      >
        <!-- Extracting -->
        <div v-if="isExtracting" class="flex items-center justify-center gap-2 text-sm text-surface-600 dark:text-surface-300">
          <Loader2 class="size-4 animate-spin" />
          {{ tw('dashboard.candidates.new.readingCv') }}
        </div>

        <!-- Attached -->
        <div v-else-if="cvFile" class="flex items-center justify-center gap-3">
          <FileText class="size-4 shrink-0 text-brand-600 dark:text-brand-400" />
          <div class="min-w-0 text-left">
            <p class="truncate text-sm font-medium text-surface-800 dark:text-surface-200">{{ cvFile.name }}</p>
            <p class="text-xs text-surface-500 dark:text-surface-400">
              {{ filledFields.length > 0
                ? $t('dashboard.candidates.new.filledFields', filledFields.length)
                : tw('dashboard.candidates.new.attachedAsResume') }}
            </p>
          </div>
          <button
            type="button"
            class="ml-1 grid size-7 shrink-0 place-items-center rounded-lg text-surface-400 hover:bg-surface-100 hover:text-surface-700 dark:hover:bg-surface-800 dark:hover:text-surface-200"
            :aria-label="tw('dashboard.candidates.new.removeCv')"
            @click="clearCv"
          >
            <X class="size-4" />
          </button>
        </div>

        <!-- Empty -->
        <div v-else>
          <UploadCloud class="mx-auto size-5 text-surface-400 dark:text-surface-500" />
          <p class="mt-2 text-sm font-medium text-surface-700 dark:text-surface-300">
            {{ tw('dashboard.candidates.new.dropTitle') }}
          </p>
          <p class="mt-1 text-xs text-surface-500 dark:text-surface-400">
            {{ $t('dashboard.candidates.new.dropBody') }}
          </p>
          <label class="mt-3 inline-flex cursor-pointer items-center rounded-lg border border-surface-300 bg-white px-3 py-1.5 text-xs font-medium text-surface-700 transition-colors hover:bg-surface-50 dark:border-surface-700 dark:bg-surface-900 dark:text-surface-300 dark:hover:bg-surface-800">
            {{ $t('dashboard.candidates.new.chooseFile') }}
            <input type="file" accept=".pdf,.doc,.docx" class="sr-only" @change="onCvSelected" />
          </label>
        </div>
      </div>

      <p v-if="cvError" class="mt-2 text-xs text-warning-700 dark:text-warning-400">{{ cvError }}</p>
    </div>

    <form class="space-y-5" @submit.prevent="handleSubmit">
      <!-- First Name -->
      <div>
        <label for="firstName" class="field-label">
          {{ $t('dashboard.candidates.new.firstName') }} <span class="text-danger-500">*</span>
        </label>
        <input
          id="firstName"
          v-model="form.firstName"
          type="text"
          :placeholder="$t('dashboard.candidates.new.phFirstName')"
          class="w-full rounded-lg border px-3 py-2 text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-900 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
          :class="errors.firstName ? 'border-danger-300' : 'border-surface-300 dark:border-surface-700'"
        />
        <p v-if="errors.firstName" class="mt-1 text-xs text-danger-600 dark:text-danger-400">{{ errors.firstName }}</p>
      </div>

      <!-- Last Name -->
      <div>
        <label for="lastName" class="field-label">
          {{ $t('dashboard.candidates.new.lastName') }} <span class="text-danger-500">*</span>
        </label>
        <input
          id="lastName"
          v-model="form.lastName"
          type="text"
          :placeholder="$t('dashboard.candidates.new.phLastName')"
          class="w-full rounded-lg border px-3 py-2 text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-900 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
          :class="errors.lastName ? 'border-danger-300' : 'border-surface-300 dark:border-surface-700'"
        />
        <p v-if="errors.lastName" class="mt-1 text-xs text-danger-600 dark:text-danger-400">{{ errors.lastName }}</p>
      </div>

      <!-- Display Name (optional) -->
      <div>
        <label for="displayName" class="field-label">
          {{ $t('dashboard.candidates.new.displayName') }}
          <span class="ml-1 text-xs font-normal text-surface-400">{{ $t('dashboard.candidates.new.displayNameHint') }}</span>
        </label>
        <input
          id="displayName"
          v-model="form.displayName"
          type="text"
          :placeholder="$t('dashboard.candidates.new.phDisplayName')"
          class="w-full rounded-lg border border-surface-300 dark:border-surface-700 px-3 py-2 text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-900 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
        />
        <p v-if="errors.displayName" class="mt-1 text-xs text-danger-600 dark:text-danger-400">{{ errors.displayName }}</p>
      </div>

      <!-- Email -->
      <div>
        <label for="email" class="field-label">
          {{ $t('dashboard.candidates.new.email') }} <span class="text-danger-500">*</span>
        </label>
        <input
          id="email"
          v-model="form.email"
          type="email"
          :placeholder="$t('dashboard.candidates.new.phEmail')"
          class="w-full rounded-lg border px-3 py-2 text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-900 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
          :class="errors.email ? 'border-danger-300' : 'border-surface-300 dark:border-surface-700'"
        />
        <p v-if="errors.email" class="mt-1 text-xs text-danger-600 dark:text-danger-400">{{ errors.email }}</p>
      </div>

      <!-- Phone -->
      <div>
        <label for="phone" class="field-label">
          {{ $t('dashboard.candidates.new.phone') }}
        </label>
        <input
          id="phone"
          v-model="form.phone"
          type="tel"
          placeholder="e.g. +1 (555) 123-4567"
          class="w-full rounded-lg border border-surface-300 dark:border-surface-700 px-3 py-2 text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-900 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
        />
      </div>

      <!-- Gender + Date of Birth (side-by-side on wider screens) -->
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-5">
        <!-- Gender -->
        <div>
          <label for="gender" class="field-label">
            {{ $t('dashboard.candidates.new.gender') }}
          </label>
          <select
            id="gender"
            v-model="form.gender"
            class="w-full rounded-lg border border-surface-300 dark:border-surface-700 px-3 py-2 text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-900 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
          >
            <option value="">{{ $t('dashboard.candidates.new.notSpecified') }}</option>
            <option value="male">{{ $t('dashboard.candidates.new.male') }}</option>
            <option value="female">{{ $t('dashboard.candidates.new.female') }}</option>
            <option value="other">{{ $t('dashboard.candidates.new.other') }}</option>
            <option value="prefer_not_to_say">{{ $t('dashboard.candidates.new.preferNotToSay') }}</option>
          </select>
        </div>

        <!-- Date of Birth -->
        <div>
          <label for="dateOfBirth" class="field-label">
            {{ $t('dashboard.candidates.new.dateOfBirth') }}
          </label>
          <input
            id="dateOfBirth"
            v-model="form.dateOfBirth"
            type="date"
            :max="new Date().toISOString().split('T')[0]"
            class="w-full rounded-lg border px-3 py-2 text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-900 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
            :class="errors.dateOfBirth ? 'border-danger-300' : 'border-surface-300 dark:border-surface-700'"
          />
          <p v-if="errors.dateOfBirth" class="mt-1 text-xs text-danger-600 dark:text-danger-400">{{ errors.dateOfBirth }}</p>
        </div>
      </div>

      <!-- Actions -->
      <div class="flex items-center gap-3 pt-2">
        <button
          type="submit"
          :disabled="isSubmitting"
          class="inline-flex items-center rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50 transition-colors"
        >
          {{ isSubmitting ? $t('dashboard.candidates.new.adding') : tw('dashboard.candidates.new.title') }}
        </button>
        <NuxtLink
          :to="$localePath('/dashboard/candidates')"
          class="btn btn-secondary"
        >
          {{ $t('dashboard.candidates.new.cancel') }}
        </NuxtLink>
      </div>
    </form>
  </div>
</template>
