<script setup lang="ts">
import { Archive } from 'lucide-vue-next'
import { talentBankStatus } from '~~/shared/talent-bank'

const props = defineProps<{
  expiresAt: string | Date | null | undefined
  /** Show the label and expiry date next to the icon. */
  withDate?: boolean
}>()

const status = computed(() => talentBankStatus(props.expiresAt))
const visible = computed(() => status.value === 'active' || status.value === 'expiring')
const dateLabel = computed(() => props.expiresAt ? new Date(props.expiresAt).toLocaleDateString() : '')
</script>

<template>
  <span
    v-if="visible"
    class="inline-flex items-center gap-1 text-xs shrink-0"
    :class="status === 'expiring'
      ? 'text-amber-600 dark:text-amber-400'
      : 'text-surface-400 dark:text-surface-500'"
    :title="$t('dashboard.talentBank.badgeTooltip', { date: dateLabel })"
    :aria-label="$t('dashboard.talentBank.badgeTooltip', { date: dateLabel })"
  >
    <Archive class="size-3.5" />
    <template v-if="withDate">
      {{ $t('dashboard.talentBank.badge') }}
      <span class="opacity-80">· {{ dateLabel }}</span>
    </template>
  </span>
</template>
