<script setup lang="ts">
import { Check, FileUp, Loader2, Save } from 'lucide-vue-next'
import {
  DEFAULT_UPLOAD_LIMIT_MB,
  MAX_UPLOAD_LIMIT_MB,
  MIN_UPLOAD_LIMIT_MB,
} from '~~/shared/upload-limits'

/** Grant wording in a grants workspace. */
const { tw } = useAwardTerms()

/**
 * Settings → Pipeline: the largest file an applicant may attach to an
 * application (the CV and every file question, drafts included).
 *
 * Free is fixed at 10 MB; paid plans pick anything from 1 to 100 MB. The
 * server enforces both the range and the plan (see shared/upload-limits.ts) —
 * this card only keeps the user from hitting that wall.
 */

const { t } = useI18n()
const { allowed: canUpdateOrg } = usePermission({ organization: ['update'] })
const { settings, updateSettings } = useOrgSettings()
const { hasFeature } = usePlanFeature()

const locked = computed(() => !hasFeature('customUploadLimit'))
const canEdit = computed(() => canUpdateOrg.value && !locked.value)

const storedMb = computed(() => settings.value?.maxUploadSizeMb ?? DEFAULT_UPLOAD_LIMIT_MB)
const limitMb = ref<number>(DEFAULT_UPLOAD_LIMIT_MB)
watch(storedMb, (v) => { limitMb.value = v }, { immediate: true })

const isValid = computed(() => Number.isInteger(limitMb.value)
  && limitMb.value >= MIN_UPLOAD_LIMIT_MB && limitMb.value <= MAX_UPLOAD_LIMIT_MB)
const isDirty = computed(() => limitMb.value !== storedMb.value)

const isSaving = ref(false)
const saveSuccess = ref(false)
const saveError = ref('')

async function handleSave() {
  if (!canEdit.value || !isValid.value) return
  isSaving.value = true
  saveError.value = ''
  saveSuccess.value = false
  try {
    await updateSettings({ maxUploadSizeMb: limitMb.value === DEFAULT_UPLOAD_LIMIT_MB ? null : limitMb.value })
    saveSuccess.value = true
    setTimeout(() => { saveSuccess.value = false }, 3000)
  }
  catch (err: unknown) {
    saveError.value = err instanceof Error ? err.message : t('uploadLimit.settings.saveError')
  }
  finally {
    isSaving.value = false
  }
}
</script>

<template>
  <section class="card overflow-hidden mt-6">
    <div class="px-4 sm:px-6 py-5 border-b border-surface-200 dark:border-surface-800">
      <div class="flex items-center gap-3">
        <div class="flex items-center justify-center size-10 shrink-0 rounded-lg bg-brand-50 dark:bg-brand-950 text-brand-600 dark:text-brand-400">
          <FileUp class="size-5" />
        </div>
        <div>
          <h2 class="text-base font-semibold text-surface-900 dark:text-surface-100">{{ t('uploadLimit.settings.title') }}</h2>
          <p class="text-sm text-surface-500 dark:text-surface-400">{{ tw('uploadLimit.settings.description') }}</p>
        </div>
      </div>
    </div>

    <div class="px-4 sm:px-6 py-5 space-y-3">
      <FeatureLockCard v-if="locked" feature="customUploadLimit" compact />
      <div>
        <label for="upload-limit-mb" class="field-label">{{ t('uploadLimit.settings.label') }}</label>
        <div class="flex items-center gap-2">
          <input
            id="upload-limit-mb"
            v-model.number="limitMb"
            type="number"
            inputmode="numeric"
            :min="MIN_UPLOAD_LIMIT_MB"
            :max="MAX_UPLOAD_LIMIT_MB"
            step="1"
            class="input w-28"
            :disabled="!canEdit"
            aria-describedby="upload-limit-mb-help"
          />
          <span class="text-sm text-surface-500 dark:text-surface-400">MB</span>
        </div>
        <p id="upload-limit-mb-help" class="text-xs text-surface-400 mt-1">
          {{ locked
            ? t('uploadLimit.settings.freeHelp', { default: DEFAULT_UPLOAD_LIMIT_MB })
            : t('uploadLimit.settings.help', { min: MIN_UPLOAD_LIMIT_MB, max: MAX_UPLOAD_LIMIT_MB, default: DEFAULT_UPLOAD_LIMIT_MB }) }}
        </p>
        <p v-if="!isValid" class="text-xs text-danger-600 dark:text-danger-400 mt-1">
          {{ t('uploadLimit.settings.invalid', { min: MIN_UPLOAD_LIMIT_MB, max: MAX_UPLOAD_LIMIT_MB }) }}
        </p>
      </div>
    </div>

    <div v-if="saveError" class="px-4 sm:px-6 pb-4">
      <div class="rounded-lg border border-danger-200 dark:border-danger-800 bg-danger-50 dark:bg-danger-950 px-4 py-3 text-sm text-danger-700 dark:text-danger-400">
        {{ saveError }}
      </div>
    </div>

    <div class="px-4 sm:px-6 pb-5 flex items-center gap-3">
      <button
        type="button"
        :disabled="!canEdit || isSaving || !isDirty || !isValid"
        class="btn btn-primary disabled:cursor-not-allowed"
        @click="handleSave"
      >
        <Loader2 v-if="isSaving" class="size-4 animate-spin" />
        <Save v-else class="size-4" />
        {{ t('uploadLimit.settings.save') }}
      </button>
      <span v-if="saveSuccess" class="inline-flex items-center gap-1.5 text-sm text-success-600 dark:text-success-400">
        <Check class="size-4" />
        {{ t('uploadLimit.settings.saved') }}
      </span>
    </div>
  </section>
</template>
