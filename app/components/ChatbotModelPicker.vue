<script setup lang="ts">
/**
 * ChatbotModelPicker
 *
 * Chooses what powers the next message, from one menu with three parts:
 *
 *   - a **search field**, because the catalogue is long enough that scanning it
 *     costs more than typing three letters;
 *   - a **vendor rail** down the left edge, which filters the list to one lab
 *     (plus "all" at the top and the org's own keys at the bottom);
 *   - the **list itself** — one row per model: lab mark, name, and the two
 *     numbers a buyer actually decides on (intelligence, credit multiplier).
 *
 * Two sources share the list because they answer the same question ("which
 * brain?"):
 *
 *   - **Reqcore AI** — the vetted catalogue (`shared/chatbot-models.ts`). These
 *     run on the platform key and spend the org's assistant credits, so each
 *     carries its credit multiplier.
 *   - **Your own keys** — the org's BYOK configs, billed by their provider, not
 *     in credits. They bring their own model id, so no multiplier applies.
 *
 * Navigation is ↑/↓ plus Enter rather than Ctrl+1…9: a browser tab owns
 * Ctrl+number and will not give it up, so a numbered shortcut here would print
 * a promise the page cannot keep.
 *
 * Multipliers are relative to the default model and shown as "about N×": the
 * real charge is metered from the turn's own tokens (see `creditMultiplier`).
 * Intelligence rescales the top 20% of the supplied LM Arena text leader's
 * score onto 0–100. It is a relative benchmark indicator, not a claim that
 * general intelligence can be measured as an absolute percentage.
 */
import {
  AlertTriangle,
  Brain,
  Check,
  ChevronRight,
  ChevronUp,
  KeyRound,
  LockKeyhole,
  Search,
  Settings,
  Sparkles,
  Star,
} from 'lucide-vue-next'
import { PLATFORM_ENGINE_ID } from '~~/shared/chatbot'
import {
  CHATBOT_MODEL_TIER_LABELS,
  CHATBOT_MODEL_VENDOR_LABELS,
  DEFAULT_CHATBOT_MODEL_ID,
  FREE_PLAN_CHATBOT_MODEL_ID,
  chatbotModelChoices,
  type ChatbotModelChoice,
  type ChatbotModelVendor,
} from '~~/shared/chatbot-models'
import type { ChatbotAiConfigSummary } from '~/composables/useChatbot'

const { t } = useI18n()

const {
  aiConfigs,
  selectedAiConfigId,
  selectedModel,
  selectedModelChoice,
  defaultModel,
  setDefaultModel,
  platformAiConfig,
  platformEngineActive,
  currentConversationId,
  updateConversation,
} = useChatbot()
const emit = defineEmits<{ manage: [] }>()

/**
 * `bare` drops the chip border so the picker can sit inside the composer pill
 * as plain text next to the send button; the menu then hangs from the right
 * edge, because that is the edge it is anchored to.
 */
defineProps<{ variant?: 'chip' | 'bare' }>()
const { isFree } = useChatbotQuota()
const { hasFeature } = usePlanFeature()

/**
 * Choosing the model is a Team entitlement. Below it the org still gets the
 * assistant — on a model chosen for it: the cheap one on Free, whose lifetime
 * prompt allowance is priced around it, and the platform default on Start, which
 * pays for unlimited prompts. Mirrors chatbotPlanRestrictions on the server.
 */
const modelChoiceLocked = computed(() => !hasFeature('assistantModelChoice'))
const pinnedModelId = computed(() => (isFree.value ? FREE_PLAN_CHATBOT_MODEL_ID : DEFAULT_CHATBOT_MODEL_ID))
function isModelLocked(id: string): boolean {
  return modelChoiceLocked.value && id !== pinnedModelId.value
}

const open = ref(false)
const root = useTemplateRef<HTMLDivElement>('root')
const searchInput = useTemplateRef<HTMLInputElement>('searchInput')
const query = ref('')

const selectedConfig = computed(() =>
  aiConfigs.value.find((c) => c.id === selectedAiConfigId.value) ?? null,
)
const defaultChatbotConfig = computed(() => aiConfigs.value.find((c) => c.isDefaultChatbot) ?? null)

/** Catalogue models are only offered when the platform engine is usable at all. */
const platformAvailable = computed(() =>
  Boolean(platformAiConfig.value) && platformAiConfig.value?.isEnabled !== false,
)

/**
 * A BYOK config's provider mapped onto a catalogue vendor, so the org's own
 * OpenAI key shows the same mark as the platform's OpenAI models. Returns null
 * for providers with no lab of their own (`openrouter`, custom endpoints) —
 * those keep the generic key icon rather than borrowing someone's brand.
 */
const BYOK_PROVIDER_VENDORS: Record<string, ChatbotModelVendor> = {
  openai: 'openai',
  anthropic: 'anthropic',
  google: 'google',
  xai: 'xai',
}

function byokVendor(provider: string): ChatbotModelVendor | null {
  return BYOK_PROVIDER_VENDORS[provider] ?? null
}

/** The org's own keys are a Start-and-up thing, and only worth a rail if any exist. */
const byokAvailable = computed(() => !isFree.value && aiConfigs.value.length > 0)

const models = computed(() => chatbotModelChoices())

/** Vendors in catalogue order — the rail is the catalogue's own grouping. */
const vendors = computed(() => {
  const seen: ChatbotModelVendor[] = []
  for (const m of models.value) if (!seen.includes(m.vendor)) seen.push(m.vendor)
  return seen
})

type Filter = 'all' | 'byok' | ChatbotModelVendor
const filter = ref<Filter>('all')

function matches(haystack: Array<string | undefined>): boolean {
  const q = query.value.trim().toLowerCase()
  if (!q) return true
  return haystack.some(part => part?.toLowerCase().includes(q))
}

const filteredModels = computed(() => {
  if (!platformAvailable.value || filter.value === 'byok') return []
  return models.value.filter(m =>
    (filter.value === 'all' || m.vendor === filter.value)
    && matches([m.label, m.id, m.description, CHATBOT_MODEL_VENDOR_LABELS[m.vendor], CHATBOT_MODEL_TIER_LABELS[m.tier]]),
  )
})

const filteredConfigs = computed(() => {
  if (!byokAvailable.value) return []
  // Own keys stay out of the vendor views: a BYOK config is picked by its name,
  // not by which lab happens to be behind it.
  if (filter.value !== 'byok' && filter.value !== 'all') return []
  if (filter.value === 'all' && !query.value.trim()) return []
  return aiConfigs.value.filter(c => matches([c.name, c.model, c.provider]))
})

/**
 * The keyboard's view of the menu: one flat, ordered list of everything that can
 * be picked right now. Rendering walks the same array, so what ↑/↓ moves through
 * is exactly what the eye sees.
 */
type Row =
  | { kind: 'org-default'; key: string }
  | { kind: 'model'; key: string; model: ChatbotModelChoice }
  | { kind: 'byok'; key: string; config: ChatbotAiConfigSummary }

const rows = computed<Row[]>(() => {
  const list: Row[] = []
  if (!isFree.value && filter.value === 'all' && !query.value.trim()) {
    list.push({ kind: 'org-default', key: 'org-default' })
  }
  for (const model of filteredModels.value) list.push({ kind: 'model', key: model.id, model })
  for (const config of filteredConfigs.value) list.push({ kind: 'byok', key: config.id, config })
  return list
})

function isRowEnabled(row: Row): boolean {
  if (row.kind === 'model') return !isModelLocked(row.model.id)
  if (row.kind === 'byok') return row.config.hasApiKey
  return true
}

const activeIndex = ref(0)
watch(rows, () => { activeIndex.value = 0 })

// Correct stale/default selections as soon as the billing tier arrives. The
// server enforces the same policy, so this is presentation rather than trust.
watchEffect(() => {
  if (!modelChoiceLocked.value || !platformAvailable.value) return
  // The engine is pinned on Free only: a paid tier without model choice still
  // brings its own key (BYOK is a Start entitlement), and that config names its
  // own model — so the catalogue pin applies to the platform engine alone.
  if (isFree.value) selectedAiConfigId.value = PLATFORM_ENGINE_ID
  if (isFree.value || platformEngineActive.value) selectedModel.value = pinnedModelId.value
})

const label = computed(() => {
  if (selectedModelChoice.value) return selectedModelChoice.value.label
  if (platformEngineActive.value) return 'Reqcore AI'
  if (selectedConfig.value) return selectedConfig.value.name
  if (defaultChatbotConfig.value) return `Default · ${defaultChatbotConfig.value.name}`
  return t('dashboard.chatbotModels.defaultModel')
})

function formatMultiplier(multiplier: number): string {
  // Trim "1.0×" to "1×" but keep "2.4×" — a trailing .0 reads as false precision.
  const text = multiplier % 1 === 0 ? String(multiplier) : multiplier.toFixed(1)
  return `${text}×`
}

function toggle() {
  open.value = !open.value
  if (!open.value) return
  // Each opening starts from the whole catalogue: a filter left over from last
  // time is invisible until you notice a model missing.
  query.value = ''
  filter.value = 'all'
  activeIndex.value = 0
  nextTick(() => searchInput.value?.focus())
}

/**
 * Persist the choice so the conversation keeps this engine after a reload. Both
 * fields always travel together: a model without its engine, or an engine
 * without its model, is how the two drift apart.
 */
async function apply(aiConfigId: string | null, model: string | null) {
  const previousAiConfigId = selectedAiConfigId.value
  const previousModel = selectedModel.value
  selectedAiConfigId.value = aiConfigId
  selectedModel.value = model
  open.value = false
  if (currentConversationId.value) {
    const updated = await updateConversation(currentConversationId.value, { aiConfigId, model })
    if (!updated) {
      selectedAiConfigId.value = previousAiConfigId
      selectedModel.value = previousModel
    }
  }
}

function applyRow(row: Row) {
  if (!isRowEnabled(row)) return
  if (row.kind === 'org-default') return apply(null, null)
  if (row.kind === 'model') return apply(PLATFORM_ENGINE_ID, row.model.id)
  return apply(row.config.id, null)
}

/**
 * Star or unstar a model for future chats. This deliberately does not change
 * the current conversation: selection and default are separate controls, and
 * changing a default must not silently swap the model mid-thread.
 */
async function toggleDefault(modelId: string) {
  const clearing = defaultModel.value === modelId
  await setDefaultModel(clearing ? null : modelId)
}

function move(step: number) {
  const total = rows.value.length
  if (!total) return
  let next = activeIndex.value
  // Skip what cannot be chosen, so Enter never lands on a locked row.
  for (let i = 0; i < total; i++) {
    next = (next + step + total) % total
    if (isRowEnabled(rows.value[next]!)) break
  }
  activeIndex.value = next
  nextTick(() => {
    root.value?.querySelector<HTMLElement>('[data-active="true"]')
      ?.scrollIntoView({ block: 'nearest' })
  })
}

function onPanelKeydown(e: KeyboardEvent) {
  if (e.key === 'ArrowDown') { e.preventDefault(); move(1) }
  else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1) }
  else if (e.key === 'Enter') {
    const row = rows.value[activeIndex.value]
    if (row) { e.preventDefault(); applyRow(row) }
  }
  else if (e.key === 'Escape') { e.preventDefault(); open.value = false }
}

function onWindowClick(e: MouseEvent) {
  if (!root.value) return
  if (!root.value.contains(e.target as Node)) open.value = false
}

onMounted(() => window.addEventListener('click', onWindowClick))
onUnmounted(() => window.removeEventListener('click', onWindowClick))
</script>

<template>
  <div ref="root" class="relative min-w-0">
    <button
      type="button"
      class="inline-flex items-center gap-1.5 text-xs font-medium transition-colors"
      :class="variant === 'bare'
        ? 'h-9 max-w-[45vw] rounded-full border-0 bg-transparent px-2 text-surface-500 hover:bg-surface-100 hover:text-surface-800 dark:text-surface-400 dark:hover:bg-surface-800 dark:hover:text-surface-100 sm:max-w-none'
        : 'h-9 w-full rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 px-2 text-surface-700 dark:text-surface-200 hover:border-brand-300 dark:hover:border-brand-700 sm:h-auto sm:w-auto sm:px-2.5 sm:py-1.5'"
      :title="selectedModelChoice?.description ?? selectedConfig?.model ?? defaultChatbotConfig?.model ?? $t('dashboard.chatbotModels.noModelConfigured')"
      @click="toggle()"
    >
      <ChatbotVendorIcon
        v-if="selectedModelChoice"
        :vendor="selectedModelChoice.vendor"
        class="size-3.5 shrink-0 text-surface-700 dark:text-surface-200"
      />
      <Brain v-else class="size-3.5 text-brand-500" />
      <span class="max-w-[72px] truncate sm:max-w-[160px]">{{ label }}</span>
      <span
        v-if="selectedModelChoice && !isFree"
        class="hidden shrink-0 rounded bg-surface-100 dark:bg-surface-800 px-1 py-0.5 text-3xs font-semibold text-surface-500 dark:text-surface-400 sm:inline"
      >{{ formatMultiplier(selectedModelChoice.multiplier) }}</span>
      <ChevronUp class="size-3 shrink-0 transition-transform" :class="open ? '' : 'rotate-180'" />
    </button>

    <div
      v-if="open"
      class="absolute bottom-full z-40 mb-2 flex h-[26rem] max-h-[calc(100vh-7rem)] w-[22rem] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-xl border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 shadow-lg"
      :class="variant === 'bare' ? 'right-0' : 'left-0'"
      @keydown="onPanelKeydown"
    >
      <!-- Search -->
      <div class="flex shrink-0 items-center gap-2 border-b border-surface-200 dark:border-surface-800 px-3 py-2">
        <Search class="size-3.5 shrink-0 text-surface-400" />
        <input
          ref="searchInput"
          v-model="query"
          type="text"
          class="w-full border-0 bg-transparent p-0 text-sm text-surface-800 dark:text-surface-100 placeholder:text-surface-400 focus:outline-none focus:ring-0"
          :placeholder="$t('dashboard.chatbotModels.searchPlaceholder')"
          :aria-label="$t('dashboard.chatbotModels.searchPlaceholder')"
        >
      </div>

      <!--
        The panel's height is fixed above, and this region absorbs the remainder:
        the menu must not resize as searching or a rail filter changes the row
        count. `min-h-0` is what lets the list scroll instead of stretching it.
      -->
      <div class="flex min-h-0 flex-1 items-stretch">
        <!-- Vendor rail -->
        <div class="flex w-11 shrink-0 flex-col items-center gap-0.5 overflow-y-auto border-r border-surface-200 dark:border-surface-800 py-2">
          <button
            type="button"
            class="relative flex size-8 items-center justify-center rounded-lg border-0 bg-transparent transition-colors"
            :class="filter === 'all'
              ? 'bg-surface-100 dark:bg-surface-800 text-brand-500'
              : 'text-surface-400 hover:bg-surface-100 hover:text-surface-700 dark:hover:bg-surface-800 dark:hover:text-surface-200'"
            :title="$t('dashboard.chatbotModels.allModels')"
            :aria-label="$t('dashboard.chatbotModels.allModels')"
            :aria-pressed="filter === 'all'"
            @click="filter = 'all'"
          >
            <span v-if="filter === 'all'" class="absolute -left-[5px] h-5 w-0.5 rounded-full bg-brand-500" />
            <Sparkles class="size-4" />
          </button>

          <button
            v-for="vendor in vendors"
            :key="vendor"
            type="button"
            class="relative flex size-8 items-center justify-center rounded-lg border-0 bg-transparent transition-colors"
            :class="filter === vendor
              ? 'bg-surface-100 dark:bg-surface-800'
              : 'opacity-60 hover:bg-surface-100 hover:opacity-100 dark:hover:bg-surface-800'"
            :title="CHATBOT_MODEL_VENDOR_LABELS[vendor]"
            :aria-label="CHATBOT_MODEL_VENDOR_LABELS[vendor]"
            :aria-pressed="filter === vendor"
            @click="filter = vendor"
          >
            <span v-if="filter === vendor" class="absolute -left-[5px] h-5 w-0.5 rounded-full bg-brand-500" />
            <ChatbotVendorIcon :vendor="vendor" class="size-4 text-surface-700 dark:text-surface-200" />
          </button>

          <button
            v-if="byokAvailable"
            type="button"
            class="relative mt-auto flex size-8 items-center justify-center rounded-lg border-0 bg-transparent transition-colors"
            :class="filter === 'byok'
              ? 'bg-surface-100 dark:bg-surface-800 text-brand-500'
              : 'text-surface-400 hover:bg-surface-100 hover:text-surface-700 dark:hover:bg-surface-800 dark:hover:text-surface-200'"
            :title="$t('dashboard.chatbotModels.ownApiKeys')"
            :aria-label="$t('dashboard.chatbotModels.ownApiKeys')"
            :aria-pressed="filter === 'byok'"
            @click="filter = 'byok'"
          >
            <span v-if="filter === 'byok'" class="absolute -left-[5px] h-5 w-0.5 rounded-full bg-brand-500" />
            <KeyRound class="size-4" />
          </button>
        </div>

        <!-- List -->
        <div class="min-h-0 min-w-0 flex-1 overflow-y-auto py-1">
          <template v-for="(row, index) in rows" :key="row.key">
            <!-- The org's own default engine, whatever it currently points at. -->
            <button
              v-if="row.kind === 'org-default'"
              type="button"
              class="flex w-full items-center gap-2 px-3 py-2 text-left border-0 bg-transparent"
              :class="index === activeIndex ? 'bg-surface-100 dark:bg-surface-800' : 'hover:bg-surface-100 dark:hover:bg-surface-800'"
              :data-active="index === activeIndex"
              @click="apply(null, null)"
              @mousemove="activeIndex = index"
            >
              <Check
                class="size-4 shrink-0"
                :class="selectedAiConfigId === null ? 'text-brand-500' : 'invisible'"
              />
              <div class="min-w-0 flex-1">
                <div class="text-sm font-medium text-surface-800 dark:text-surface-100">
                  {{ $t('dashboard.chatbotModels.orgDefault') }}
                </div>
                <div class="truncate text-2xs text-surface-500">
                  <template v-if="defaultChatbotConfig">
                    {{ defaultChatbotConfig.name }} · <span class="font-mono">{{ defaultChatbotConfig.model }}</span>
                  </template>
                  <template v-else-if="platformAvailable">
                    {{ $t('dashboard.chatbotModels.reqcoreRecommended') }}
                  </template>
                  <template v-else>
                    {{ $t('dashboard.chatbotModels.noDefault') }}
                  </template>
                </div>
              </div>
            </button>

            <!--
              Row and star are siblings, not nested: a button inside a button is
              invalid HTML and browsers recover from it unpredictably.
            -->
            <div
              v-else-if="row.kind === 'model'"
              class="flex w-full items-center"
              :class="isModelLocked(row.model.id)
                ? 'opacity-55'
                : index === activeIndex ? 'bg-surface-100 dark:bg-surface-800' : 'hover:bg-surface-100 dark:hover:bg-surface-800'"
              :data-active="index === activeIndex"
              @mousemove="activeIndex = index"
            >
              <button
                type="button"
                class="flex min-w-0 flex-1 items-center gap-2.5 py-2 pl-3 text-left border-0 bg-transparent"
                :class="isModelLocked(row.model.id) ? 'cursor-not-allowed' : 'cursor-pointer'"
                :disabled="isModelLocked(row.model.id)"
                :title="isModelLocked(row.model.id)
                  ? $t('dashboard.chatbotModels.unlocksWithSolo', { model: row.model.label })
                  : `${CHATBOT_MODEL_TIER_LABELS[row.model.tier]} · ${row.model.description}`"
                :aria-pressed="selectedModelChoice?.id === row.model.id"
                @click="apply(PLATFORM_ENGINE_ID, row.model.id)"
              >
                <ChatbotVendorIcon
                  :vendor="row.model.vendor"
                  class="size-4 shrink-0 text-surface-700 dark:text-surface-200"
                />
                <div class="min-w-0 flex-1">
                  <div class="flex items-center gap-1.5">
                    <span class="truncate text-sm font-medium text-surface-800 dark:text-surface-100">{{ row.model.label }}</span>
                    <Check
                      v-if="selectedModelChoice?.id === row.model.id"
                      class="size-3.5 shrink-0 text-brand-500"
                    />
                    <span
                      v-else-if="isModelLocked(row.model.id)"
                      class="inline-flex shrink-0 items-center gap-1 rounded bg-surface-100 px-1.5 py-0.5 text-3xs font-semibold text-surface-500 dark:bg-surface-800 dark:text-surface-400"
                    >
                      <LockKeyhole class="size-2.5" />
                      Team
                    </span>
                  </div>
                  <div class="flex items-center gap-1.5 text-2xs text-surface-500 dark:text-surface-400">
                    <span class="truncate">{{ CHATBOT_MODEL_VENDOR_LABELS[row.model.vendor] }}</span>
                    <span
                      class="inline-flex shrink-0 items-center gap-0.5 font-medium"
                      :class="row.model.intelligence !== null ? 'text-brand-600 dark:text-brand-400' : 'text-surface-400'"
                      :title="row.model.intelligence !== null
                        ? `${$t('dashboard.chatbotModels.intelligenceNote')} ${row.model.label}: ${row.model.intelligence.toFixed(1)}% (${row.model.arenaTextScore} LM Arena)`
                        : $t('dashboard.chatbotModels.unratedTitle')"
                    >
                      <Brain class="size-2.5" />
                      {{ row.model.intelligence !== null ? `${row.model.intelligence.toFixed(1)}%` : $t('dashboard.chatbotModels.unrated') }}
                    </span>
                  </div>
                </div>
                <span
                  v-if="!isFree"
                  class="shrink-0 rounded bg-surface-100 dark:bg-surface-800 px-1.5 py-0.5 text-3xs font-semibold text-surface-500 dark:text-surface-400"
                  :title="$t('dashboard.chatbotModels.multiplierTitle')"
                >
                  {{ formatMultiplier(row.model.multiplier) }}
                </span>
              </button>
              <!-- A separate sibling button keeps the star usable on touch. -->
              <button
                v-if="!isFree"
                type="button"
                class="shrink-0 self-stretch px-2.5 border-0 bg-transparent focus-visible:outline-2 focus-visible:outline-brand-500"
                :class="defaultModel === row.model.id ? 'opacity-100' : 'opacity-60 hover:opacity-100'"
                :title="defaultModel === row.model.id ? $t('dashboard.chatbotModels.defaultForNewChats') : $t('dashboard.chatbotModels.makeDefault')"
                :aria-label="defaultModel === row.model.id ? $t('dashboard.chatbotModels.ariaIsDefault', { model: row.model.label }) : $t('dashboard.chatbotModels.ariaMakeDefault', { model: row.model.label })"
                :aria-pressed="defaultModel === row.model.id"
                @click="toggleDefault(row.model.id)"
              >
                <Star
                  class="size-3.5"
                  :class="defaultModel === row.model.id
                    ? 'fill-warning-400 text-warning-500'
                    : 'text-surface-400 hover:text-warning-500'"
                />
              </button>
            </div>

            <!-- BYOK configs — billed by the org's own provider, not in credits. -->
            <button
              v-else
              type="button"
              class="flex w-full items-center gap-2.5 px-3 py-2 text-left border-0 bg-transparent"
              :disabled="!row.config.hasApiKey"
              :class="!row.config.hasApiKey
                ? 'opacity-60 cursor-not-allowed'
                : index === activeIndex ? 'bg-surface-100 dark:bg-surface-800' : 'hover:bg-surface-100 dark:hover:bg-surface-800'"
              :data-active="index === activeIndex"
              :title="!row.config.hasApiKey ? $t('dashboard.chatbotModels.missingApiKey') : row.config.model"
              @click="apply(row.config.id, null)"
              @mousemove="activeIndex = index"
            >
              <ChatbotVendorIcon
                v-if="byokVendor(row.config.provider)"
                :vendor="byokVendor(row.config.provider)!"
                class="size-4 shrink-0 text-surface-700 dark:text-surface-200"
              />
              <KeyRound v-else class="size-4 shrink-0 text-surface-400" />
              <div class="min-w-0 flex-1">
                <div class="flex items-center gap-1.5">
                  <span class="truncate text-sm font-medium text-surface-800 dark:text-surface-100">{{ row.config.name }}</span>
                  <Check v-if="selectedAiConfigId === row.config.id" class="size-3.5 shrink-0 text-brand-500" />
                  <Star v-if="row.config.isDefaultChatbot" class="size-3 shrink-0 fill-warning-400 text-warning-500" />
                  <AlertTriangle v-if="!row.config.hasApiKey" class="size-3 shrink-0 text-danger-500" />
                </div>
                <div class="truncate text-2xs font-mono text-surface-500 dark:text-surface-400">{{ row.config.model }}</div>
              </div>
            </button>
          </template>

          <!-- Two different empty states: nothing matched, or there is nothing to match. -->
          <p v-if="!rows.length" class="px-3 py-6 text-center text-2xs text-surface-500">
            {{ query.trim()
              ? $t('dashboard.chatbotModels.noMatches')
              : $t('dashboard.chatbotModels.noModelConfigured') }}
          </p>

          <!--
            The drill-in to the org's own keys, in the same place the list ends —
            they answer the same question, but are billed by someone else, so
            they get their own view rather than a share of this one.
          -->
          <button
            v-if="byokAvailable && filter === 'all' && !query.trim()"
            type="button"
            class="mt-1 flex w-full items-center gap-2 border-t border-surface-200 dark:border-surface-800 px-3 py-2.5 text-left border-x-0 border-b-0 bg-transparent hover:bg-surface-100 dark:hover:bg-surface-800"
            @click="filter = 'byok'"
          >
            <div class="min-w-0 flex-1">
              <div class="text-sm font-medium text-surface-800 dark:text-surface-100">
                {{ $t('dashboard.chatbotModels.ownApiKeys') }}
              </div>
              <div class="text-2xs text-surface-500">
                {{ $t('dashboard.chatbotModels.configCount', { count: aiConfigs.length }, aiConfigs.length) }}
              </div>
            </div>
            <ChevronRight class="size-4 shrink-0 text-surface-400" />
          </button>
        </div>
      </div>

      <!-- What this costs, once — not repeated on every row. -->
      <p class="shrink-0 border-t border-surface-200 dark:border-surface-800 px-3 py-2 text-2xs leading-snug text-surface-500">
        {{ isFree
          ? $t('dashboard.chatbotModels.freeNote')
          : $t('dashboard.chatbotModels.includedNote') }}
      </p>

      <button
        type="button"
        class="flex w-full shrink-0 items-center gap-2 border-t border-surface-200 dark:border-surface-800 px-3 py-2 text-left text-sm text-brand-700 dark:text-brand-300 hover:bg-brand-50 dark:hover:bg-brand-950/30 border-x-0 border-b-0 bg-transparent"
        @click="open = false; emit('manage')"
      >
        <Settings class="size-3.5" />
        {{ $t('dashboard.chatbotModels.manageModels') }}
      </button>
    </div>
  </div>
</template>
