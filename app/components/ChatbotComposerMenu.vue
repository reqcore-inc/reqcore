<script setup lang="ts">
/**
 * ChatbotComposerMenu
 *
 * The "+" at the left of the composer pill. Everything that used to sit on its
 * own toolbar row — agent, context scope, extended thinking, the sources rail,
 * attachments, the mobile conversation drawer — lives in here so the input
 * itself is a single line.
 *
 * The pickers are panels swapped in place (root → agents → scope) rather than
 * nested dropdowns: the menu already opens upward against the composer, so a
 * second layer above it would have nowhere to go on a short viewport.
 */
import {
  Plus, Paperclip, Sparkles, Star, Check, ChevronRight, ChevronLeft, Brain,
  Globe, Compass, Briefcase, BookOpen, MessagesSquare, Loader2,
} from 'lucide-vue-next'
import type { ChatbotScopeKind } from '~~/shared/chatbot'

const props = defineProps<{
  jobs: Array<{ id: string, title: string, status: string }>
  sourcesCount: number
  sourcesOpen: boolean
  uploading: boolean
}>()

const emit = defineEmits<{
  attach: []
  manageAgents: []
  openSidebar: []
  toggleSources: []
}>()

const { t } = useI18n()
const { agents, selectedAgentId, scope, thinking } = useChatbot()

type View = 'root' | 'agents' | 'scope'
const open = ref(false)
const view = ref<View>('root')
const root = useTemplateRef<HTMLDivElement>('root')

function toggle() {
  view.value = 'root'
  open.value = !open.value
}

function close() {
  open.value = false
  view.value = 'root'
}

// ── Agent ──
const selectedAgent = computed(() => agents.value.find(a => a.id === selectedAgentId.value) ?? null)
const agentLabel = computed(() =>
  selectedAgent.value?.name ?? t('dashboard.chatbotAgentPicker.defaultAssistant'))

function pickAgent(id: string | null) {
  selectedAgentId.value = id
  close()
}

// ── Context scope ──
const selectedJob = computed(() =>
  scope.value.kind === 'job' ? props.jobs.find(j => j.id === scope.value.jobId) ?? null : null,
)

const scopeIcon = computed(() => {
  if (scope.value.kind === 'job') return Briefcase
  if (scope.value.kind === 'general') return Compass
  return Globe
})

const scopeLabel = computed(() => {
  if (scope.value.kind === 'job') return selectedJob.value?.title ?? t('dashboard.chatbot.selectJob')
  if (scope.value.kind === 'general') return t('dashboard.chatbot.general')
  return t('dashboard.chatbot.wholeOrg')
})

function selectScope(kind: ChatbotScopeKind, jobId?: string) {
  scope.value = kind === 'job' ? { kind, jobId } : { kind }
  close()
}

/**
 * Outside-click, checked in the *capture* phase.
 *
 * Bubbling is too late: Vue flushes the render between the button's own
 * handler and this one, so a click that swaps the panel (root → agents) has
 * already removed its own button from the DOM, `root.contains(target)` is
 * false, and the menu closes instead of navigating.
 */
function onWindowClick(e: MouseEvent) {
  if (!root.value) return
  if (!root.value.contains(e.target as Node)) close()
}

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape' && open.value) close()
}

onMounted(() => {
  window.addEventListener('click', onWindowClick, true)
  window.addEventListener('keydown', onKeydown)
})
onUnmounted(() => {
  window.removeEventListener('click', onWindowClick, true)
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <div ref="root" class="relative shrink-0">
    <button
      type="button"
      class="inline-flex size-9 items-center justify-center rounded-full border-0 bg-transparent text-surface-500 transition-colors hover:bg-surface-100 hover:text-brand-600 dark:hover:bg-surface-800 dark:hover:text-brand-400"
      :class="open ? 'bg-surface-100 text-brand-600 dark:bg-surface-800 dark:text-brand-400' : ''"
      :title="$t('dashboard.chatbot.moreOptions')"
      :aria-label="$t('dashboard.chatbot.moreOptions')"
      :aria-expanded="open"
      aria-haspopup="menu"
      @click="toggle"
    >
      <Loader2 v-if="uploading" class="size-5 animate-spin" />
      <Plus v-else class="size-5 transition-transform" :class="open ? 'rotate-45' : ''" />
    </button>

    <Transition
      enter-active-class="transition duration-150 ease-out"
      enter-from-class="opacity-0 scale-95 translate-y-1"
      enter-to-class="opacity-100 scale-100 translate-y-0"
      leave-active-class="transition duration-100 ease-in"
      leave-from-class="opacity-100 scale-100 translate-y-0"
      leave-to-class="opacity-0 scale-95 translate-y-1"
    >
      <div
        v-if="open"
        class="absolute bottom-full left-0 z-40 mb-2 w-72 max-w-[calc(100vw-2rem)] origin-bottom-left overflow-hidden rounded-2xl border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 shadow-xl"
      >
        <!-- Root -->
        <div v-if="view === 'root'" class="py-1">
          <button
            type="button"
            class="flex w-full items-center gap-3 border-0 bg-transparent px-3 py-2.5 text-left transition-colors hover:bg-surface-100 dark:hover:bg-surface-800 disabled:opacity-50"
            :disabled="uploading"
            @click="close(); emit('attach')"
          >
            <Paperclip class="size-4 shrink-0 text-surface-400" />
            <span class="flex-1 text-sm text-surface-800 dark:text-surface-100">
              {{ $t('dashboard.chatbot.attachFile') }}
            </span>
          </button>

          <button
            type="button"
            class="flex w-full items-center gap-3 border-0 bg-transparent px-3 py-2.5 text-left transition-colors hover:bg-surface-100 dark:hover:bg-surface-800"
            @click="view = 'agents'"
          >
            <Sparkles class="size-4 shrink-0 text-brand-500" />
            <span class="flex-1 text-sm text-surface-800 dark:text-surface-100">
              {{ $t('dashboard.chatbot.agent') }}
            </span>
            <span class="max-w-[110px] truncate text-xs text-surface-500">{{ agentLabel }}</span>
            <ChevronRight class="size-4 shrink-0 text-surface-400" />
          </button>

          <button
            type="button"
            class="flex w-full items-center gap-3 border-0 bg-transparent px-3 py-2.5 text-left transition-colors hover:bg-surface-100 dark:hover:bg-surface-800"
            @click="view = 'scope'"
          >
            <component :is="scopeIcon" class="size-4 shrink-0 text-brand-500" />
            <span class="flex-1 text-sm text-surface-800 dark:text-surface-100">
              {{ $t('dashboard.chatbot.contextScope') }}
            </span>
            <span class="max-w-[110px] truncate text-xs text-surface-500">{{ scopeLabel }}</span>
            <ChevronRight class="size-4 shrink-0 text-surface-400" />
          </button>

          <div class="my-1 border-t border-surface-100 dark:border-surface-800" />

          <!-- Extended thinking: a switch, so the menu can stay open for it. -->
          <button
            type="button"
            class="flex w-full items-center gap-3 border-0 bg-transparent px-3 py-2.5 text-left transition-colors hover:bg-surface-100 dark:hover:bg-surface-800"
            role="switch"
            :aria-checked="thinking"
            @click="thinking = !thinking"
          >
            <Brain class="size-4 shrink-0" :class="thinking ? 'text-violet-500' : 'text-surface-400'" />
            <span class="flex-1 text-sm text-surface-800 dark:text-surface-100">
              {{ $t('dashboard.chatbot.thinking') }}
            </span>
            <span
              class="relative h-5 w-9 shrink-0 rounded-full transition-colors"
              :class="thinking ? 'bg-violet-500' : 'bg-surface-200 dark:bg-surface-700'"
            >
              <span
                class="absolute top-0.5 size-4 rounded-full bg-white shadow-sm transition-all"
                :class="thinking ? 'left-[1.125rem]' : 'left-0.5'"
              />
            </span>
          </button>

          <button
            type="button"
            class="flex w-full items-center gap-3 border-0 bg-transparent px-3 py-2.5 text-left transition-colors hover:bg-surface-100 dark:hover:bg-surface-800"
            @click="close(); emit('toggleSources')"
          >
            <BookOpen class="size-4 shrink-0 text-surface-400" />
            <span class="flex-1 text-sm text-surface-800 dark:text-surface-100">
              {{ sourcesOpen ? $t('dashboard.chatbot.hideSources') : $t('dashboard.chatbot.showSources') }}
            </span>
            <span
              v-if="sourcesCount > 0"
              class="shrink-0 rounded-full bg-brand-600 px-1.5 text-3xs font-semibold leading-4 text-white"
            >{{ Math.min(sourcesCount, 99) }}</span>
          </button>

          <!-- The rail is a permanent column from `lg` up, so this is phone-only. -->
          <button
            type="button"
            class="flex w-full items-center gap-3 border-0 bg-transparent px-3 py-2.5 text-left transition-colors hover:bg-surface-100 dark:hover:bg-surface-800 lg:hidden"
            @click="close(); emit('openSidebar')"
          >
            <MessagesSquare class="size-4 shrink-0 text-surface-400" />
            <span class="flex-1 text-sm text-surface-800 dark:text-surface-100">
              {{ $t('dashboard.chatbotSidebar.showSidebar') }}
            </span>
          </button>
        </div>

        <!-- Agents -->
        <div v-else-if="view === 'agents'">
          <button
            type="button"
            class="flex w-full items-center gap-2 border-0 border-b border-surface-100 dark:border-surface-800 bg-transparent px-3 py-2.5 text-left transition-colors hover:bg-surface-50 dark:hover:bg-surface-800/60"
            @click="view = 'root'"
          >
            <ChevronLeft class="size-4 text-surface-400" />
            <span class="text-2xs font-semibold uppercase tracking-wider text-surface-500">
              {{ $t('dashboard.chatbot.agent') }}
            </span>
          </button>

          <div class="max-h-72 overflow-y-auto py-1">
            <button
              type="button"
              class="flex w-full items-start gap-2 border-0 bg-transparent px-3 py-2 text-left transition-colors hover:bg-brand-50 dark:hover:bg-brand-950/30"
              @click="pickAgent(null)"
            >
              <Check
                class="mt-0.5 size-3.5 shrink-0"
                :class="selectedAgentId === null ? 'text-brand-500' : 'invisible'"
              />
              <div class="min-w-0 flex-1">
                <div class="text-sm font-medium text-surface-800 dark:text-surface-100">
                  {{ $t('dashboard.chatbotAgentPicker.defaultAssistant') }}
                </div>
                <div class="text-2xs text-surface-500">
                  {{ $t('dashboard.chatbotAgentPicker.noSystemPrompt') }}
                </div>
              </div>
            </button>

            <button
              v-for="a in agents"
              :key="a.id"
              type="button"
              class="flex w-full items-start gap-2 border-0 bg-transparent px-3 py-2 text-left transition-colors hover:bg-brand-50 dark:hover:bg-brand-950/30"
              @click="pickAgent(a.id)"
            >
              <Check
                class="mt-0.5 size-3.5 shrink-0"
                :class="selectedAgentId === a.id ? 'text-brand-500' : 'invisible'"
              />
              <div class="min-w-0 flex-1">
                <div class="flex items-center gap-1">
                  <span class="truncate text-sm font-medium text-surface-800 dark:text-surface-100">{{ a.name }}</span>
                  <Star v-if="a.isDefault" class="size-3 shrink-0 text-warning-500" />
                </div>
                <div v-if="a.description" class="truncate text-2xs text-surface-500">{{ a.description }}</div>
              </div>
            </button>
          </div>

          <button
            type="button"
            class="flex w-full items-center gap-2 border-0 border-t border-surface-100 dark:border-surface-800 bg-transparent px-3 py-2.5 text-left text-sm text-brand-700 dark:text-brand-300 transition-colors hover:bg-brand-50 dark:hover:bg-brand-950/30"
            @click="close(); emit('manageAgents')"
          >
            <Sparkles class="size-3.5" />
            {{ $t('dashboard.chatbotAgentPicker.manageAgents') }}
          </button>
        </div>

        <!-- Context scope -->
        <div v-else>
          <button
            type="button"
            class="flex w-full items-center gap-2 border-0 border-b border-surface-100 dark:border-surface-800 bg-transparent px-3 py-2.5 text-left transition-colors hover:bg-surface-50 dark:hover:bg-surface-800/60"
            @click="view = 'root'"
          >
            <ChevronLeft class="size-4 text-surface-400" />
            <span class="text-2xs font-semibold uppercase tracking-wider text-surface-500">
              {{ $t('dashboard.chatbot.contextScope') }}
            </span>
          </button>

          <button
            type="button"
            class="flex w-full items-start gap-3 border-0 bg-transparent px-3 py-2.5 text-left transition-colors hover:bg-brand-50 dark:hover:bg-brand-950/30"
            @click="selectScope('organization')"
          >
            <Globe class="mt-0.5 size-4 text-brand-500" />
            <div class="flex-1">
              <div class="text-sm font-medium text-surface-900 dark:text-surface-100">{{ $t('dashboard.chatbot.wholeOrg') }}</div>
              <div class="text-xs text-surface-500">{{ $t('dashboard.chatbot.wholeOrgHint') }}</div>
            </div>
            <Check v-if="scope.kind === 'organization'" class="size-4 text-brand-500" />
          </button>
          <button
            type="button"
            class="flex w-full items-start gap-3 border-0 bg-transparent px-3 py-2.5 text-left transition-colors hover:bg-brand-50 dark:hover:bg-brand-950/30"
            @click="selectScope('general')"
          >
            <Compass class="mt-0.5 size-4 text-brand-500" />
            <div class="flex-1">
              <div class="text-sm font-medium text-surface-900 dark:text-surface-100">{{ $t('dashboard.chatbot.general') }}</div>
              <div class="text-xs text-surface-500">{{ $t('dashboard.chatbot.generalHint') }}</div>
            </div>
            <Check v-if="scope.kind === 'general'" class="size-4 text-brand-500" />
          </button>

          <div class="max-h-64 overflow-y-auto border-t border-surface-100 dark:border-surface-800 py-1">
            <p v-if="jobs.length === 0" class="px-4 py-3 text-xs text-surface-500">
              {{ $t('dashboard.chatbot.noJobs') }}
            </p>
            <button
              v-for="j in jobs"
              :key="j.id"
              type="button"
              class="flex w-full items-start gap-3 border-0 bg-transparent px-3 py-2 text-left transition-colors hover:bg-brand-50 dark:hover:bg-brand-950/30"
              @click="selectScope('job', j.id)"
            >
              <Briefcase class="mt-0.5 size-4 text-surface-400" />
              <div class="min-w-0 flex-1">
                <div class="truncate text-sm text-surface-900 dark:text-surface-100">{{ j.title }}</div>
                <div class="text-xs capitalize text-surface-500">{{ j.status }}</div>
              </div>
              <Check v-if="scope.kind === 'job' && scope.jobId === j.id" class="size-4 text-brand-500" />
            </button>
          </div>
        </div>
      </div>
    </Transition>
  </div>
</template>
