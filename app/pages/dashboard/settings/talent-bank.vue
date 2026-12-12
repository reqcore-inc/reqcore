<script setup lang="ts">
import { Archive, Check, Loader2, Save } from 'lucide-vue-next'
import { TALENT_BANK_MONTHS_DEFAULT, TALENT_BANK_MONTHS_MAX, TALENT_BANK_MONTHS_MIN } from '~~/shared/talent-bank'

definePageMeta({})
const { t } = useI18n()
const localePath = useLocalePath()

useSeoMeta({
  title: () => t('dashboard.talentBank.settings.title'),
  description: () => t('dashboard.talentBank.settings.description'),
})

const { allowed: canUpdateOrg, isLoading: permissionLoading } = usePermission({ organization: ['update'] })
const { settings, updateSettings } = useOrgSettings()

const enabled = ref(false)
const months = ref<number | null>(TALENT_BANK_MONTHS_DEFAULT)

watch(settings, (s) => {
  if (!s) return
  enabled.value = s.talentBankEnabled ?? false
  months.value = s.talentBankMonths ?? TALENT_BANK_MONTHS_DEFAULT
}, { immediate: true })

const isSaving = ref(false)
const saveSuccess = ref(false)
const saveError = ref('')

function handleMonthsInput(event: Event) {
  const input = event.target as HTMLInputElement
  const digits = input.value.replace(/\D/g, '')
  input.value = digits
  months.value = digits === '' ? null : Number(digits)
}

function normalizeMonths() {
  const normalized = Math.min(TALENT_BANK_MONTHS_MAX, Math.max(TALENT_BANK_MONTHS_MIN, months.value ?? TALENT_BANK_MONTHS_DEFAULT))
  months.value = normalized
  return normalized
}

async function handleSave() {
  if (!canUpdateOrg.value) return
  isSaving.value = true
  saveError.value = ''
  saveSuccess.value = false
  try {
    await updateSettings({
      talentBankEnabled: enabled.value,
      talentBankMonths: normalizeMonths(),
    })
    saveSuccess.value = true
    setTimeout(() => { saveSuccess.value = false }, 3000)
  }
  catch (err: unknown) {
    saveError.value = err instanceof Error ? err.message : t('retention.errors.save')
  }
  finally {
    isSaving.value = false
  }
}

const { data: bankCount } = useFetch('/api/candidates', {
  key: 'talent-bank-count',
  query: { talentBank: 'true', limit: 1 },
  headers: useRequestHeaders(['cookie']),
})
</script>

<template>
  <div class="mx-auto max-w-2xl space-y-6">
    <div class="mb-2">
      <h1 class="text-lg font-semibold text-surface-900 dark:text-surface-50">{{ t('dashboard.talentBank.settings.title') }}</h1>
      <p class="text-sm text-surface-500 dark:text-surface-400 mt-0.5">{{ t('dashboard.talentBank.settings.description') }}</p>
    </div>

    <section class="card overflow-hidden">
      <div class="px-4 sm:px-6 py-5 border-b border-surface-200 dark:border-surface-800">
        <div class="flex items-center gap-3">
          <div class="flex items-center justify-center size-10 shrink-0 rounded-lg bg-brand-50 dark:bg-brand-950 text-brand-600 dark:text-brand-400">
            <Archive class="size-5" />
          </div>
          <div>
            <h2 class="text-base font-semibold text-surface-900 dark:text-surface-100">{{ t('dashboard.talentBank.settings.optInTitle') }}</h2>
            <p class="text-sm text-surface-500 dark:text-surface-400">{{ t('dashboard.talentBank.settings.optInDescription') }}</p>
          </div>
        </div>
      </div>

      <div class="px-4 sm:px-6 py-5 space-y-5">
        <label class="flex items-start gap-3" :class="!canUpdateOrg ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'">
          <input v-model="enabled" type="checkbox" class="mt-0.5 accent-brand-600" :disabled="!canUpdateOrg" />
          <span>
            <span class="block text-sm font-medium text-surface-800 dark:text-surface-200">{{ t('dashboard.talentBank.settings.enable') }}</span>
            <span class="block text-xs text-surface-400 mt-0.5">{{ t('dashboard.talentBank.settings.enableHelp') }}</span>
          </span>
        </label>

        <div class="sm:w-64" :class="{ 'opacity-60': !canUpdateOrg }">
          <label class="field-label">{{ t('dashboard.talentBank.settings.months') }}</label>
          <input
            :value="months ?? ''" type="text" inputmode="numeric" pattern="[0-9]*" maxlength="2"
            :aria-valuemin="TALENT_BANK_MONTHS_MIN" :aria-valuemax="TALENT_BANK_MONTHS_MAX" :disabled="!canUpdateOrg"
            class="w-full rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 px-3 py-2 text-sm"
            @input="handleMonthsInput"
            @blur="normalizeMonths"
          />
          <p class="text-xs text-surface-400 mt-1">{{ t('dashboard.talentBank.settings.monthsHelp', { min: TALENT_BANK_MONTHS_MIN, max: TALENT_BANK_MONTHS_MAX }) }}</p>
        </div>

        <div class="rounded-lg border border-surface-200 dark:border-surface-800 bg-surface-50 dark:bg-surface-800/40 px-4 py-3 text-xs leading-5 text-surface-600 dark:text-surface-300">
          <p class="font-medium text-surface-700 dark:text-surface-200">{{ t('dashboard.talentBank.settings.previewLabel') }}</p>
          <p class="mt-1 italic">“{{ t('jobs.form.talentBankOptIn', { months: months ?? TALENT_BANK_MONTHS_DEFAULT }) }}”</p>
        </div>
      </div>
    </section>

    <section class="card overflow-hidden">
      <div class="px-4 sm:px-6 py-5 border-b border-surface-200 dark:border-surface-800">
        <h2 class="text-base font-semibold text-surface-900 dark:text-surface-100">{{ t('dashboard.talentBank.settings.howTitle') }}</h2>
      </div>
      <ul class="px-4 sm:px-6 py-5 space-y-2 text-sm text-surface-600 dark:text-surface-300 list-disc pl-9">
        <li>{{ t('dashboard.talentBank.settings.how1') }}</li>
        <li>{{ t('dashboard.talentBank.settings.how2') }}</li>
        <li>{{ t('dashboard.talentBank.settings.how3') }}</li>
        <li>{{ t('dashboard.talentBank.settings.how4') }}</li>
      </ul>
      <div class="px-4 sm:px-6 pb-5 text-sm">
        <NuxtLink :to="localePath('/dashboard/candidates?talentBank=true')" class="font-medium text-brand-600 hover:underline dark:text-brand-400">
          {{ t('dashboard.talentBank.settings.viewBank', { n: bankCount?.total ?? 0 }, bankCount?.total ?? 0) }}
        </NuxtLink>
      </div>
    </section>

    <div v-if="saveError" class="rounded-lg border border-danger-200 dark:border-danger-800 bg-danger-50 dark:bg-danger-950 px-4 py-3 text-sm text-danger-700 dark:text-danger-400">
      {{ saveError }}
    </div>
    <div class="flex items-center gap-3">
      <button :disabled="!canUpdateOrg || isSaving"
        class="btn btn-primary"
        @click="handleSave">
        <Check v-if="saveSuccess" class="size-4" />
        <Loader2 v-else-if="isSaving" class="size-4 animate-spin" />
        <Save v-else class="size-4" />
        {{ saveSuccess ? t('retention.save.saved') : isSaving ? t('retention.save.saving') : t('retention.save.button') }}
      </button>
      <p v-if="!canUpdateOrg && !permissionLoading" class="text-xs text-surface-400">{{ t('retention.save.permission') }}</p>
    </div>
  </div>
</template>
