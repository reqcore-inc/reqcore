<script setup lang="ts">
/**
 * "Who can see this note?" — a two-way switch between the team and only me.
 *
 * Both choices are always on screen, so it is clear what the note will be
 * before it is saved. The selected option is a raised white pill; private uses the amber
 * text the private note cards carry, so the switch and the result match.
 */
import { Lock, Users } from 'lucide-vue-next'

const isPrivate = defineModel<boolean>({ required: true })
const { t } = useI18n()

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    event.preventDefault()
    isPrivate.value = !isPrivate.value
  }
}
</script>

<template>
  <div class="flex min-w-0 items-center gap-2">
    <!-- Hidden in narrow cards (container query from NoteEditor); the
         radiogroup keeps it as its accessible name either way. -->
    <span class="hidden whitespace-nowrap text-2xs font-medium text-surface-500 @lg:inline dark:text-surface-400">
      {{ t('dashboard.notes.visibilityLabel') }}
    </span>
    <div
      role="radiogroup"
      :aria-label="t('dashboard.notes.visibilityLabel')"
      class="inline-flex shrink-0 rounded-lg bg-surface-100 p-0.5 ring-1 ring-inset ring-surface-200/70 dark:bg-surface-800/80 dark:ring-surface-700/70"
      @keydown="onKeydown"
    >
      <button
        type="button"
        role="radio"
        :aria-checked="!isPrivate"
        :tabindex="isPrivate ? -1 : 0"
        class="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-500"
        :class="!isPrivate
          ? 'bg-white text-brand-700 shadow-sm dark:bg-surface-900 dark:text-brand-300'
          : 'text-surface-500 hover:text-surface-700 dark:text-surface-400 dark:hover:text-surface-200'"
        @click="isPrivate = false"
      >
        <Users class="size-3.5" />
        {{ t('dashboard.notes.visibilityTeam') }}
      </button>
      <button
        type="button"
        role="radio"
        :aria-checked="isPrivate"
        :tabindex="isPrivate ? 0 : -1"
        class="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-500"
        :class="isPrivate
          ? 'bg-white text-warning-700 shadow-sm ring-1 ring-inset ring-warning-300/70 dark:bg-warning-900/70 dark:text-warning-200 dark:ring-warning-700/60'
          : 'text-surface-500 hover:text-surface-700 dark:text-surface-400 dark:hover:text-surface-200'"
        @click="isPrivate = true"
      >
        <Lock class="size-3.5" />
        {{ t('dashboard.notes.visibilityPrivate') }}
      </button>
    </div>
  </div>
</template>
