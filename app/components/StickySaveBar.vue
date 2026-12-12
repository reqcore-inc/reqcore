<script setup lang="ts">
import { Save } from 'lucide-vue-next'

const { t } = useI18n()

/**
 * Floating "You have unsaved changes" bar for edit pages.
 *
 * Render it as the LAST child of the page (outside the form) so
 * `position: sticky` pins it to the bottom of the dashboard's scrolling
 * <main> for the whole scroll height — not just while the form is on screen.
 * It stays hidden until there is something to save, then submits the form
 * named by `form` (or emits `save` when no form id is given).
 */
defineOptions({ inheritAttrs: false })

const props = withDefaults(defineProps<{
  /** The draft differs from what the server has. */
  dirty: boolean
  saving?: boolean
  /** Brief "Changes saved." confirmation; shown while true once no longer dirty. */
  saved?: boolean
  /** Replaces the unsaved-changes message, e.g. a validation error. */
  error?: string | null
  /** Blocks the save button while `error` is fixable in place. */
  saveDisabled?: boolean
  /** id of the <form> to submit. Omit to receive a `save` event instead. */
  form?: string
  saveLabel?: string
  discardLabel?: string
}>(), {
  saving: false,
  saved: false,
  error: null,
  saveDisabled: false,
  form: undefined,
  saveLabel: undefined,
  discardLabel: undefined,
})

const emit = defineEmits<{
  save: []
  discard: []
}>()

const visible = computed(() => props.dirty || props.saving || props.saved)

function onSaveClick() {
  // With a form id the button is a native submit; let the form handle it.
  if (!props.form) emit('save')
}
</script>

<template>
  <Transition
    enter-active-class="transition duration-200 ease-out"
    enter-from-class="translate-y-3 opacity-0"
    enter-to-class="translate-y-0 opacity-100"
    leave-active-class="transition duration-150 ease-in"
    leave-from-class="translate-y-0 opacity-100"
    leave-to-class="translate-y-3 opacity-0"
  >
    <div
      v-if="visible"
      v-bind="$attrs"
      class="sticky bottom-0 z-20 flex flex-wrap items-center gap-3 rounded-xl border border-surface-200 dark:border-surface-700 bg-white/95 dark:bg-surface-900/95 backdrop-blur px-4 py-3 shadow-lg shadow-surface-900/10 dark:shadow-black/40"
      role="status"
    >
      <p v-if="error" class="text-sm text-danger-600 dark:text-danger-400">
        {{ error }}
      </p>
      <p v-else-if="saving" class="text-sm text-surface-500 dark:text-surface-400">
        {{ $t('dashboard.stickySaveBar.saving') }}
      </p>
      <p v-else-if="!dirty && saved" class="text-sm text-success-600 dark:text-success-500">
        {{ $t('dashboard.stickySaveBar.saved') }}
      </p>
      <p v-else class="text-sm text-surface-700 dark:text-surface-300">
        {{ $t('dashboard.stickySaveBar.unsaved') }}
      </p>

      <div class="ml-auto flex flex-wrap items-center gap-2">
        <slot name="actions" />
        <button
          v-if="dirty"
          type="button"
          :disabled="saving"
          class="inline-flex items-center gap-1.5 rounded-lg border border-surface-300 dark:border-surface-600 px-3 py-1.5 text-sm font-medium text-surface-700 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-800 disabled:opacity-50 transition-colors"
          @click="emit('discard')"
        >
          {{ discardLabel ?? $t('dashboard.stickySaveBar.discard') }}
        </button>
        <button
          :type="form ? 'submit' : 'button'"
          :form="form"
          :disabled="saving || !dirty || saveDisabled"
          class="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50 transition-colors"
          @click="onSaveClick"
        >
          <Save class="size-4" />
          {{ saving ? $t('dashboard.stickySaveBar.saving') : (saveLabel ?? $t('dashboard.stickySaveBar.saveChanges')) }}
        </button>
      </div>
    </div>
  </Transition>
</template>
