<script setup lang="ts">
// The career site renders its own top bar and footer (see CareerSiteRenderer)
// so the org's branding owns the whole viewport. This layout only provides the
// full-height shell.

// Keeps the last thing on the page (the submit button, the privacy summary)
// scrollable clear of the cookie banner while it is up.
const consentInset = useConsentBannerInset()
</script>

<template>
  <div class="min-h-screen flex flex-col" :style="consentInset ? { paddingBottom: `${consentInset}px` } : undefined">
    <slot />
  </div>
</template>
