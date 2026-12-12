<script setup lang="ts">
import { ChevronLeft, Lock, Search, Settings, X } from 'lucide-vue-next'
import type { PlanFeature } from '~~/shared/billing'

const { tw } = useAwardTerms()

const route = useRoute()
const localePath = useLocalePath()
const { hasFeature } = usePlanFeature()
// Reopening the consent panel keeps consent withdrawable after a decision
// (GDPR Art. 7(3)) without a floating button on every page.
const { openCookieSettings } = useAnalyticsConsent()

/** Show a lock hint when the org's plan can't use a nav item's feature. */
function isLocked(feature?: PlanFeature) {
  return !!feature && !hasFeature(feature)
}

const { groups: settingsNav } = useSettingsNav()

const search = ref('')

/** Lowercase and strip diacritics so "karriere" matches "Karriereside" and "aa" quirks don't bite. */
function normalize(value: string) {
  return value.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '')
}

const filteredNav = computed(() => {
  const query = normalize(search.value.trim())
  if (!query) return settingsNav.value
  // Every whitespace-separated term must appear somewhere in the label or description,
  // so "karriere side" and "side karriere" both find the career page.
  const terms = query.split(/\s+/)
  // Groups that lose every item drop out, so no heading is left hanging over nothing.
  return settingsNav.value
    .map(group => ({
      ...group,
      items: group.items.filter((item) => {
        const haystack = normalize(`${item.label} ${item.description}`)
        return terms.every(term => haystack.includes(term))
      }),
    }))
    .filter(group => group.items.length > 0)
})

function isActive(to: string, exact: boolean) {
  const localizedTo = localePath(to)
  if (exact) return route.path === localizedTo
  return route.path === localizedTo || route.path.startsWith(`${localizedTo}/`)
}
</script>

<template>
  <aside
    class="flex h-full w-56 min-w-56 flex-col border-r border-surface-200 dark:border-surface-800 bg-white dark:bg-surface-900 overflow-y-auto overscroll-contain"
  >
    <!-- Header -->
    <div class="px-4 pt-5 pb-4">
      <NuxtLink
        :to="$localePath('/dashboard')"
        class="inline-flex items-center gap-1.5 text-xs font-medium text-surface-400 dark:text-surface-500 hover:text-surface-600 dark:hover:text-surface-300 transition-colors no-underline mb-3"
      >
        <ChevronLeft class="size-3.5" />
        {{ tw('dashboard.settingsSidebar.backToJobs') }}
      </NuxtLink>
      <div class="flex items-center gap-2.5">
        <div class="flex items-center justify-center size-8 rounded-lg bg-surface-100 dark:bg-surface-800 text-surface-500 dark:text-surface-400">
          <Settings class="size-4" />
        </div>
        <h2 class="text-sm font-semibold text-surface-900 dark:text-surface-100">
          {{ $t('dashboard.settingsSidebar.settings') }}
        </h2>
      </div>
    </div>

    <!-- Search -->
    <div class="px-3 pb-3">
      <div class="relative">
        <Search class="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-surface-400" />
        <input
          v-model="search"
          type="search"
          :placeholder="$t('dashboard.settingsSidebar.searchPlaceholder')"
          :aria-label="$t('dashboard.settingsSidebar.searchPlaceholder')"
          class="w-full rounded-lg border border-surface-200 dark:border-surface-800 bg-white dark:bg-surface-900 py-1.5 pl-9 pr-8 text-xs text-surface-900 dark:text-surface-100 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors [&::-webkit-search-cancel-button]:hidden"
          @keydown.esc="search = ''"
        />
        <button
          v-if="search"
          type="button"
          class="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-surface-400 hover:text-surface-600 dark:hover:text-surface-300 transition-colors"
          :aria-label="$t('dashboard.settingsSidebar.clearSearch')"
          @click="search = ''"
        >
          <X class="size-3.5" />
        </button>
      </div>
    </div>

    <!-- Navigation -->
    <nav class="flex-1 px-3 pb-5">
      <p
        v-if="!filteredNav.length"
        class="px-3 py-6 text-center text-xs text-surface-400 dark:text-surface-500"
      >
        {{ $t('dashboard.settingsSidebar.noResults', { query: search.trim() }) }}
      </p>
      <div class="flex flex-col gap-5">
        <section
          v-for="group in filteredNav"
          :key="group.label"
        >
          <h3 class="px-3 pb-1.5 text-3xs font-semibold uppercase tracking-wider text-surface-400 dark:text-surface-500">
            {{ group.label }}
          </h3>
          <div class="flex flex-col gap-0.5">
            <NuxtLink
              v-for="item in group.items"
              :key="item.to"
              :to="$localePath(item.to)"
              class="group flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-all no-underline"
              :class="isActive(item.to, item.exact)
                ? 'bg-brand-50 dark:bg-brand-950/40 text-brand-700 dark:text-brand-300 font-medium'
                : 'text-surface-600 dark:text-surface-400 hover:bg-surface-50 dark:hover:bg-surface-800/60 hover:text-surface-900 dark:hover:text-surface-100'"
            >
              <div
                class="flex items-center justify-center size-8 rounded-md transition-colors"
                :class="isActive(item.to, item.exact)
                  ? 'bg-brand-100 dark:bg-brand-900/50 text-brand-600 dark:text-brand-400'
                  : 'bg-surface-100 dark:bg-surface-800 text-surface-400 dark:text-surface-500 group-hover:text-surface-600 dark:group-hover:text-surface-300'"
              >
                <component :is="item.icon" class="size-4" />
              </div>
              <div class="min-w-0 flex-1">
                <div class="flex items-center gap-1.5 leading-tight">
                  <span class="truncate">{{ item.label }}</span>
                  <span
                    v-if="item.badge"
                    class="shrink-0 inline-flex items-center rounded-full bg-amber-50 dark:bg-amber-950/40 px-1.5 py-0.5 text-3xs font-medium text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800"
                  >
                    {{ item.badge }}
                  </span>
                  <Lock
                    v-if="isLocked(item.feature)"
                    class="size-3 shrink-0 text-surface-400 dark:text-surface-500"
                    :aria-label="$t('dashboard.settingsSidebar.requiresHigherPlan')"
                  />
                </div>
                <div
                  class="text-2xs leading-tight mt-0.5 truncate"
                  :class="isActive(item.to, item.exact)
                    ? 'text-brand-500/70 dark:text-brand-400/60'
                    : 'text-surface-400 dark:text-surface-500'"
                >
                  {{ item.description }}
                </div>
              </div>
            </NuxtLink>
          </div>
        </section>
      </div>
    </nav>

    <!-- Footer -->
    <div class="px-4 pb-4">
      <button
        type="button"
        class="text-2xs text-surface-400 dark:text-surface-500 hover:text-surface-600 dark:hover:text-surface-300 underline underline-offset-2"
        @click="openCookieSettings"
      >
        {{ $t('dashboard.settingsSidebar.cookieSettings') }}
      </button>
    </div>
  </aside>
</template>
