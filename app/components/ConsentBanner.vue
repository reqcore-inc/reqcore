<script setup lang="ts">
const {
  analyticsConsent,
  marketingConsent,
  hasStoredChoice,
  needsConsent,
  settingsOpen,
  closeCookieSettings,
  acceptAll,
  rejectOptional,
  saveConsent,
} = useAnalyticsConsent()

const { t } = useI18n()

const showDetails = ref(false)
const analyticsChoice = ref(false)
const marketingChoice = ref(false)

watch(settingsOpen, (open) => {
  if (!open) return
  analyticsChoice.value = analyticsConsent.value === 'granted'
  marketingChoice.value = marketingConsent.value === 'granted'
  showDetails.value = true
})

function saveChoices() {
  saveConsent(analyticsChoice.value, marketingChoice.value)
  showDetails.value = false
}

// ─────────────────────────────────────────────
// The banner sits above everything at the bottom edge — the same edge a job
// page keeps its sticky apply bar and, at the end, the submit button on. It
// publishes how much of that edge it takes so those can make room (see
// useConsentBannerInset). Measured, not assumed: the height changes when the
// purposes are unfolded and on every viewport width.
// ─────────────────────────────────────────────
const panel = ref<HTMLElement | null>(null)
const inset = useConsentBannerInset()
let observer: ResizeObserver | null = null

function measure() {
  const el = panel.value
  inset.value = el ? Math.max(0, Math.ceil(window.innerHeight - el.getBoundingClientRect().top)) : 0
}

watch(panel, (el) => {
  observer?.disconnect()
  observer = null
  if (el && typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(measure)
    observer.observe(el)
  }
  measure()
})

onMounted(() => window.addEventListener('resize', measure))
onBeforeUnmount(() => {
  window.removeEventListener('resize', measure)
  observer?.disconnect()
  inset.value = 0
})
</script>

<template>
  <div>
    <Transition
      enter-active-class="transition ease-out duration-200"
      enter-from-class="translate-y-3 opacity-0"
      enter-to-class="translate-y-0 opacity-100"
      leave-active-class="transition ease-in duration-150"
      leave-from-class="translate-y-0 opacity-100"
      leave-to-class="translate-y-3 opacity-0"
      @after-enter="measure"
    >
      <section
        v-if="needsConsent || settingsOpen"
        ref="panel"
        :aria-label="t('consent.ariaLabel')"
        class="fixed inset-x-3 bottom-3 z-50 max-w-sm rounded-lg border border-surface-200 bg-white p-3 shadow-2xl dark:border-surface-700 dark:bg-surface-900 sm:inset-x-auto sm:right-4 sm:bottom-4"
      >
        <div class="flex items-start justify-between gap-3">
          <div>
            <h2 class="text-xs font-semibold text-surface-900 dark:text-surface-100">{{ t('consent.title') }}</h2>
            <p class="mt-0.5 text-2xs leading-relaxed text-surface-600 dark:text-surface-300">
              {{ t('consent.body') }}
              <a href="https://reqcore.com/docs/legal/cookie-policy" target="_blank" rel="noopener noreferrer" class="underline">{{ t('consent.details') }}</a>
            </p>
          </div>
          <button v-if="hasStoredChoice" type="button" class="text-2xs underline" @click="closeCookieSettings">{{ t('consent.close') }}</button>
        </div>

        <div v-if="showDetails" class="mt-2.5 space-y-2 border-y border-surface-200 py-2 dark:border-surface-700">
          <label class="flex items-start justify-between gap-3">
            <span>
              <span class="block text-2xs font-semibold">{{ t('consent.analyticsTitle') }}</span>
              <span class="block text-2xs text-surface-500">{{ t('consent.analyticsBody') }}</span>
            </span>
            <input v-model="analyticsChoice" type="checkbox" class="mt-0.5 size-4 accent-brand-600">
          </label>
          <label class="flex items-start justify-between gap-3">
            <span>
              <span class="block text-2xs font-semibold">{{ t('consent.marketingTitle') }}</span>
              <span class="block text-2xs text-surface-500">{{ t('consent.marketingBody') }}</span>
            </span>
            <input v-model="marketingChoice" type="checkbox" class="mt-0.5 size-4 accent-brand-600">
          </label>
        </div>

        <div class="mt-2.5 grid grid-cols-1 gap-1.5 sm:grid-cols-3">
          <button type="button" class="rounded-md border border-surface-300 px-2.5 py-1.5 text-2xs font-semibold dark:border-surface-600" @click="rejectOptional">{{ t('consent.rejectOptional') }}</button>
          <button v-if="!showDetails" type="button" class="rounded-md border border-surface-300 px-2.5 py-1.5 text-2xs font-semibold dark:border-surface-600" @click="showDetails = true">{{ t('consent.choosePurposes') }}</button>
          <button v-else type="button" class="rounded-md border border-surface-300 px-2.5 py-1.5 text-2xs font-semibold dark:border-surface-600" @click="saveChoices">{{ t('consent.saveChoices') }}</button>
          <button type="button" class="rounded-md border border-surface-300 px-2.5 py-1.5 text-2xs font-semibold dark:border-surface-600" @click="acceptAll">{{ t('consent.acceptAll') }}</button>
        </div>
      </section>
    </Transition>
  </div>
</template>
