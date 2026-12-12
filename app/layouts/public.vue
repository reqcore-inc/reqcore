<script setup lang="ts">
// Reopening the consent panel from here keeps consent withdrawable after a
// decision (GDPR Art. 7(3)) without a floating button on every page.
const { openCookieSettings } = useAnalyticsConsent()

// Pages that lay content out side by side (the booking calendar) opt into a
// wider column; everything else keeps the reading-width default.
const route = useRoute()
const containerWidth = computed(() => (route.meta.wide ? 'max-w-5xl' : 'max-w-3xl'))

// Keeps the submit button and the privacy summary at the end of the apply
// page scrollable clear of the cookie banner while it is up.
const consentInset = useConsentBannerInset()

// The badge is a plan entitlement — removed from Team up. The page that knows
// whose job this is sets it; see usePublicPoweredBy.
const poweredBy = usePublicPoweredBy()

// A page the organization owns (the award portal) puts its name here.
const brand = usePublicBrand()
const logoFailed = ref(false)
watch(() => brand.value?.logoUrl, () => { logoFailed.value = false })
</script>

<template>
  <div class="min-h-screen bg-surface-50 dark:bg-surface-950" :style="consentInset ? { paddingBottom: `${consentInset}px` } : undefined">
    <!-- Simple header -->
    <header class="border-b border-surface-200 dark:border-surface-800 bg-white dark:bg-surface-900">
      <div class="mx-auto px-4 sm:px-6 py-4 flex items-center justify-between" :class="containerWidth">
        <div v-if="brand" class="flex min-w-0 items-center gap-2.5">
          <img
            v-if="brand.logoUrl && !logoFailed"
            :src="brand.logoUrl"
            alt=""
            class="size-8 shrink-0 rounded-lg object-contain"
            @error="logoFailed = true"
          >
          <span class="truncate text-lg font-bold text-surface-900 dark:text-surface-100">{{ brand.name }}</span>
        </div>
        <a v-else :href="useRuntimeConfig().public.marketingUrl" class="text-lg font-bold text-surface-900 dark:text-surface-100">
          Reqcore
        </a>
        <LanguageSwitcher />
      </div>
    </header>

    <!-- Content -->
    <main class="mx-auto px-4 sm:px-6 py-8" :class="containerWidth">
      <slot />
    </main>

    <!-- Footer -->
    <footer class="border-t border-surface-200 dark:border-surface-800 mt-12">
      <div class="mx-auto px-4 sm:px-6 py-6" :class="containerWidth">
        <p class="text-xs text-surface-400 text-center">
          <template v-if="poweredBy">
            Powered by <a :href="useRuntimeConfig().public.marketingUrl" class="underline hover:text-surface-600 dark:hover:text-surface-300">Reqcore</a>
            ·
          </template>
          <button type="button" class="underline hover:text-surface-600 dark:hover:text-surface-300" @click="openCookieSettings">Cookie settings</button>
        </p>
      </div>
    </footer>
  </div>
</template>
