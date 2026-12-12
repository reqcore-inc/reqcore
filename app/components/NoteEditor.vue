<script setup lang="ts">
/**
 * One input card for writing a note: the text on top, a toolbar inside the
 * card underneath (visibility switch on the left, actions on the right).
 * Used for new notes and for editing one, so both look and behave the same.
 *
 * The layout follows the card's own width (container queries), not the
 * window, because the job pipeline pane is far narrower than the screen:
 * labels shorten and the shortcut hint hides before anything can wrap into
 * the button.
 */
import { Lock, Plus, Users } from 'lucide-vue-next'

const props = withDefaults(defineProps<{
  /** `create` shows the visibility switch; `edit` shows Cancel/Save. */
  mode?: 'create' | 'edit'
  saving?: boolean
  placeholder?: string
  maxlength?: number
  autofocus?: boolean
}>(), { mode: 'create', saving: false, placeholder: '', maxlength: 10000, autofocus: false })

const emit = defineEmits<{ submit: [], cancel: [] }>()

const body = defineModel<string>({ required: true })
/** Only meaningful in `create` mode. */
const isPrivate = defineModel<boolean>('private', { default: false })

const { t } = useI18n()
const textarea = ref<HTMLTextAreaElement | null>(null)

const canSubmit = computed(() => body.value.trim().length > 0 && !props.saving)
const privateMode = computed(() => props.mode === 'create' && isPrivate.value)
const isMac = ref(true)

onMounted(() => {
  isMac.value = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)
  if (props.autofocus) textarea.value?.focus()
})

function submit() {
  if (canSubmit.value) emit('submit')
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
    event.preventDefault()
    submit()
  } else if (event.key === 'Escape' && props.mode === 'edit') {
    event.preventDefault()
    emit('cancel')
  }
}
</script>

<template>
  <div class="@container">
    <div
      class="overflow-hidden rounded-xl border shadow-sm transition-[border-color,box-shadow,background-color] duration-150"
      :class="privateMode
        ? 'border-warning-300 bg-warning-50/60 focus-within:border-warning-400 focus-within:ring-4 focus-within:ring-warning-400/15 dark:border-warning-800/70 dark:bg-warning-950/40 dark:focus-within:border-warning-600'
        : 'border-surface-200 bg-white focus-within:border-brand-400 focus-within:ring-4 focus-within:ring-brand-500/10 dark:border-surface-700 dark:bg-surface-900 dark:focus-within:border-brand-500'"
    >
      <textarea
        ref="textarea"
        v-model="body"
        :maxlength="maxlength"
        :placeholder="placeholder"
        :aria-label="placeholder"
        rows="3"
        class="block max-h-80 min-h-24 w-full resize-none border-0 bg-transparent px-4 pb-2 pt-3.5 text-sm leading-relaxed text-surface-800 [field-sizing:content] placeholder:text-surface-400 focus:outline-none focus:ring-0 dark:text-surface-100 dark:placeholder:text-surface-500"
        @keydown="onKeydown"
      />

      <!-- Toolbar -->
      <div
        class="flex items-center justify-between gap-2 border-t px-2 py-2"
        :class="privateMode ? 'border-warning-200/80 dark:border-warning-900/50' : 'border-surface-100 dark:border-surface-800'"
      >
        <div class="min-w-0">
          <NoteVisibilityToggle v-if="mode === 'create'" v-model="isPrivate" />
        </div>

        <div class="flex shrink-0 items-center gap-2">
          <span
            class="hidden items-center gap-0.5 text-2xs text-surface-400 @lg:inline-flex dark:text-surface-500"
            aria-hidden="true"
          >
            <kbd class="rounded border border-surface-200 bg-surface-50 px-1 font-sans leading-4 dark:border-surface-700 dark:bg-surface-800">{{ isMac ? '⌘' : 'Ctrl' }}</kbd>
            <kbd class="rounded border border-surface-200 bg-surface-50 px-1 font-sans leading-4 dark:border-surface-700 dark:bg-surface-800">↵</kbd>
          </span>

          <button
            v-if="mode === 'edit'"
            type="button"
            class="whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium text-surface-600 transition-colors hover:bg-surface-100 dark:text-surface-300 dark:hover:bg-surface-800"
            @click="emit('cancel')"
          >
            {{ t('dashboard.actions.cancel') }}
          </button>

          <button
            type="button"
            class="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold shadow-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:bg-surface-100 disabled:text-surface-400 disabled:shadow-none dark:disabled:bg-surface-800 dark:disabled:text-surface-500"
            :class="privateMode
              ? 'bg-warning-600 text-white hover:bg-warning-700 focus-visible:outline-warning-600 dark:bg-warning-600 dark:hover:bg-warning-500'
              : 'bg-brand-600 text-white hover:bg-brand-700 focus-visible:outline-brand-600 dark:bg-brand-500 dark:hover:bg-brand-400'"
            :disabled="!canSubmit"
            :aria-label="mode === 'edit' ? t('dashboard.actions.save') : privateMode ? t('dashboard.notes.addPrivateNote') : t('dashboard.actions.addNote')"
            @click="submit"
          >
            <template v-if="mode === 'edit'">
              {{ saving ? t('dashboard.actions.saving') : t('dashboard.actions.save') }}
            </template>
            <template v-else>
              <Lock v-if="privateMode" class="size-3.5 shrink-0" />
              <Plus v-else class="size-3.5 shrink-0" />
              <span v-if="saving">{{ t('dashboard.actions.saving') }}</span>
              <template v-else>
                <!-- Short label in narrow cards, full label once there is room. -->
                <span class="@md:hidden">{{ t('dashboard.notes.addShort') }}</span>
                <span class="hidden @md:inline">{{ privateMode ? t('dashboard.notes.addPrivateNote') : t('dashboard.actions.addNote') }}</span>
              </template>
            </template>
          </button>
        </div>
      </div>
    </div>

    <!-- Who will see it: under the card, free to wrap without touching the button. -->
    <p
      v-if="mode === 'create'"
      class="mt-2 flex items-start gap-1.5 px-1 text-2xs leading-4"
      :class="privateMode ? 'text-warning-700 dark:text-warning-400' : 'text-surface-400 dark:text-surface-500'"
    >
      <Lock v-if="privateMode" class="mt-px size-3 shrink-0" />
      <Users v-else class="mt-px size-3 shrink-0" />
      <span>{{ privateMode ? t('dashboard.notes.privateHint') : t('dashboard.notes.teamHint') }}</span>
    </p>
  </div>
</template>
