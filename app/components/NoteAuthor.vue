<script setup lang="ts">
/**
 * The top-left of a note: who wrote it, with their face, and — for a private
 * note — a lock on the avatar and an "only you" pill, so a private note is
 * recognisable at a glance without reading anything.
 *
 * The default slot is the meta line (time, "edited").
 */
import { Lock } from 'lucide-vue-next'

defineProps<{
  name: string
  image?: string | null
  isPrivate?: boolean
  /** The note is the viewer's own: shown as "(you)" after the name. */
  isOwn?: boolean
}>()

const { t } = useI18n()
</script>

<template>
  <div class="flex min-w-0 items-center gap-3">
    <div class="relative shrink-0">
      <UserAvatar :name="name" :src="image" size="sm" />
      <span
        v-if="isPrivate"
        class="absolute -bottom-0.5 -right-0.5 flex size-4 items-center justify-center rounded-full bg-warning-500 text-white ring-2 ring-warning-50 dark:bg-warning-600 dark:ring-surface-900"
        :title="t('dashboard.notes.privateBadge')"
      >
        <Lock class="size-2.5" />
      </span>
    </div>
    <div class="min-w-0">
      <p class="flex min-w-0 items-center gap-1.5 text-sm font-medium text-surface-800 dark:text-surface-100">
        <span class="truncate">{{ name }}</span>
        <span v-if="isOwn" class="shrink-0 text-xs font-normal text-surface-400 dark:text-surface-500">
          ({{ t('dashboard.notes.you') }})
        </span>
        <span
          v-if="isPrivate"
          class="inline-flex shrink-0 items-center gap-1 rounded-md bg-warning-100 px-1.5 py-0.5 text-2xs font-medium text-warning-800 dark:bg-warning-950/60 dark:text-warning-300"
        >
          <Lock class="size-2.5" />
          {{ t('dashboard.notes.privateBadge') }}
        </span>
      </p>
      <p class="text-2xs text-surface-400 dark:text-surface-500">
        <slot />
      </p>
    </div>
  </div>
</template>
