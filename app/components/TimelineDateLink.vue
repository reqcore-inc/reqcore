<script setup lang="ts">
import { History } from 'lucide-vue-next'

const { t } = useI18n()

const props = defineProps<{
  date: string | Date
}>()

const localePath = useLocalePath()
// The org-wide timeline is an Enterprise Edition page.
const { hasPage } = useEdition()
const hasTimeline = hasPage('/dashboard/timeline')

const timelineUrl = computed(() => {
  const d = typeof props.date === 'string' ? props.date : props.date.toISOString()
  const dateKey = d.slice(0, 10)
  return localePath(`/dashboard/timeline?date=${dateKey}`)
})
</script>

<template>
  <span v-if="!hasTimeline"><slot /></span>
  <NuxtLink
    v-else
    :to="timelineUrl"
    class="group/tl inline-flex items-center gap-1 transition-colors hover:text-brand-600 dark:hover:text-brand-400"
    :title="$t('dashboard.timelineDateLink.viewInTimeline')"
  >
    <slot />
    <History class="size-3 opacity-0 group-hover/tl:opacity-60 transition-opacity shrink-0" />
  </NuxtLink>
</template>
