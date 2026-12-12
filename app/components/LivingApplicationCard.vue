<script setup lang="ts">
import { Check, Loader2, RefreshCw, Save } from 'lucide-vue-next'

/** Grant wording in a grants workspace. */
const { tw } = useAwardTerms()

/**
 * Settings → Pipeline: the switch for living applications — applicants
 * updating their application after applying (see shared/application-revisions.ts).
 *
 * On by default. Off stops new receipt links and locks links already sent to a
 * read-only copy; changes applicants already made stay visible to recruiters.
 */

const { t } = useI18n()
const { allowed: canUpdateOrg } = usePermission({ organization: ['update'] })
const { settings, updateSettings } = useOrgSettings()

const enabled = ref(true)
watch(settings, (s) => {
  if (!s) return
  enabled.value = s.livingApplicationsEnabled ?? true
}, { immediate: true })

const isDirty = computed(() => enabled.value !== (settings.value?.livingApplicationsEnabled ?? true))

const isSaving = ref(false)
const saveSuccess = ref(false)
const saveError = ref('')

async function handleSave() {
  if (!canUpdateOrg.value) return
  isSaving.value = true
  saveError.value = ''
  saveSuccess.value = false
  try {
    await updateSettings({ livingApplicationsEnabled: enabled.value })
    saveSuccess.value = true
    setTimeout(() => { saveSuccess.value = false }, 3000)
  }
  catch (err: unknown) {
    saveError.value = err instanceof Error ? err.message : t('livingApplications.settings.saveError')
  }
  finally {
    isSaving.value = false
  }
}
</script>

<template>
  <section class="card overflow-hidden">
    <div class="px-4 sm:px-6 py-5 border-b border-surface-200 dark:border-surface-800">
      <div class="flex items-center gap-3">
        <div class="flex items-center justify-center size-10 shrink-0 rounded-lg bg-brand-50 dark:bg-brand-950 text-brand-600 dark:text-brand-400">
          <RefreshCw class="size-5" />
        </div>
        <div>
          <h2 class="text-base font-semibold text-surface-900 dark:text-surface-100">{{ t('livingApplications.settings.title') }}</h2>
          <p class="text-sm text-surface-500 dark:text-surface-400">{{ t('livingApplications.settings.description') }}</p>
        </div>
      </div>
    </div>

    <div class="px-4 sm:px-6 py-5">
      <label class="flex items-start gap-3" :class="!canUpdateOrg ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'">
        <input v-model="enabled" type="checkbox" class="mt-0.5 accent-brand-600" :disabled="!canUpdateOrg" />
        <span>
          <span class="block text-sm font-medium text-surface-800 dark:text-surface-200">{{ t('livingApplications.settings.enable') }}</span>
          <span class="block text-xs text-surface-400 mt-0.5">{{ tw('livingApplications.settings.enableHelp') }}</span>
        </span>
      </label>
    </div>

    <div v-if="saveError" class="px-4 sm:px-6 pb-4">
      <div class="rounded-lg border border-danger-200 dark:border-danger-800 bg-danger-50 dark:bg-danger-950 px-4 py-3 text-sm text-danger-700 dark:text-danger-400">
        {{ saveError }}
      </div>
    </div>

    <div class="px-4 sm:px-6 pb-5 flex items-center gap-3">
      <button
        type="button"
        :disabled="!canUpdateOrg || isSaving || !isDirty"
        class="btn btn-primary disabled:cursor-not-allowed"
        @click="handleSave"
      >
        <Loader2 v-if="isSaving" class="size-4 animate-spin" />
        <Save v-else class="size-4" />
        {{ t('livingApplications.settings.save') }}
      </button>
      <span v-if="saveSuccess" class="inline-flex items-center gap-1.5 text-sm text-success-600 dark:text-success-400">
        <Check class="size-4" />
        {{ t('livingApplications.settings.saved') }}
      </span>
    </div>
  </section>
</template>
