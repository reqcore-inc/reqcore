<script setup lang="ts">
/**
 * The candidate's side of the talent bank: see who has them on file and until
 * when, renew, or withdraw. Unauthenticated — the signed token in the URL is
 * the credential, mailed to the candidate and to nobody else.
 */
import { Archive, Check, Loader2, ShieldOff } from 'lucide-vue-next'

definePageMeta({ layout: 'public' })

const route = useRoute()
const { t } = useI18n()
const token = computed(() => String(route.params.token ?? ''))

interface LinkData {
  organizationName: string
  firstName: string
  status: 'none' | 'active' | 'expiring' | 'expired'
  expiresAt: string | null
  canRenew: boolean
  renewMonths: number
}

const { data, error, status, refresh } = await useFetch<LinkData>(
  () => `/api/public/talent-bank/${encodeURIComponent(token.value)}`,
)

useHead({ title: () => t('talentBank.metaTitle') })

const onFile = computed(() => data.value?.status === 'active' || data.value?.status === 'expiring')
const expiryLabel = computed(() => data.value?.expiresAt
  ? new Date(data.value.expiresAt).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })
  : '')

const busy = ref<'withdraw' | 'renew' | null>(null)
const actionError = ref<string | null>(null)
const done = ref<'withdrawn' | 'renewed' | null>(null)
const confirmWithdraw = ref(false)

async function act(action: 'withdraw' | 'renew') {
  busy.value = action
  actionError.value = null
  try {
    await $fetch(`/api/public/talent-bank/${encodeURIComponent(token.value)}`, { method: 'POST', body: { action } })
    done.value = action === 'withdraw' ? 'withdrawn' : 'renewed'
    confirmWithdraw.value = false
    await refresh()
  }
  catch (err: any) {
    actionError.value = err?.data?.statusMessage ?? t('talentBank.errors.generic')
  }
  finally {
    busy.value = null
  }
}
</script>

<template>
  <div class="mx-auto w-full max-w-lg px-4 py-12 sm:py-16">
    <div v-if="status === 'pending'" class="flex items-center justify-center gap-2 py-16 text-sm text-surface-500">
      <Loader2 class="size-4 animate-spin" />
      {{ t('talentBank.loading') }}
    </div>

    <div v-else-if="error || !data" class="rounded-2xl border border-surface-200 dark:border-surface-800 bg-white dark:bg-surface-900 p-8 text-center">
      <ShieldOff class="mx-auto mb-3 size-8 text-surface-400" />
      <h1 class="text-lg font-semibold text-surface-900 dark:text-surface-50">{{ t('talentBank.invalidTitle') }}</h1>
      <p class="mt-2 text-sm text-surface-500 dark:text-surface-400">{{ t('talentBank.invalidBody') }}</p>
    </div>

    <div v-else class="rounded-2xl border border-surface-200 dark:border-surface-800 bg-white dark:bg-surface-900 p-6 sm:p-8">
      <div class="flex items-center gap-3">
        <div class="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 dark:bg-brand-950 text-brand-600 dark:text-brand-400">
          <Archive class="size-5" />
        </div>
        <div>
          <h1 class="text-lg font-semibold text-surface-900 dark:text-surface-50">
            {{ t('talentBank.title', { organization: data.organizationName }) }}
          </h1>
          <p class="text-sm text-surface-500 dark:text-surface-400">{{ t('talentBank.greeting', { name: data.firstName }) }}</p>
        </div>
      </div>

      <div v-if="done === 'withdrawn'" class="mt-6 rounded-lg border border-success-200 dark:border-success-800 bg-success-50 dark:bg-success-950/40 px-4 py-3 text-sm text-success-800 dark:text-success-300">
        {{ t('talentBank.withdrawnDone', { organization: data.organizationName }) }}
      </div>
      <div v-else-if="done === 'renewed'" class="mt-6 rounded-lg border border-success-200 dark:border-success-800 bg-success-50 dark:bg-success-950/40 px-4 py-3 text-sm text-success-800 dark:text-success-300">
        {{ t('talentBank.renewedDone', { date: expiryLabel }) }}
      </div>

      <p class="mt-6 text-sm leading-6 text-surface-700 dark:text-surface-300">
        <template v-if="onFile">
          {{ t('talentBank.onFileBody', { organization: data.organizationName, date: expiryLabel }) }}
        </template>
        <template v-else-if="data.status === 'expired'">
          {{ t('talentBank.expiredBody', { organization: data.organizationName, date: expiryLabel }) }}
        </template>
        <template v-else>
          {{ t('talentBank.notOnFileBody', { organization: data.organizationName }) }}
        </template>
      </p>
      <p class="mt-3 text-sm leading-6 text-surface-500 dark:text-surface-400">
        {{ t('talentBank.whatItMeans', { organization: data.organizationName }) }}
      </p>

      <div v-if="actionError" class="mt-4 rounded-lg border border-danger-200 dark:border-danger-800 bg-danger-50 dark:bg-danger-950/40 px-4 py-3 text-sm text-danger-700 dark:text-danger-300">
        {{ actionError }}
      </div>

      <div class="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
        <button
          v-if="data.canRenew"
          type="button"
          :disabled="busy !== null"
          class="inline-flex items-center justify-center gap-2 rounded-lg bg-brand-600 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-brand-700 disabled:opacity-60"
          @click="act('renew')"
        >
          <Loader2 v-if="busy === 'renew'" class="size-4 animate-spin" />
          <Check v-else class="size-4" />
          {{ onFile ? t('talentBank.renew', { months: data.renewMonths }) : t('talentBank.rejoin', { months: data.renewMonths }) }}
        </button>

        <template v-if="onFile">
          <button
            v-if="!confirmWithdraw"
            type="button"
            :disabled="busy !== null"
            class="inline-flex items-center justify-center gap-2 rounded-lg border border-surface-300 dark:border-surface-700 px-4 py-2.5 text-sm font-medium text-surface-700 dark:text-surface-200 transition-colors hover:bg-surface-50 dark:hover:bg-surface-800"
            @click="confirmWithdraw = true"
          >
            {{ t('talentBank.withdraw') }}
          </button>
          <button
            v-else
            type="button"
            :disabled="busy !== null"
            class="inline-flex items-center justify-center gap-2 rounded-lg border border-danger-300 dark:border-danger-700 px-4 py-2.5 text-sm font-medium text-danger-700 dark:text-danger-300 transition-colors hover:bg-danger-50 dark:hover:bg-danger-950/40 disabled:opacity-60"
            @click="act('withdraw')"
          >
            <Loader2 v-if="busy === 'withdraw'" class="size-4 animate-spin" />
            {{ t('talentBank.withdrawConfirm') }}
          </button>
        </template>
      </div>

      <p class="mt-6 text-xs leading-5 text-surface-400 dark:text-surface-500">
        {{ t('talentBank.footnote', { organization: data.organizationName }) }}
      </p>
    </div>
  </div>
</template>
