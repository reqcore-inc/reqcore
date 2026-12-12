<script setup lang="ts">
// Resolved per deployment, not imported as a constant: a self-hosted
// instance links to its own agreement. See useLegalDocuments().
const { urls: LEGAL_DOCUMENT_URLS, versions: LEGAL_DOCUMENT_VERSIONS } = useLegalDocuments()

definePageMeta({ layout: 'auth', middleware: ['auth'] })
useSeoMeta({ title: 'Review updated terms', robots: 'noindex, nofollow' })

const route = useRoute()
const accepted = ref(false)
const businessUse = ref(false)
const submitting = ref(false)
const errorMessage = ref('')

async function submit() {
  if (!accepted.value || !businessUse.value) return
  submitting.value = true
  errorMessage.value = ''
  try {
    await $fetch('/api/legal/accept', {
      method: 'POST',
      body: { accepted: true, businessUse: true },
    })
    clearNuxtData()
    const redirect = typeof route.query.redirect === 'string' && route.query.redirect.startsWith('/')
      ? route.query.redirect
      : '/dashboard'
    await navigateTo(redirect)
  } catch (error: any) {
    errorMessage.value = error?.data?.statusMessage ?? 'Acceptance could not be recorded. Please try again.'
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <form class="flex flex-col gap-5" @submit.prevent="submit">
    <div>
      <h1 class="text-2xl font-semibold tracking-tight text-surface-900 dark:text-surface-100">Review the updated agreement</h1>
      <p class="mt-2 text-sm leading-6 text-surface-500 dark:text-surface-400">
        Reqcore now contracts through APPLIRANK SOFTWARE AS (organisation number 936 253 458) in Norway. The Terms, Privacy Policy and DPA have been updated, so we need your affirmative acceptance before you continue.
      </p>
    </div>

    <p v-if="errorMessage" role="alert" class="rounded-lg border border-danger-200 bg-danger-50 p-3 text-sm text-danger-700 dark:border-danger-800 dark:bg-danger-950 dark:text-danger-300">{{ errorMessage }}</p>

    <div class="rounded-xl border border-surface-200 bg-surface-50 p-4 text-sm dark:border-surface-800 dark:bg-surface-900">
      <a :href="LEGAL_DOCUMENT_URLS.termsOfService" target="_blank" rel="noopener noreferrer" class="block py-1.5 font-medium text-brand-600 hover:underline">Terms of Service v{{ LEGAL_DOCUMENT_VERSIONS.termsOfService }}</a>
      <a :href="LEGAL_DOCUMENT_URLS.privacyPolicy" target="_blank" rel="noopener noreferrer" class="block py-1.5 font-medium text-brand-600 hover:underline">Privacy Policy v{{ LEGAL_DOCUMENT_VERSIONS.privacyPolicy }}</a>
      <a :href="LEGAL_DOCUMENT_URLS.dataProcessingAgreement" target="_blank" rel="noopener noreferrer" class="block py-1.5 font-medium text-brand-600 hover:underline">Data Processing Agreement v{{ LEGAL_DOCUMENT_VERSIONS.dataProcessingAgreement }}</a>
    </div>

    <label class="flex items-start gap-3 text-sm text-surface-700 dark:text-surface-300">
      <input v-model="businessUse" type="checkbox" required class="mt-0.5 size-4 accent-brand-600" />
      <span>I confirm that I use Reqcore for a business or other organisation, not mainly as a consumer.</span>
    </label>
    <label class="flex items-start gap-3 text-sm text-surface-700 dark:text-surface-300">
      <input v-model="accepted" type="checkbox" required class="mt-0.5 size-4 accent-brand-600" />
      <span>I have reviewed the updated Terms and Privacy Policy and agree to comply with them as an authorised user. If I accept for my organisation, I confirm I am authorised to bind it; the DPA forms part of that customer agreement.</span>
    </label>

    <button type="submit" :disabled="!accepted || !businessUse || submitting" class="rounded-lg bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
      {{ submitting ? 'Recording acceptance…' : 'Accept and continue' }}
    </button>
  </form>
</template>
