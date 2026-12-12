<script setup lang="ts">
import { ArrowRight, Loader2, Mail, X, XCircle } from 'lucide-vue-next'
import { stageClasses, type PipelineStage } from '~~/shared/pipeline-stages'
import { BULK_EMAIL_MAX_RECIPIENTS } from '~~/shared/bulk-actions'

/** Grant wording in a grants workspace; recruiting copy otherwise. */
const { tw } = useAwardTerms()

/**
 * The action bar that appears over the applications table once rows are
 * selected: move the selection into a stage, reject it, or write to it.
 *
 * Floats above the table rather than replacing the toolbar so the filters that
 * produced the selection stay visible and reachable — a recruiter narrows to a
 * stage, selects, acts, and narrows again without the controls moving.
 */
const props = defineProps<{
  selectedCount: number
  /** The stages the current scope's pipeline offers, in pipeline order. */
  stages: PipelineStage[]
  /** A move or send is in flight. */
  busy?: boolean
  /** Whether this organization's plan includes candidate messaging. */
  canEmail?: boolean
}>()

const emit = defineEmits<{
  move: [stage: PipelineStage]
  email: []
  clear: []
}>()

const menuOpen = ref(false)
const menuRef = ref<HTMLElement | null>(null)

function handleClickOutside(e: MouseEvent) {
  if (menuRef.value && !menuRef.value.contains(e.target as Node)) menuOpen.value = false
}

watch(menuOpen, (open) => {
  if (open) document.addEventListener('click', handleClickOutside)
  else document.removeEventListener('click', handleClickOutside)
})

onUnmounted(() => document.removeEventListener('click', handleClickOutside))

// Rejection is the move a recruiter makes most often and the one worth a button
// of its own. The fixed `rejected` stage is used when it is part of this
// pipeline; an organization that added its own rejection stages still gets the
// first of them rather than losing the shortcut.
const rejectStage = computed(() =>
  props.stages.find(stage => stage.key === 'rejected')
  ?? props.stages.find(stage => stage.category === 'rejected'),
)

/** Stages other than the one the Reject button already covers. */
const moveStages = computed(() => props.stages.filter(stage => stage.key !== rejectStage.value?.key))

const overEmailLimit = computed(() => props.selectedCount > BULK_EMAIL_MAX_RECIPIENTS)

function chooseStage(stage: PipelineStage) {
  menuOpen.value = false
  emit('move', stage)
}
</script>

<template>
  <div class="pointer-events-none absolute inset-x-0 bottom-14 z-30 flex justify-center px-4">
    <div
      class="pointer-events-auto flex flex-wrap items-center gap-2 rounded-xl border border-surface-200 bg-white/95 px-3 py-2 shadow-lg shadow-surface-900/10 backdrop-blur dark:border-surface-700 dark:bg-surface-900/95 dark:shadow-black/40"
      role="region"
      :aria-label="$t('dashboard.applications.bulk.regionLabel')"
    >
      <span class="px-1 text-sm font-semibold tabular-nums text-surface-900 dark:text-surface-100">
        {{ $t('dashboard.applications.bulk.selected', { n: selectedCount }, selectedCount) }}
      </span>

      <span class="h-5 w-px bg-surface-200 dark:bg-surface-700" />

      <!-- Move to stage -->
      <div ref="menuRef" class="relative">
        <button
          type="button"
          class="inline-flex items-center gap-1.5 rounded-lg border border-surface-200 bg-white px-3 py-1.5 text-sm font-medium text-surface-700 transition-colors hover:bg-surface-50 disabled:opacity-50 dark:border-surface-700 dark:bg-surface-900 dark:text-surface-200 dark:hover:bg-surface-800"
          :disabled="busy || moveStages.length === 0"
          :aria-expanded="menuOpen"
          aria-haspopup="menu"
          @click.stop="menuOpen = !menuOpen"
        >
          <ArrowRight class="size-4" />
          {{ $t('dashboard.applications.bulk.moveTo') }}
        </button>

        <div
          v-if="menuOpen"
          class="absolute bottom-full left-0 z-50 mb-1 max-h-72 w-56 overflow-y-auto rounded-lg border border-surface-200 bg-white py-1 shadow-lg dark:border-surface-700 dark:bg-surface-900"
          role="menu"
        >
          <button
            v-for="stage in moveStages"
            :key="stage.key"
            type="button"
            role="menuitem"
            class="flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-sm text-surface-700 transition-colors hover:bg-surface-50 dark:text-surface-300 dark:hover:bg-surface-800"
            @click="chooseStage(stage)"
          >
            <span class="size-2 shrink-0 rounded-full" :class="stageClasses(stage).dot" />
            <span class="truncate">{{ stage.name }}</span>
          </button>
        </div>
      </div>

      <!-- Reject -->
      <button
        v-if="rejectStage"
        type="button"
        class="inline-flex items-center gap-1.5 rounded-lg border border-danger-200 bg-danger-50 px-3 py-1.5 text-sm font-medium text-danger-700 transition-colors hover:bg-danger-100 disabled:opacity-50 dark:border-danger-800/60 dark:bg-danger-950/40 dark:text-danger-300 dark:hover:bg-danger-950/70"
        :disabled="busy"
        @click="emit('move', rejectStage)"
      >
        <XCircle class="size-4" />
        {{ rejectStage.name }}
      </button>

      <!-- Email -->
      <button
        v-if="canEmail"
        type="button"
        class="inline-flex items-center gap-1.5 rounded-lg border border-surface-200 bg-white px-3 py-1.5 text-sm font-medium text-surface-700 transition-colors hover:bg-surface-50 disabled:opacity-50 dark:border-surface-700 dark:bg-surface-900 dark:text-surface-200 dark:hover:bg-surface-800"
        :disabled="busy || overEmailLimit"
        :title="overEmailLimit ? tw('dashboard.applications.bulk.emailLimit', { n: BULK_EMAIL_MAX_RECIPIENTS }) : undefined"
        @click="emit('email')"
      >
        <Mail class="size-4" />
        {{ $t('dashboard.applications.bulk.email') }}
      </button>

      <Loader2 v-if="busy" class="size-4 animate-spin text-surface-400" />

      <span class="h-5 w-px bg-surface-200 dark:bg-surface-700" />

      <button
        type="button"
        class="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-sm text-surface-500 transition-colors hover:text-surface-800 dark:text-surface-400 dark:hover:text-surface-200"
        @click="emit('clear')"
      >
        <X class="size-4" />
        {{ $t('dashboard.applications.bulk.clear') }}
      </button>
    </div>
  </div>
</template>
