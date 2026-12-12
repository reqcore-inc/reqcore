<script setup lang="ts">
import { Eye } from 'lucide-vue-next'
import { usePreviewReadOnly } from '~/composables/usePreviewReadOnly'
import { isDemoAccountEmail } from '~~/shared/demo-accounts'

const { data: session } = await authClient.useSession(useFetch)

const config = useRuntimeConfig()
const route = useRoute()
const { activeOrg } = useCurrentOrg()
const { isUpsellOpen, openUpsell, closeUpsell } = usePreviewReadOnly()

const isFullbleed = computed(() => !!route.meta.fullbleed)
// Focused pages (e.g. the career page builder) drop the top bar and settings
// nav and provide their own back button.
const isFocused = computed(() => !!route.meta.focused)

const isDemo = computed(() => {
  const slug = config.public.demoOrgSlug
  return slug && activeOrg.value?.slug === slug
})

const isDemoAccount = computed(() =>
  isDemoAccountEmail(session.value?.user?.email, config.public.liveDemoEmail as string))
</script>

<template>
  <div
    class="flex flex-col bg-surface-50 dark:bg-surface-950"
    :class="isFullbleed ? 'h-screen overflow-hidden' : 'min-h-screen'"
  >
    <!-- AppTopBar: desktop only -->
    <AppTopBar v-if="!isFocused" class="hidden lg:block" />
    <AppToasts />
    <PreviewUpsellModal v-if="isUpsellOpen" @close="closeUpsell" />
    <ClientOnly>
      <BookDemoAlert :demo="isDemoAccount" />
    </ClientOnly>

    <!-- Demo mode banner -->
    <div
      v-if="isDemo"
      class="mx-auto mb-6 flex max-w-5xl items-center gap-3 rounded-lg border border-brand-200 dark:border-brand-900 bg-brand-50 dark:bg-brand-950/40 px-4 py-2.5 text-sm text-brand-700 dark:text-brand-300"
    >
      <Eye class="size-4 shrink-0" />
      <span>
        <strong>{{ $t('dashboard.layout.demoBadge') }}</strong> {{ $t('dashboard.layout.demoBody') }}
        <button
          type="button"
          class="ml-1 border-0 bg-transparent p-0 font-semibold text-inherit underline decoration-brand-400/40 underline-offset-2 hover:decoration-brand-400"
          @click="openUpsell()"
        >{{ $t('dashboard.layout.demoCta') }}</button>
      </span>
    </div>

    <div
      class="flex flex-1 flex-col lg:flex-row min-w-0"
      :class="isFullbleed && 'min-h-0 overflow-hidden'"
    >
      <!-- Desktop sidebar -->
      <div v-if="!isFocused" class="hidden lg:block sticky top-14 h-[calc(100vh-3.5rem)] shrink-0 z-10">
        <SettingsSidebar />
      </div>
      <!-- Mobile top nav -->
      <div v-if="!isFocused" class="lg:hidden sticky top-0 z-10">
        <SettingsMobileNav />
      </div>
      <!-- Page content -->
      <main
        class="flex-1 min-w-0"
        :class="isFullbleed
          ? 'flex min-h-0 flex-col overflow-y-auto lg:overflow-hidden'
          : 'px-4 py-5 sm:px-6 sm:py-6 lg:px-8 lg:py-8'"
      >
        <slot />
      </main>
    </div>
  </div>
</template>
