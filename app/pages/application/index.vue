<script setup lang="ts">
/**
 * "Find my application": an applicant who lost their link enters the email
 * they applied with and gets a fresh link for each application they can still
 * update. The answer is the same whether or not the address is known.
 */
import { Mail, Search } from 'lucide-vue-next'

definePageMeta({ layout: 'public' })

const { t } = useI18n()
useSeoMeta({ title: () => t('jobs.manage.findTitle'), robots: 'noindex, nofollow' })

const email = ref('')
const state = ref<'idle' | 'sending' | 'sent'>('idle')
const fieldError = ref<string | null>(null)
const submitError = ref<string | null>(null)

async function submit() {
  fieldError.value = null
  submitError.value = null
  const value = email.value.trim()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
    fieldError.value = t('jobs.apply.validation.emailInvalid')
    return
  }
  state.value = 'sending'
  try {
    await $fetch('/api/public/applications/find', { method: 'POST', body: { email: value } })
    state.value = 'sent'
  }
  catch (err: any) {
    state.value = 'idle'
    submitError.value = (err?.statusCode ?? err?.response?.status) === 429
      ? t('jobs.apply.errors.rate_limited')
      : t('jobs.manage.genericError')
  }
}

function reset() {
  state.value = 'idle'
  email.value = ''
}
</script>

<template>
  <div class="mx-auto max-w-md py-8 sm:py-14">
    <div class="mb-6 flex size-12 items-center justify-center rounded-xl bg-brand-50 dark:bg-brand-950/50">
      <Search class="size-5 text-brand-600 dark:text-brand-400" />
    </div>
    <h1 class="text-2xl font-bold tracking-tight text-surface-900 dark:text-surface-50">{{ t('jobs.manage.findTitle') }}</h1>

    <template v-if="state === 'sent'">
      <div class="mt-5 flex items-start gap-3 rounded-xl border border-success-200 bg-success-50 px-4 py-3.5 text-sm leading-6 text-success-800 dark:border-success-900/60 dark:bg-success-950/40 dark:text-success-300" role="status">
        <Mail class="mt-1 size-4 shrink-0" />
        <span>{{ t('jobs.manage.findSent', { email: email.trim() }) }}</span>
      </div>
      <button type="button" class="btn btn-ghost btn-sm mt-4" @click="reset">{{ t('jobs.manage.findAgain') }}</button>
    </template>

    <template v-else>
      <p class="mt-2 text-sm leading-6 text-surface-500 dark:text-surface-400">{{ t('jobs.manage.findIntro') }}</p>
      <form class="mt-6 space-y-4" novalidate @submit.prevent="submit">
        <div>
          <label for="find-email" class="field-label">{{ t('jobs.form.email') }}</label>
          <input
            id="find-email"
            v-model="email"
            type="email"
            autocomplete="email"
            maxlength="254"
            class="input w-full"
            :placeholder="t('jobs.form.emailPlaceholder')"
            :aria-invalid="fieldError ? 'true' : undefined"
            :aria-describedby="fieldError ? 'find-email-error' : undefined"
          >
          <p v-if="fieldError" id="find-email-error" class="mt-1.5 text-xs text-danger-600 dark:text-danger-400">{{ fieldError }}</p>
        </div>
        <p v-if="submitError" class="text-sm text-danger-600 dark:text-danger-400" role="alert">{{ submitError }}</p>
        <button type="submit" class="btn btn-primary w-full" :disabled="state === 'sending'">
          {{ state === 'sending' ? t('jobs.manage.sending') : t('jobs.manage.findSubmit') }}
        </button>
      </form>
    </template>
  </div>
</template>
