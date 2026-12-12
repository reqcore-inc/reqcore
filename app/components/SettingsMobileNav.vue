<script setup lang="ts">
import { ChevronLeft, Lock } from 'lucide-vue-next'
import type { PlanFeature } from '~~/shared/billing'

const route = useRoute()
const localePath = useLocalePath()
const { hasFeature } = usePlanFeature()

// Same source as the desktop sidebar, so a page added to the nav shows up in
// both and neither list can drift out of translation.
const { items: settingsNav } = useSettingsNav()

/** Show a lock hint when the org's plan can't use a nav item's feature. */
function isLocked(feature?: PlanFeature) {
  return !!feature && !hasFeature(feature)
}

function isActive(to: string, exact: boolean) {
  const localizedTo = localePath(to)
  if (exact) return route.path === localizedTo
  return route.path === localizedTo || route.path.startsWith(`${localizedTo}/`)
}
</script>

<template>
  <div class="border-b border-surface-200 dark:border-surface-800 bg-white dark:bg-surface-900 shadow-sm">
    <!-- Back link + title -->
    <div class="flex items-center gap-3 px-4 pt-3 pb-2">
      <NuxtLink
        :to="$localePath('/dashboard')"
        class="inline-flex items-center gap-1 text-xs font-medium text-surface-400 dark:text-surface-500 hover:text-surface-600 dark:hover:text-surface-300 transition-colors no-underline"
      >
        <ChevronLeft class="size-3.5" />
        {{ $t('dashboard.settingsMobileNav.back') }}
      </NuxtLink>
      <h2 class="text-sm font-semibold text-surface-900 dark:text-surface-100">
        {{ $t('dashboard.settingsMobileNav.settings') }}
      </h2>
    </div>

    <!-- Scrollable tabs -->
    <nav class="flex overflow-x-auto px-3 gap-1 pb-2 scrollbar-none">
      <NuxtLink
        v-for="item in settingsNav"
        :key="item.to"
        :to="$localePath(item.to)"
        class="flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition-colors no-underline shrink-0"
        :class="isActive(item.to, item.exact)
          ? 'bg-brand-50 dark:bg-brand-950/40 text-brand-700 dark:text-brand-300'
          : 'text-surface-500 dark:text-surface-400 hover:bg-surface-50 dark:hover:bg-surface-800/60 hover:text-surface-900 dark:hover:text-surface-100'"
      >
        <component :is="item.icon" class="size-3.5" />
        {{ item.label }}
        <Lock
          v-if="isLocked(item.feature)"
          class="size-3 shrink-0 text-surface-400 dark:text-surface-500"
          :aria-label="$t('dashboard.settingsSidebar.requiresHigherPlan')"
        />
      </NuxtLink>
    </nav>
  </div>
</template>

<style scoped>
.scrollbar-none {
  -ms-overflow-style: none;
  scrollbar-width: none;
}
.scrollbar-none::-webkit-scrollbar {
  display: none;
}
</style>
