<script setup lang="ts">
import {
  Send, Square, FileText, X, Brain, BookOpen,
  ChevronDown, Loader2, User2, Wrench, AlertCircle,
} from 'lucide-vue-next'
import MarkdownDescription from '~/components/MarkdownDescription.vue'
import { isDemoAccountEmail } from '~~/shared/demo-accounts'

definePageMeta({
  layout: 'dashboard',
  middleware: ['auth', 'require-org'],
  fullbleed: true,
})

const { t } = useI18n()

useSeoMeta({
  title: t('dashboard.chatbot.seoTitle'),
  robots: 'noindex, nofollow',
})

const { hasFeature } = usePlanFeature()
const entitled = computed(() => hasFeature('chatbot'))

const { data: session } = await authClient.useSession(useFetch)
const config = useRuntimeConfig()
const isDemoAccount = computed(() =>
  isDemoAccountEmail(session.value?.user?.email, config.public.liveDemoEmail as string))
const { openUpsell } = usePreviewReadOnly()
const DEMO_CHAT_MESSAGE = t('dashboard.chatbot.demoReadOnly')

// The server owns the allowance; this shared billing meter lets the composer
// warn before the last prompts/credits and become an upgrade path at the cap.
// Members can still read every existing conversation after the cap. Free uses
// an exact prompt count; paid credit usage remains percentage-only.
const {
  percentRemaining: chatbotPercentLeft,
  promptsRemaining: chatbotPromptsLeft,
  exhausted: chatbotQuotaExhausted,
  nearLimit: chatbotQuotaNearLimit,
  isFree: chatbotOnFreePlan,
  refresh: refreshChatbotQuota,
} = useChatbotQuota()
const localePath = useLocalePath()
// Free workspaces are pointed at the billing page, where the only upgrade path
// (a booked demo) lives; paid ones at their AI settings to connect a key.
const soloUpgradeTarget = computed(() => localePath('/dashboard/settings/billing'))

const {
  messages,
  pendingAttachments,
  scope,
  thinking,
  isStreaming,
  loadingConversation,
  error,
  sources,
  currentConversationId,
  send,
  abort,
  uploadFile,
  removeAttachment,
  loadAll,
  newConversation,
  openConversation,
  resetModelSelectionToDefault,
} = useChatbot()

const route = useRoute()
const router = useRouter()

// ── URL ↔ conversation id sync ──
// The route is /dashboard/chatbot or /dashboard/chatbot/:id. Whenever the URL
// changes (initial load, browser back/forward, sidebar click), reflect it in
// composable state. Whenever the active conversation changes (e.g. starting a
// new chat), reflect it in the URL so each chat has its own shareable link.
function routeId(): string | null {
  const raw = route.params.id
  const id = Array.isArray(raw) ? raw[0] : raw
  return id ? id : null
}

async function syncFromRoute() {
  const id = routeId()
  if (id) {
    if (currentConversationId.value !== id) {
      await openConversation(id)
    }
  }
  else if (currentConversationId.value !== null) {
    // URL has no id — clear the open conversation so the empty state shows.
    currentConversationId.value = null
    messages.value = []
    sources.value = []
    resetModelSelectionToDefault()
  }
}

watch(currentConversationId, (id) => {
  const current = routeId()
  if (id && current !== id) {
    void router.replace(`/dashboard/chatbot/${id}`)
  }
  else if (!id && current) {
    void router.replace('/dashboard/chatbot')
  }
})

watch(() => route.params.id, () => { void syncFromRoute() })

// ── Initial load ──
onMounted(async () => {
  await loadAll()
  await syncFromRoute()
})

// ── Jobs for the scope picker ──
const { data: jobsData } = await useFetch('/api/jobs', {
  key: 'chatbot-jobs',
  query: { limit: 100 },
  headers: useRequestHeaders(['cookie']),
})
const jobs = computed(() => (jobsData.value?.data ?? []) as Array<{ id: string; title: string; status: string }>)
const selectedJob = computed(() =>
  scope.value.kind === 'job' ? jobs.value.find((j) => j.id === scope.value.jobId) ?? null : null,
)

// General mode reads no hiring data, so the whole page reads differently in it:
// different icon, different empty state, different suggestions.
const isGeneralScope = computed(() => scope.value.kind === 'general')

// ── Composer ──
const draft = ref('')
const composerRef = useTemplateRef<HTMLTextAreaElement>('composer')
const fileInputRef = useTemplateRef<HTMLInputElement>('fileInput')

function autoResize() {
  const el = composerRef.value
  if (!el) return
  // On a phone the visual viewport is already halved by the keyboard, so cap
  // the box at a third of it rather than the desktop 240px.
  const cap = window.innerWidth < 640
    ? Math.max(96, Math.round(window.innerHeight * 0.3))
    : 240
  el.style.height = 'auto'
  el.style.height = `${Math.min(el.scrollHeight, cap)}px`
}
watch(draft, () => nextTick(autoResize))

function handleDemoChatAttempt(event?: Event): boolean {
  if (!isDemoAccount.value) return false

  event?.preventDefault()
  openUpsell(DEMO_CHAT_MESSAGE)
  return true
}

async function handleSubmit() {
  if (handleDemoChatAttempt()) return
  if (isStreaming.value || chatbotQuotaExhausted.value) return
  const content = draft.value
  draft.value = ''
  await nextTick(autoResize)
  // Consumed by the message watcher, which pins this prompt to the top.
  pinRequested.value = true
  try {
    await send(content)
  }
  finally {
    pinRequested.value = false
    // The usage ledger is persisted before the response stream closes, so this
    // sees the just-completed turn and swaps the composer at exactly the cap.
    await refreshChatbotQuota()
  }
}

function onKeyDown(e: KeyboardEvent) {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault()
    void handleSubmit()
  }
}

const uploading = ref(false)
async function handleFileChange(e: Event) {
  const input = e.target as HTMLInputElement
  const files = Array.from(input.files ?? [])
  input.value = ''
  if (!files.length) return
  uploading.value = true
  try {
    for (const f of files) await uploadFile(f)
  } finally {
    uploading.value = false
  }
}

// ── Conversation scrolling ──
// A sent prompt is pinned to the top of the viewport and the answer streams in
// underneath it, so the reader never has to chase the text downwards. That
// needs room below the last turn: `spacerHeight` is however much empty space
// the scroller is short of being able to put the prompt at the top, and it
// shrinks back to zero as the answer grows past a full screen.
const scrollerRef = useTemplateRef<HTMLElement>('scroller')
const messageListRef = useTemplateRef<HTMLElement>('messageList')
const pinnedMessageId = ref<string | null>(null)
const spacerHeight = ref(0)
const PIN_OFFSET = 12

function prefersReducedMotion() {
  return import.meta.client && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function scrollToBottom() {
  const el = scrollerRef.value
  if (!el) return
  el.scrollTop = el.scrollHeight
}

function pinnedElement() {
  const el = scrollerRef.value
  if (!el || !pinnedMessageId.value) return null
  return el.querySelector<HTMLElement>(`[data-message-id="${pinnedMessageId.value}"]`)
}

/** Scroll offset that puts the pinned prompt just under the top edge. */
function pinnedTargetTop(el: HTMLElement, pinned: HTMLElement) {
  const top = pinned.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop
  return Math.max(0, top - PIN_OFFSET)
}

function measureSpacer() {
  const el = scrollerRef.value
  const pinned = pinnedElement()
  if (!el || !pinned) {
    spacerHeight.value = 0
    return
  }
  // `scrollHeight` still contains the spacer we rendered last time, so take it
  // out before asking how much is missing.
  const contentHeight = el.scrollHeight - spacerHeight.value
  const next = Math.max(0, Math.round(pinnedTargetTop(el, pinned) + el.clientHeight - contentHeight))
  if (Math.abs(next - spacerHeight.value) > 1) spacerHeight.value = next
}

async function pinToTop() {
  measureSpacer()
  await nextTick()
  const el = scrollerRef.value
  const pinned = pinnedElement()
  if (!el || !pinned) return
  el.scrollTo({ top: pinnedTargetTop(el, pinned), behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
}

// `send()` appends the prompt and the assistant placeholder in the same tick, so
// the watcher cannot tell a sent turn from a conversation loaded wholesale off
// the server. The composer flags the send and the watcher consumes the flag.
const pinRequested = ref(false)

watch(() => messages.value.length, (length, previousLength) => {
  if (length <= previousLength) return
  const added = messages.value.slice(previousLength)
  const prompt = pinRequested.value ? [...added].reverse().find((m) => m.role === 'user') : undefined
  pinRequested.value = false
  if (prompt) {
    pinnedMessageId.value = prompt.id
    void nextTick(pinToTop)
    return
  }
  if (pinnedMessageId.value) nextTick(measureSpacer)
  else nextTick(scrollToBottom)
})

watch(currentConversationId, () => {
  pinRequested.value = false
  pinnedMessageId.value = null
  spacerHeight.value = 0
  nextTick(scrollToBottom)
})

// Streamed tokens mutate the last message in place, so the length watcher never
// sees them; the observer keeps the spacer honest while the answer grows.
let listObserver: ResizeObserver | null = null
onMounted(() => {
  if (typeof ResizeObserver === 'undefined') return
  listObserver = new ResizeObserver(() => measureSpacer())
  watch(messageListRef, (list, _prev, onCleanup) => {
    if (!list) return
    listObserver?.observe(list)
    onCleanup(() => listObserver?.unobserve(list))
  }, { immediate: true })
  window.addEventListener('resize', measureSpacer)
})
onBeforeUnmount(() => {
  listObserver?.disconnect()
  listObserver = null
  if (import.meta.client) window.removeEventListener('resize', measureSpacer)
})

// ── Suggestions for empty state ──
const suggestions = computed(() => {
  if (isGeneralScope.value) {
    return [
      t('dashboard.chatbot.suggestions.generalSummariseUrl'),
      t('dashboard.chatbot.suggestions.generalDraftEmail'),
      t('dashboard.chatbot.suggestions.generalExplain'),
      t('dashboard.chatbot.suggestions.generalResearch'),
    ]
  }
  if (selectedJob.value) {
    const jobTitle = selectedJob.value.title
    return [
      t('dashboard.chatbot.suggestions.topCandidates', { job: jobTitle }),
      t('dashboard.chatbot.suggestions.compareResumes', { job: jobTitle }),
      t('dashboard.chatbot.suggestions.stalled', { job: jobTitle }),
      t('dashboard.chatbot.suggestions.shortlist', { job: jobTitle }),
    ]
  }
  return [
    t('dashboard.chatbot.suggestions.strongestPool'),
    t('dashboard.chatbot.suggestions.stuckApplications'),
    t('dashboard.chatbot.suggestions.backendExperience'),
    t('dashboard.chatbot.suggestions.monthlySummary'),
  ]
})

function applySuggestion(s: string) {
  if (handleDemoChatAttempt()) return
  draft.value = s
  nextTick(() => composerRef.value?.focus())
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

function toolLabel(name: string) {
  return name.replace(/_/g, ' ')
}

function formatToolCallData(value: unknown) {
  if (value === undefined) return t('dashboard.chatbot.noData')
  if (typeof value === 'string') return value

  try {
    return JSON.stringify(value, null, 2) ?? String(value)
  }
  catch {
    return String(value)
  }
}

// ── Right-rail sources panel + Agent manager ──
const sourcesOpen = ref(false)
const agentsOpen = ref(false)

/** True from the `lg` breakpoint up, where both rails fit beside the chat. */
function hasRoomForRails() {
  return import.meta.client && window.matchMedia('(min-width: 1024px)').matches
}

// Auto-open sources panel the first time a citation arrives — but only where
// it is a column. Below `lg` it is an overlay, and covering the answer the
// citations belong to the moment they arrive is the opposite of helpful.
let sourcesAutoOpened = false
watch(() => sources.value.length, (n) => {
  if (n > 0 && !sourcesAutoOpened && hasRoomForRails()) {
    sourcesAutoOpened = true
    sourcesOpen.value = true
  }
})

// ── Conversation rail as an off-canvas drawer below `lg` ──
// It stays mounted at every width; `sidebarOpen` only drives the mobile slide.
const sidebarOpen = ref(false)

function onEscape(e: KeyboardEvent) {
  if (e.key !== 'Escape') return
  if (sidebarOpen.value) sidebarOpen.value = false
  else if (sourcesOpen.value && !hasRoomForRails()) sourcesOpen.value = false
}
onMounted(() => document.addEventListener('keydown', onEscape))
onUnmounted(() => document.removeEventListener('keydown', onEscape))

async function startNew() {
  await newConversation()
}

const { aiFeature } = useAiFeatures()
</script>

<template>
  <div v-if="!aiFeature('chatbot')" class="mx-auto max-w-2xl px-4 py-16">
    <AiFreeModeNotice feature="chatbot" />
  </div>
  <div v-else-if="!entitled" class="mx-auto max-w-2xl px-4 py-16">
    <FeatureLockCard
      feature="chatbot"
      :title="$t('dashboard.chatbot.unlockTitle')"
      description="Ask questions about your pipeline in plain language — compare candidates, summarise a role's applicants, and dig into any CV. Runs on Reqcore AI out of the box, or on your own API key."
    />
  </div>

  <div v-else class="relative flex h-full overflow-hidden bg-white dark:bg-surface-950">
    <!-- Left rail: folders + conversations. A drawer below `lg`. -->
    <ChatbotSidebar
      :open="sidebarOpen"
      @open-agents="agentsOpen = true; sidebarOpen = false"
      @close="sidebarOpen = false"
    />

    <!-- Scrim behind either drawer; both rails are columns from `lg` up. -->
    <Transition
      enter-active-class="transition-opacity duration-200"
      leave-active-class="transition-opacity duration-150"
      enter-from-class="opacity-0"
      leave-to-class="opacity-0"
    >
      <div
        v-if="sidebarOpen || sourcesOpen"
        class="absolute inset-0 z-30 bg-surface-900/40 lg:hidden"
        @click="sidebarOpen = false; sourcesOpen = false"
      />
    </Transition>

    <!-- Center: chat -->
    <main class="flex flex-1 min-w-0 flex-col">
      <h1 class="sr-only">{{ $t('dashboard.chatbot.title') }}</h1>

      <!-- Loading state when switching conversations -->
      <div
        v-if="loadingConversation"
        class="flex flex-1 items-center justify-center text-sm text-surface-500"
      >
        <Loader2 class="mr-2 size-4 animate-spin" />
        {{ $t('dashboard.chatbot.loading') }}
      </div>

      <!-- Conversation -->
      <div
        v-else
        ref="scroller"
        class="relative flex-1 min-h-0 overflow-y-auto"
      >
        <!-- Empty state -->
        <div v-if="messages.length === 0" class="mx-auto flex h-full max-w-3xl flex-col items-center justify-center px-4 py-8 text-center sm:px-6 sm:py-12">
          <h2 class="mt-5 text-lg font-semibold text-surface-900 dark:text-surface-100 sm:text-xl">
            {{ chatbotQuotaExhausted ? $t('dashboard.chatbot.conversationsStillHere') : $t('dashboard.chatbot.whatToFigureOut') }}
          </h2>
          <p v-if="chatbotQuotaExhausted" class="mt-2 max-w-md text-sm text-surface-500">
            {{ $t('dashboard.chatbot.quotaOpenPrevious') }}
            {{ chatbotOnFreePlan
              ? $t('dashboard.chatbot.quotaUpgradeSolo')
              : $t('dashboard.chatbot.quotaCreditsRenew') }}
          </p>
          <p v-else class="mt-2 max-w-md text-sm text-surface-500">
            {{ isGeneralScope ? $t('dashboard.chatbot.emptyPromptGeneral') : $t('dashboard.chatbot.emptyPrompt') }}
          </p>
          <div v-if="!chatbotQuotaExhausted" class="mt-8 grid w-full max-w-2xl grid-cols-1 gap-2 sm:grid-cols-2">
            <button
              v-for="s in suggestions"
              :key="s"
              class="card group px-4 py-3 text-left text-sm text-surface-700 dark:text-surface-300 hover:border-brand-300 dark:hover:border-brand-700 hover:bg-brand-50/40 dark:hover:bg-brand-950/30 transition-colors"
              @click="applySuggestion(s)"
            >
              <span class="line-clamp-2">{{ s }}</span>
            </button>
          </div>
        </div>

        <!-- Messages -->
        <div v-else ref="messageList" class="mx-auto max-w-3xl space-y-5 px-3 py-4 sm:space-y-6 sm:px-8 sm:py-6">
          <div
            v-for="m in messages"
            :key="m.id"
            :data-message-id="m.id"
            class="flex gap-2 sm:gap-3"
            :class="m.role === 'user' ? 'justify-end' : 'justify-start'"
          >
            <img
              v-if="m.role === 'assistant'"
              src="/eagle-mascot-logo-128.png"
              :alt="$t('dashboard.chatbot.title')"
              class="size-7 shrink-0 object-contain mt-1 sm:size-9 sm:mt-2"
            />

            <div class="min-w-0" :class="m.role === 'user' ? 'max-w-[88%] sm:max-w-[85%]' : 'max-w-[88%] flex-1 sm:max-w-[85%]'">
              <div
                v-if="m.role === 'user'"
                class="rounded-2xl rounded-br-sm bg-brand-600 px-4 py-2.5 text-sm text-white shadow-sm shadow-brand-600/20"
              >
                <div class="whitespace-pre-wrap break-words">{{ m.content }}</div>
                <div v-if="m.attachments?.length" class="mt-2 flex flex-wrap gap-1.5 border-t border-white/15 pt-2">
                  <span
                    v-for="a in m.attachments"
                    :key="a.id"
                    class="inline-flex items-center gap-1 rounded-md bg-white/10 px-2 py-0.5 text-xs"
                  >
                    <FileText class="size-3" />
                    {{ a.filename }}
                  </span>
                </div>
              </div>

              <div v-else class="space-y-2">
                <details
                  v-if="m.reasoning"
                  class="group rounded-lg border border-violet-200/60 dark:border-violet-800/60 bg-violet-50/50 dark:bg-violet-950/20 px-3 py-2 text-xs text-violet-700 dark:text-violet-300"
                >
                  <summary class="flex items-center gap-1.5 font-medium">
                    <Brain class="size-3.5" />
                    Thinking
                    <ChevronDown class="size-3 transition-transform group-open:rotate-180" />
                  </summary>
                  <div class="mt-2 whitespace-pre-wrap leading-relaxed opacity-90">
                    {{ m.reasoning }}
                  </div>
                </details>

                <details
                  v-if="m.toolCalls?.length"
                  class="group rounded-lg border border-surface-200 dark:border-surface-800 bg-surface-50/80 dark:bg-surface-800/40 text-xs"
                >
                  <summary class="flex select-none list-none items-center gap-2 px-3 py-1.5 text-surface-500 dark:text-surface-400 hover:text-surface-700 dark:hover:text-surface-200 transition-colors">
                    <Wrench class="size-3.5 shrink-0" />
                    <span class="flex-1 font-medium">
                      {{ m.toolCalls.length === 1 ? $t('dashboard.chatbot.oneToolCall') : `${m.toolCalls.length} tool calls` }}
                    </span>
                    <ChevronDown class="size-3 shrink-0 transition-transform group-open:rotate-180" />
                  </summary>
                  <div class="space-y-2 border-t border-surface-200 dark:border-surface-800 px-2 py-2">
                    <details
                      v-for="tc in m.toolCalls"
                      :key="tc.id"
                      class="group/call overflow-hidden rounded-md border border-surface-200/80 bg-white/70 dark:border-surface-700/80 dark:bg-surface-900/50"
                    >
                      <summary class="flex select-none list-none items-start gap-2 px-2 py-2">
                        <component
                          :is="tc.status === 'pending' ? Loader2 : tc.status === 'error' ? AlertCircle : Wrench"
                          class="mt-0.5 size-3.5 shrink-0"
                          :class="[
                            tc.status === 'pending' && 'animate-spin text-brand-500',
                            tc.status === 'success' && 'text-emerald-600 dark:text-emerald-400',
                            tc.status === 'error' && 'text-danger-500',
                          ]"
                        />
                        <div class="min-w-0 flex-1">
                          <div class="font-medium text-surface-700 dark:text-surface-200 capitalize">
                            {{ toolLabel(tc.name) }}
                          </div>
                          <div class="mt-0.5 text-3xs capitalize text-surface-400 dark:text-surface-500">
                            {{ tc.status }}
                          </div>
                        </div>
                        <ChevronDown class="mt-0.5 size-3 shrink-0 text-surface-400 transition-transform group-open/call:rotate-180" />
                      </summary>

                      <div class="space-y-2 border-t border-surface-200/80 px-2 py-2 dark:border-surface-700/80">
                        <div class="flex flex-wrap gap-x-3 gap-y-0.5 text-3xs text-surface-400 dark:text-surface-500">
                          <span>{{ $t('dashboard.chatbot.tool') }} <span class="font-mono">{{ tc.name }}</span></span>
                          <span class="break-all">{{ $t('dashboard.chatbot.callId') }} {{ tc.id }}</span>
                        </div>

                        <div>
                          <div class="mb-1 font-semibold uppercase tracking-wider text-surface-500 dark:text-surface-400">
                            {{ $t('dashboard.chatbot.arguments') }}
                          </div>
                          <pre class="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-md bg-surface-100 px-2.5 py-2 font-mono text-2xs leading-relaxed text-surface-700 select-text dark:bg-surface-950 dark:text-surface-300">{{ formatToolCallData(tc.input) }}</pre>
                        </div>

                        <div
                          v-if="tc.output !== undefined"
                        >
                          <div class="mb-1 font-semibold uppercase tracking-wider text-surface-500 dark:text-surface-400">
                            {{ tc.status === 'error' ? $t('dashboard.actions.error') : $t('dashboard.actions.result') }}
                          </div>
                          <pre
                            class="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-md px-2.5 py-2 font-mono text-2xs leading-relaxed select-text"
                            :class="tc.status === 'error'
                              ? 'bg-danger-50 text-danger-700 dark:bg-danger-950/30 dark:text-danger-300'
                              : 'bg-surface-100 text-surface-700 dark:bg-surface-950 dark:text-surface-300'"
                          >{{ formatToolCallData(tc.output) }}</pre>
                        </div>

                        <div v-else-if="tc.status === 'pending'" class="text-surface-500 dark:text-surface-400">
                          {{ $t('dashboard.chatbot.waitingForTool') }}
                        </div>
                      </div>
                    </details>
                  </div>
                </details>

                <div
                  v-if="m.content"
                  class="px-1 py-1 text-sm text-surface-800 dark:text-surface-200"
                >
                  <MarkdownDescription :value="m.content" dense />
                </div>
                <div
                  v-else-if="isStreaming && m.id === messages[messages.length - 1]?.id"
                  class="inline-flex items-center gap-2 px-1 py-3 text-sm text-surface-500"
                >
                  <span class="flex gap-1">
                    <span class="size-1.5 animate-bounce rounded-full bg-brand-500" style="animation-delay: 0ms" />
                    <span class="size-1.5 animate-bounce rounded-full bg-brand-500" style="animation-delay: 150ms" />
                    <span class="size-1.5 animate-bounce rounded-full bg-brand-500" style="animation-delay: 300ms" />
                  </span>
                  {{ $t('dashboard.chatbot.thinkingEllipsis') }}
                </div>

                <!-- Inline source citations on assistant message -->
                <div
                  v-if="m.sources?.length"
                  class="mt-2 flex flex-wrap gap-1.5 border-t border-surface-100 dark:border-surface-800 pt-2"
                >
                  <span class="inline-flex items-center gap-1 text-2xs font-semibold uppercase tracking-wider text-surface-500">
                    <BookOpen class="size-3" />
                    {{ $t('dashboard.chatbot.sources') }}
                  </span>
                  <span
                    v-for="s in m.sources"
                    :key="s.id"
                    class="inline-flex max-w-[min(200px,calc(100vw-6rem))] items-center gap-1 rounded-full border border-surface-200 dark:border-surface-700 bg-surface-50 dark:bg-surface-900 px-2 py-0.5 text-2xs text-surface-700 dark:text-surface-300"
                    :title="`${s.kind}: ${s.label}`"
                  >
                    <span class="truncate">{{ s.label }}</span>
                  </span>
                </div>
              </div>
            </div>

            <div
              v-if="m.role === 'user'"
              class="hidden size-8 shrink-0 items-center justify-center rounded-lg bg-surface-200 dark:bg-surface-800 text-surface-700 dark:text-surface-300 sm:flex"
            >
              <User2 class="size-4" />
            </div>
          </div>
        </div>

        <!-- Room for the pinned prompt to reach the top; sits outside the list
             so resizing it does not re-trigger the list observer. -->
        <div
          v-if="messages.length > 0 && spacerHeight > 0"
          aria-hidden="true"
          :style="{ height: `${spacerHeight}px` }"
        />
      </div>

      <!-- Composer / free-plan quota upsell -->
      <div class="border-t border-surface-200 dark:border-surface-800 px-3 py-2.5 sm:px-6 sm:py-3">
        <div class="mx-auto w-full max-w-3xl">
          <ChatbotQuotaUpsellCard
            v-if="chatbotQuotaExhausted"
            :on-free-plan="chatbotOnFreePlan"
          />

          <template v-else>
            <div
              v-if="chatbotQuotaNearLimit"
              role="status"
              class="mb-2 flex flex-col gap-2 rounded-xl border border-amber-200 bg-amber-50/80 px-3.5 py-2.5 text-xs text-amber-900 sm:flex-row sm:items-center sm:justify-between dark:border-amber-900/70 dark:bg-amber-950/30 dark:text-amber-200"
            >
              <p class="flex items-center gap-2">
                <AlertCircle class="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <span>
                  <strong>{{ chatbotOnFreePlan
                    ? $t('dashboard.chatbot.promptsLeft', { count: chatbotPromptsLeft })
                    : $t('dashboard.chatbot.creditsLeft', { percent: chatbotPercentLeft }) }}</strong>
                  {{ chatbotOnFreePlan
                    ? $t('dashboard.chatbot.upgradeToKeepChatting')
                    : $t('dashboard.chatbot.creditsRenewHint') }}
                </span>
              </p>
              <NuxtLink
                :to="chatbotOnFreePlan ? soloUpgradeTarget : localePath('/dashboard/settings/ai')"
                class="shrink-0 font-semibold text-amber-800 underline decoration-amber-400/70 underline-offset-2 hover:text-amber-950 dark:text-amber-200 dark:hover:text-white"
              >
                {{ chatbotOnFreePlan ? $t('dashboard.chatbot.upgradeSolo') : $t('dashboard.chatbot.connectKey') }}
              </NuxtLink>
            </div>

            <div
              class="rounded-3xl border border-surface-200/80 dark:border-surface-800/80 bg-white dark:bg-surface-900 shadow-sm focus-within:border-brand-400 dark:focus-within:border-brand-600 focus-within:ring-2 focus-within:ring-brand-500/10 transition-all"
            >
              <div
                v-if="pendingAttachments.length > 0"
                class="flex flex-wrap gap-1.5 border-b border-surface-100 dark:border-surface-800 px-3 py-2 sm:px-4"
              >
                <div
                  v-for="a in pendingAttachments"
                  :key="a.id"
                  class="group inline-flex items-center gap-1.5 rounded-lg border border-surface-200 dark:border-surface-700 bg-surface-50 dark:bg-surface-800 px-2 py-1 text-xs"
                >
                  <FileText class="size-3.5 text-brand-500" />
                  <span class="max-w-[120px] truncate font-medium sm:max-w-[160px]">{{ a.filename }}</span>
                  <span class="text-surface-400">{{ formatBytes(a.sizeBytes) }}</span>
                  <button
                    class="ml-1 inline-flex items-center justify-center rounded p-0.5 text-surface-400 hover:bg-surface-200 dark:hover:bg-surface-700 hover:text-danger-500 transition-colors border-0 bg-transparent"
                    :aria-label="$t('dashboard.chatbot.removeAttachment', { name: a.filename })"
                    @click="removeAttachment(a.id)"
                  >
                    <X class="size-3" />
                  </button>
                </div>
              </div>

              <input
                ref="fileInput"
                type="file"
                accept=".pdf,.doc,.docx,.txt,.md,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
                multiple
                class="hidden"
                @change="handleFileChange"
              />

              <!-- One line: everything but the model and send lives behind the "+". -->
              <div class="flex items-end gap-1 px-1.5 py-1.5 sm:gap-1.5 sm:px-2">
                <ChatbotComposerMenu
                  :jobs="jobs"
                  :sources-count="sources.length"
                  :sources-open="sourcesOpen"
                  :uploading="uploading"
                  @attach="fileInputRef?.click()"
                  @manage-agents="agentsOpen = true"
                  @open-sidebar="sidebarOpen = true"
                  @toggle-sources="sourcesOpen = !sourcesOpen"
                />

                <textarea
                  ref="composer"
                  v-model="draft"
                  rows="1"
                  :placeholder="$t('dashboard.chatbot.phAsk')"
                  class="block min-w-0 flex-1 resize-none border-0 bg-transparent px-1 py-2 text-base text-surface-900 dark:text-surface-100 placeholder:text-surface-400 focus:outline-none focus:ring-0 sm:text-sm"
                  @beforeinput="handleDemoChatAttempt"
                  @keydown="onKeyDown"
                />

                <ChatbotModelPicker variant="bare" @manage="navigateTo('/dashboard/settings/ai')" />

                <button
                  v-if="isStreaming"
                  class="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-surface-900 dark:bg-surface-100 text-white dark:text-surface-900 hover:opacity-90 transition-opacity border-0"
                  :title="$t('dashboard.chatbot.stop')"
                  :aria-label="$t('dashboard.chatbot.stop')"
                  @click="abort"
                >
                  <Square class="size-3.5 fill-current" />
                </button>
                <button
                  v-else
                  class="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-brand-600 text-white shadow-sm shadow-brand-600/30 hover:bg-brand-700 transition-colors border-0 disabled:opacity-40"
                  :title="$t('dashboard.chatbot.send')"
                  :aria-label="$t('dashboard.chatbot.send')"
                  :disabled="!draft.trim() && pendingAttachments.length === 0"
                  @click="handleSubmit"
                >
                  <Send class="size-4" />
                </button>
              </div>
            </div>

            <p
              v-if="error"
              class="mt-2 flex items-center gap-1.5 text-xs text-danger-600"
            >
              <AlertCircle class="size-3.5" />
              {{ error }}
            </p>
            <p v-else class="mt-2 text-center text-2xs text-surface-400">
              {{ $t('dashboard.chatbot.disclaimer') }}
            </p>
          </template>
        </div>
      </div>
    </main>

    <!-- Right rail: sources -->
    <ChatbotSourcesPanel :open="sourcesOpen" @close="sourcesOpen = false" />

    <!-- Agent manager modal -->
    <ChatbotAgentManagerModal :open="agentsOpen" @close="agentsOpen = false" />
  </div>
</template>
