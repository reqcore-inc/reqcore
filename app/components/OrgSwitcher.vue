<script setup lang="ts">

const { t } = useI18n()
const { orgs, activeOrg, switchOrg } = useCurrentOrg()
// A Free user owns one workspace; the second one is a conversation, not a form.
// Swapping the menu item for the demo link is the difference between a limit
// they see and a limit that rejects them after they have named an org.
const { canCreateOrg, blockedByPlan } = useOrgLimit()
const { url: bookDemoUrl, trackClick: trackBookDemo } = useBookDemo()
const isOpen = ref(false)
const isSwitching = ref(false)

async function handleSwitch(orgId: string) {
  if (orgId === activeOrg.value?.id) {
    isOpen.value = false
    return
  }

  isSwitching.value = true
  try {
    await switchOrg(orgId)
  } catch {
    isSwitching.value = false
  }
}

/** Close dropdown on outside click */
const switcherRef = useTemplateRef<HTMLElement>('switcherRoot')

function onClickOutside(e: MouseEvent) {
  if (switcherRef.value && !switcherRef.value.contains(e.target as Node)) {
    isOpen.value = false
  }
}

onMounted(() => document.addEventListener('click', onClickOutside))
onUnmounted(() => document.removeEventListener('click', onClickOutside))
</script>

<template>
  <div ref="switcherRoot" class="relative">
    <button
      class="flex items-center justify-between w-full px-3 py-2 bg-surface-100 dark:bg-surface-800 border border-surface-200 dark:border-surface-700 rounded-md text-[13px] font-medium text-surface-900 dark:text-surface-100 text-left hover:bg-surface-200 dark:hover:bg-surface-700 transition-colors"
      @click="isOpen = !isOpen"
    >
      <ClientOnly fallback="Select org">
        <span class="flex min-w-0 items-center gap-2">
          <OrgAvatar :name="activeOrg?.name" :logo="activeOrg?.logo" size="sm" />
          <span class="truncate">{{ activeOrg?.name ?? $t('dashboard.orgSwitcher.selectOrg') }}</span>
        </span>
      </ClientOnly>
      <span class="text-3xs text-surface-500 dark:text-surface-400">{{ isOpen ? '▲' : '▼' }}</span>
    </button>

    <div
      v-if="isOpen"
      class="absolute top-[calc(100%+4px)] left-0 min-w-full w-max bg-white dark:bg-surface-900 border border-surface-200 dark:border-surface-700 rounded-md shadow-lg z-50 overflow-hidden"
    >
      <div v-if="isSwitching" class="px-3 py-3 text-center text-[13px] text-surface-500 dark:text-surface-400">
        {{ $t('dashboard.orgSwitcher.switching') }}
      </div>
      <template v-else>
        <button
          v-for="org in orgs"
          :key="org.id"
          class="flex w-full items-center gap-2 px-3 py-2 bg-transparent border-0 text-[13px] text-surface-700 dark:text-surface-300 text-left hover:bg-surface-50 dark:hover:bg-surface-800 transition-colors"
          :class="org.id === activeOrg?.id
            ? 'bg-brand-50 dark:bg-brand-950 text-brand-600 dark:text-brand-400 font-medium'
            : ''"
          @click="handleSwitch(org.id)"
        >
          <OrgAvatar :name="org.name" :logo="org.logo" size="sm" />
          <span class="truncate">{{ org.name }}</span>
        </button>

        <NuxtLink
          v-if="canCreateOrg"
          :to="$localePath('/onboarding/create-org')"
          class="block w-full px-3 py-2 border-t border-surface-200 dark:border-surface-700 text-xs text-surface-500 dark:text-surface-400 text-left cursor-pointer no-underline hover:text-surface-900 dark:hover:text-surface-200 hover:bg-surface-50 dark:hover:bg-surface-800 transition-colors"
          @click="isOpen = false"
        >
          {{ $t('dashboard.orgSwitcher.createOrganization') }}
        </NuxtLink>

        <a
          v-else-if="blockedByPlan"
          :href="bookDemoUrl('org-switcher')"
          target="_blank"
          rel="noopener"
          class="block w-full px-3 py-2 border-t border-surface-200 dark:border-surface-700 text-xs text-left cursor-pointer no-underline hover:bg-surface-50 dark:hover:bg-surface-800 transition-colors"
          @click="trackBookDemo('org-switcher'); isOpen = false"
        >
          <span class="block text-surface-500 dark:text-surface-400">{{ $t('dashboard.orgSwitcher.orgLimitReached') }}</span>
          <span class="block text-brand-600 dark:text-brand-400 font-medium">{{ $t('dashboard.orgSwitcher.bookDemoForAnother') }}</span>
        </a>

        <!-- Blocked by the abuse ceiling, not the plan: no demo will lift it,
             so it must not be dressed up as an upgrade. -->
        <span
          v-else
          class="block w-full px-3 py-2 border-t border-surface-200 dark:border-surface-700 text-xs text-surface-400 dark:text-surface-500 text-left"
        >
          {{ $t('dashboard.orgSwitcher.orgLimitReached') }}
        </span>
      </template>
    </div>
  </div>
</template>
