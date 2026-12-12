<script setup lang="ts">
/**
 * Settings → AI
 *
 * Lists every saved AI configuration as a card. Adding/editing now happens on
 * dedicated pages (`./new` and `./[id]`) for a calmer, less dense experience.
 */
import {
  Brain, Plus, Loader2, AlertTriangle, Sparkles, BarChart3, Star,
  Pencil, Trash2, Zap, Check, KeyRound, Server, Building2, Power, ShieldCheck,
} from 'lucide-vue-next'

definePageMeta({})

const { t } = useI18n()

useSeoMeta({
  title: () => t('dashboard.settings.ai.title'),
  description: () => t('dashboard.settings.ai.seoDescription'),
})

interface AiConfigRow {
  id: string
  name: string
  provider: string
  model: string
  baseUrl: string | null
  maxTokens: number
  inputPricePer1m: number | null
  outputPricePer1m: number | null
  isDefaultChatbot: boolean
  isDefaultAnalysis: boolean
  isEnabled?: boolean
  hasApiKey: boolean
  source?: 'byok' | 'platform'
  createdAt?: string | Date
  updatedAt?: string | Date
}

interface ProviderInfo {
  name: string
  tagline: string
  modelsUrl: string
  apiKeyUrl: string
  signupUrl?: string
  supportsBaseUrl: boolean
  defaultModel: string
  models: { id: string, label: string, description: string, inputPricePer1m?: number, outputPricePer1m?: number, badge?: 'recommended' | 'fast' | 'powerful' | 'cheap' }[]
}

const { allowed: canManageAi, isLoading: isPermissionLoading } = usePermission({ aiConfig: ['update'] })
const toast = useToast()

// ── AI-Free mode (see shared/ai-features.ts) ──
// The org-wide switch sits above the model list: it decides whether any of
// the models below are used at all.
const { aiFreeMode, setAiFreeMode, features: aiFeatures } = useAiFeatures()
const { allowed: canChangeAiMode } = usePermission({ organization: ['update'] })
const isSavingAiMode = ref(false)
async function toggleAiFreeMode() {
  const next = !aiFreeMode.value
  isSavingAiMode.value = true
  try {
    await setAiFreeMode(next)
    toast.success(
      next ? t('dashboard.aiFreeMode.turnedOn') : t('dashboard.aiFreeMode.turnedOff'),
      next ? t('dashboard.aiFreeMode.turnedOnBody') : t('dashboard.aiFreeMode.turnedOffBody'),
    )
  } catch (err: any) {
    toast.error(t('dashboard.aiFreeMode.saveFailed'), { message: err?.data?.statusMessage ?? '' })
  } finally {
    isSavingAiMode.value = false
  }
}

// Bring-your-own AI key (adding a model) is Solo and above.
const { hasFeature } = usePlanFeature()
const canUseByok = computed(() => hasFeature('byok'))
const canAddModel = computed(() => canManageAi.value && canUseByok.value)

const { data: configsData, refresh: refreshConfigs, status: configsStatus } = useFetch<AiConfigRow[]>('/api/ai-config', {
  key: 'ai-configs',
  headers: useRequestHeaders(['cookie']),
  default: () => [],
})

const { data: providers } = useFetch<Record<string, ProviderInfo>>('/api/ai-config/providers', {
  key: 'ai-providers',
  headers: useRequestHeaders(['cookie']),
})

// Pin the platform ("company") engine to the top — it's the always-present
// default; BYOK models the org added follow.
const configs = computed(() =>
  [...(configsData.value ?? [])].sort((a, b) => {
    const aPlatform = a.source === 'platform' ? 0 : 1
    const bPlatform = b.source === 'platform' ? 0 : 1
    return aPlatform - bPlatform
  }),
)
const isLoading = computed(() => configsStatus.value === 'pending' && configs.value.length === 0)

// ── Per-row actions ──
const togglingDefaultId = ref<string | null>(null)
const togglingPurpose = ref<'chatbot' | 'analysis' | null>(null)
async function setDefault(c: AiConfigRow, purpose: 'chatbot' | 'analysis') {
  togglingDefaultId.value = c.id
  togglingPurpose.value = purpose
  try {
    await $fetch(`/api/ai-config/${c.id}/set-default`, {
      method: 'POST',
      body: { purposes: [purpose] },
      headers: useRequestHeaders(['cookie']),
    })
    toast.success(t('dashboard.settings.ai.setDefaultFor', { purpose: purpose === 'chatbot' ? t('dashboard.settings.ai.chatbot').toLowerCase() : t('dashboard.settings.ai.analysis').toLowerCase() }), `"${c.name}" will now be used.`)
    await refreshConfigs()
  } catch (err: any) {
    const message = err?.data?.statusMessage ?? t('dashboard.settings.ai.errSetDefault')
    toast.error(t('dashboard.settings.ai.errChangeDefault'), { message })
  } finally {
    togglingDefaultId.value = null
    togglingPurpose.value = null
  }
}

const testingId = ref<string | null>(null)
const testResults = ref<Record<string, { success: boolean, message?: string }>>({})
async function testConnection(c: AiConfigRow) {
  testingId.value = c.id
  delete testResults.value[c.id]
  try {
    await $fetch(`/api/ai-config/${c.id}/test-connection`, {
      method: 'POST',
      headers: useRequestHeaders(['cookie']),
    })
    testResults.value = { ...testResults.value, [c.id]: { success: true } }
    toast.success(t('dashboard.settings.ai.connectionWorks'), `"${c.name}" responded correctly.`)
  } catch (err: any) {
    const message = err?.data?.statusMessage ?? t('dashboard.settings.ai.connectionFailedBody')
    testResults.value = { ...testResults.value, [c.id]: { success: false, message } }
    toast.error(t('dashboard.settings.ai.testFailed'), { message })
  } finally {
    testingId.value = null
  }
}

const deletingId = ref<string | null>(null)
async function deleteConfig(c: AiConfigRow) {
  if (!confirm(t('dashboard.settings.ai.confirmDelete', { name: c.name }))) return
  deletingId.value = c.id
  try {
    await $fetch(`/api/ai-config/${c.id}`, {
      method: 'DELETE',
      headers: useRequestHeaders(['cookie']),
    })
    toast.success(t('dashboard.settings.ai.deleted'), `"${c.name}" removed.`)
    await refreshConfigs()
  } catch (err: any) {
    const message = err?.data?.statusMessage ?? t('dashboard.settings.ai.errDeleteBody')
    toast.error(t('dashboard.settings.ai.errDelete'), { message })
  } finally {
    deletingId.value = null
  }
}

// The platform ("company") engine is never deleted — only toggled on/off.
const togglingPlatformId = ref<string | null>(null)
async function setPlatformEnabled(c: AiConfigRow, enabled: boolean) {
  togglingPlatformId.value = c.id
  try {
    await $fetch(`/api/ai-config/${c.id}`, {
      method: 'PATCH',
      body: { isEnabled: enabled },
      headers: useRequestHeaders(['cookie']),
    })
    toast.success(
      enabled ? t('dashboard.settings.ai.reqcoreEnabled') : t('dashboard.settings.ai.reqcoreDisabled'),
      enabled ? t('dashboard.settings.ai.reqcoreEnabledBody') : t('dashboard.settings.ai.reqcoreDisabledBody'),
    )
    await refreshConfigs()
  } catch (err: any) {
    const message = err?.data?.statusMessage ?? t('dashboard.settings.ai.errUpdateBody')
    toast.error(t('dashboard.settings.ai.errUpdate'), { message })
  } finally {
    togglingPlatformId.value = null
  }
}

function providerLabel(key: string): string {
  return providers.value?.[key]?.name ?? key
}
function providerInitial(key: string): string {
  return providerLabel(key).slice(0, 1).toUpperCase()
}
function formatPrice(p: number | null): string {
  if (p == null) return '—'
  return `$${p.toFixed(2)}`
}
function statusLabel(c: AiConfigRow): string {
  if (c.source === 'platform' && c.isEnabled === false) return 'Paused'
  if (!c.hasApiKey) return t('dashboard.settings.ai.needsKey')
  return 'Ready'
}
function statusClass(c: AiConfigRow): string {
  if (c.source === 'platform' && c.isEnabled === false) {
    return 'border-surface-200 dark:border-surface-700 bg-surface-100 dark:bg-surface-800 text-surface-600 dark:text-surface-300'
  }
  if (!c.hasApiKey) {
    return 'border-danger-200 dark:border-danger-800 bg-danger-50 dark:bg-danger-950/50 text-danger-700 dark:text-danger-300'
  }
  return 'border-success-200 dark:border-success-800 bg-success-50 dark:bg-success-950/50 text-success-700 dark:text-success-300'
}
</script>

<template>
  <div class="mx-auto max-w-4xl">
    <!-- Page header -->
    <div class="mb-6 flex items-start justify-between gap-4 flex-wrap">
      <div>
        <h1 class="text-lg font-semibold text-surface-900 dark:text-surface-50">{{ $t('dashboard.settings.ai.title') }}</h1>
        <p class="text-sm text-surface-500 dark:text-surface-400 mt-0.5">
          {{ $t('dashboard.settings.ai.subtitle') }}
        </p>
      </div>
      <NuxtLink
        v-if="canAddModel"
        :to="$localePath('/dashboard/settings/ai/new')"
        class="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-700 transition-colors"
      >
        <Plus class="size-4" />
        {{ $t('dashboard.settings.ai.addModel') }}
      </NuxtLink>
    </div>

    <!-- AI-Free mode switch -->
    <section class="card mb-6 p-5">
      <div class="flex items-start gap-4">
        <div class="flex size-10 shrink-0 items-center justify-center rounded-xl bg-success-50 dark:bg-success-950/40">
          <ShieldCheck class="size-5 text-success-600 dark:text-success-400" />
        </div>
        <div class="min-w-0 flex-1">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 class="text-sm font-semibold text-surface-900 dark:text-surface-100">{{ $t('dashboard.aiFreeMode.title') }}</h2>
              <p class="mt-0.5 text-sm text-surface-500 dark:text-surface-400">{{ $t('dashboard.aiFreeMode.description') }}</p>
            </div>
            <button
              type="button"
              role="switch"
              :aria-checked="aiFreeMode"
              :aria-label="$t('dashboard.aiFreeMode.title')"
              :disabled="!canChangeAiMode || isSavingAiMode"
              class="relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-50"
              :class="aiFreeMode ? 'bg-success-600' : 'bg-surface-300 dark:bg-surface-700'"
              @click="toggleAiFreeMode"
            >
              <span
                class="inline-block size-5 rounded-full bg-white shadow transition-transform"
                :class="aiFreeMode ? 'translate-x-5' : 'translate-x-0.5'"
              />
            </button>
          </div>
          <p v-if="!canChangeAiMode" class="mt-2 text-xs text-surface-500 dark:text-surface-400">
            {{ $t('dashboard.aiFreeMode.adminOnly') }}
          </p>
          <div v-if="aiFreeMode" class="mt-4 rounded-lg border border-surface-200 bg-surface-50 p-3 dark:border-surface-800 dark:bg-surface-900/50">
            <p class="text-xs font-medium text-surface-700 dark:text-surface-300">{{ $t('dashboard.aiFreeMode.turnedOffList') }}</p>
            <ul class="mt-2 grid gap-1.5 sm:grid-cols-2">
              <li v-for="(f, key) in aiFeatures" :key="key" class="flex items-start gap-1.5 text-xs text-surface-500 dark:text-surface-400">
                <Power class="mt-0.5 size-3 shrink-0" />
                <span><span class="font-medium text-surface-700 dark:text-surface-300">{{ f.label }}</span> — {{ f.description }}</span>
              </li>
            </ul>
          </div>
        </div>
      </div>
    </section>

    <!-- Free orgs: BYOK is a Solo-and-above capability. Any config they already
         have still renders below and keeps working; this only sells adding one. -->
    <FeatureLockCard v-if="canManageAi && !canUseByok" feature="byok" class="mb-6" />

    <!-- Permission guard -->
    <div v-if="isPermissionLoading" class="flex items-center justify-center py-12">
      <Loader2 class="size-6 animate-spin text-surface-400" />
    </div>

    <div
      v-else-if="!canManageAi"
      class="rounded-xl border border-warning-200 dark:border-warning-800 bg-warning-50 dark:bg-warning-950 p-5 text-sm text-warning-700 dark:text-warning-400 flex items-start gap-3"
    >
      <AlertTriangle class="size-5 shrink-0 mt-0.5" />
      <div>
        <p class="font-semibold mb-1">{{ $t('dashboard.settings.ai.noPermissionTitle') }}</p>
        <p>{{ $t('dashboard.settings.ai.noPermissionBody') }}</p>
      </div>
    </div>

    <!-- Loading -->
    <div v-else-if="isLoading" class="card p-8 text-center text-sm text-surface-500">
      <Loader2 class="size-5 animate-spin mx-auto mb-2 text-surface-400" />
      {{ $t('dashboard.settings.ai.loading') }}
    </div>

    <!-- Empty state -->
    <div
      v-else-if="configs.length === 0"
      class="rounded-2xl border border-dashed border-surface-300 dark:border-surface-700 bg-white dark:bg-surface-900 p-10 text-center"
    >
      <div class="mx-auto flex size-12 items-center justify-center rounded-full bg-brand-50 dark:bg-brand-950 text-brand-600 dark:text-brand-400 mb-3">
        <Brain class="size-6" />
      </div>
      <h2 class="text-base font-semibold text-surface-900 dark:text-surface-100">{{ $t('dashboard.settings.ai.emptyTitle') }}</h2>
      <p class="mt-1 mb-4 text-sm text-surface-500 dark:text-surface-400">
        {{ $t('dashboard.settings.ai.emptyBody') }}
      </p>
      <NuxtLink
        v-if="canAddModel"
        :to="$localePath('/dashboard/settings/ai/new')"
        class="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 transition-colors"
      >
        <Plus class="size-4" />
        {{ $t('dashboard.settings.ai.addFirstModel') }}
      </NuxtLink>
    </div>

    <!-- Config cards -->
    <ul v-else class="space-y-3">
      <li
        v-for="c in configs"
        :key="c.id"
        class="relative overflow-hidden rounded-xl border"
        :class="c.source === 'platform'
          ? 'border-brand-200/80 dark:border-brand-900/80 bg-brand-50/40 dark:bg-brand-950/20'
          : 'border-surface-200 dark:border-surface-800 bg-white dark:bg-surface-900'"
      >
        <div
          class="relative flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
          :class="{ 'opacity-60': c.source === 'platform' && c.isEnabled === false }"
        >
          <!-- Identity -->
          <div class="flex min-w-0 items-start gap-3">
            <div
              class="relative flex size-10 shrink-0 items-center justify-center rounded-xl border text-xs font-semibold"
              :class="c.source === 'platform'
                ? 'border-brand-200 dark:border-brand-800 bg-white/85 dark:bg-surface-950/70 text-brand-700 dark:text-brand-300'
                : 'border-surface-200 dark:border-surface-700 bg-surface-50 dark:bg-surface-800 text-surface-700 dark:text-surface-200'"
            >
              <Brain v-if="c.source === 'platform'" class="size-5" />
              <span v-else>{{ providerInitial(c.provider) }}</span>
            </div>

            <div class="min-w-0">
              <div class="flex flex-wrap items-center gap-2">
                <h3 class="truncate text-sm font-semibold text-surface-950 dark:text-surface-50">{{ c.name }}</h3>
                <span
                  class="inline-flex items-center rounded-full border px-2 py-0.5 text-2xs font-medium"
                  :class="statusClass(c)"
                >
                  {{ statusLabel(c) }}
                </span>
                <span
                  v-if="c.source === 'platform'"
                  class="inline-flex items-center gap-1 rounded-full border border-brand-200 dark:border-brand-800 bg-white/70 dark:bg-brand-950/50 px-2 py-0.5 text-2xs font-medium text-brand-700 dark:text-brand-300"
                >
                  <Building2 class="size-3" /> Reqcore
                </span>
                <span
                  v-if="c.isDefaultChatbot"
                  class="inline-flex items-center gap-1 rounded-full border border-brand-200 dark:border-brand-800 bg-brand-50 dark:bg-brand-950/50 px-2 py-0.5 text-2xs font-medium text-brand-700 dark:text-brand-300"
                  :title="$t('dashboard.settings.ai.defaultChatbot')"
                >
                  <Sparkles class="size-3" /> {{ $t('dashboard.settings.ai.chatbot') }}
                </span>
                <span
                  v-if="c.isDefaultAnalysis"
                  class="inline-flex items-center gap-1 rounded-full border border-warning-200 dark:border-warning-800 bg-warning-50 dark:bg-warning-950/50 px-2 py-0.5 text-2xs font-medium text-warning-700 dark:text-warning-300"
                  :title="$t('dashboard.settings.ai.defaultAnalysis')"
                >
                  <Star class="size-3" /> {{ $t('dashboard.settings.ai.analysis') }}
                </span>
              </div>

              <div class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-surface-500 dark:text-surface-400">
                <span>{{ providerLabel(c.provider) }}</span>
                <span class="font-mono">{{ c.model }}</span>
                <span v-if="c.baseUrl" class="inline-flex min-w-0 items-center gap-1">
                  <Server class="size-3" />
                  <span class="max-w-[220px] truncate font-mono" :title="c.baseUrl">{{ c.baseUrl }}</span>
                </span>
                <span class="inline-flex items-center gap-1" :title="$t('dashboard.settings.ai.pricingPerMillion')">
                  <BarChart3 class="size-3" />
                  {{ formatPrice(c.inputPricePer1m) }} / {{ formatPrice(c.outputPricePer1m) }}
                </span>
              </div>

              <div v-if="testResults[c.id] || !c.hasApiKey" class="mt-1.5 text-2xs">
                <span
                  v-if="testResults[c.id]?.success"
                  class="inline-flex items-center gap-1 text-success-600 dark:text-success-400"
                >
                  <Check class="size-3" /> {{ $t('dashboard.settings.ai.connectionVerified') }}
                </span>
                <span
                  v-else-if="testResults[c.id]"
                  class="inline-flex items-start gap-1 text-danger-600 dark:text-danger-400"
                >
                  <AlertTriangle class="mt-px size-3" /> {{ testResults[c.id]?.message }}
                </span>
                <span v-else class="inline-flex items-center gap-1 text-danger-600 dark:text-danger-400">
                  <AlertTriangle class="size-3" /> {{ $t('dashboard.settings.ai.missingApiKey') }}
                </span>
              </div>
            </div>
          </div>

          <!-- Actions: platform ("company") engine — never edited or deleted, only toggled -->
          <div v-if="c.source === 'platform'" class="flex flex-wrap items-center gap-1.5 shrink-0">
            <button
              v-if="c.isEnabled !== false && !c.isDefaultAnalysis"
              :disabled="togglingDefaultId === c.id && togglingPurpose === 'analysis'"
              class="inline-flex items-center gap-1 rounded-lg border border-surface-200 dark:border-surface-700 bg-white/85 dark:bg-surface-800 px-2.5 py-1.5 text-xs font-medium text-surface-700 dark:text-surface-300 hover:border-warning-300 dark:hover:border-warning-700 hover:text-warning-700 dark:hover:text-warning-300 transition-colors disabled:opacity-50"
              :title="$t('dashboard.settings.ai.useEngineForAnalysis')"
              @click="setDefault(c, 'analysis')"
            >
              <Loader2 v-if="togglingDefaultId === c.id && togglingPurpose === 'analysis'" class="size-3.5 animate-spin" />
              <Star v-else class="size-3.5" />
              {{ $t('dashboard.settings.ai.useForAnalysis') }}
            </button>

            <button
              v-if="c.isEnabled !== false"
              :disabled="testingId === c.id || !c.hasApiKey"
              class="inline-flex items-center gap-1 rounded-lg border border-surface-200 dark:border-surface-700 bg-white/85 dark:bg-surface-800 px-2.5 py-1.5 text-xs font-medium text-surface-700 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-700 transition-colors disabled:opacity-50"
              @click="testConnection(c)"
            >
              <Loader2 v-if="testingId === c.id" class="size-3.5 animate-spin" />
              <Zap v-else class="size-3.5" />
              {{ $t('dashboard.settings.ai.test') }}
            </button>

            <button
              :disabled="togglingPlatformId === c.id"
              class="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors disabled:opacity-50"
              :class="c.isEnabled === false
                ? 'border-brand-300 dark:border-brand-700 bg-brand-600 text-white hover:bg-brand-700'
                : 'border-surface-200 dark:border-surface-700 bg-white/85 dark:bg-surface-800 text-surface-600 dark:text-surface-300 hover:border-danger-300 dark:hover:border-danger-700 hover:text-danger-600 dark:hover:text-danger-400'"
              :title="c.isEnabled === false ? $t('dashboard.settings.ai.enableReqcoreAi') : $t('dashboard.settings.ai.disableReqcoreAi')"
              @click="setPlatformEnabled(c, c.isEnabled === false)"
            >
              <Loader2 v-if="togglingPlatformId === c.id" class="size-3.5 animate-spin" />
              <Power v-else class="size-3.5" />
              {{ c.isEnabled === false ? $t('dashboard.settings.ai.enable') : $t('dashboard.settings.ai.disable') }}
            </button>
          </div>

          <!-- Actions: bring-your-own-key models -->
          <div v-else class="flex flex-wrap items-center gap-1.5 shrink-0">
            <button
              v-if="!c.isDefaultChatbot"
              :disabled="!c.hasApiKey || (togglingDefaultId === c.id && togglingPurpose === 'chatbot')"
              class="inline-flex items-center gap-1 rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 px-2.5 py-1.5 text-xs font-medium text-surface-700 dark:text-surface-300 hover:border-brand-300 dark:hover:border-brand-700 hover:text-brand-700 dark:hover:text-brand-300 transition-colors disabled:opacity-50"
              :title="c.hasApiKey ? $t('dashboard.settings.ai.useModelChatbot') : $t('dashboard.settings.ai.addKeyFirst')"
              @click="setDefault(c, 'chatbot')"
            >
              <Loader2 v-if="togglingDefaultId === c.id && togglingPurpose === 'chatbot'" class="size-3.5 animate-spin" />
              <Sparkles v-else class="size-3.5" />
              {{ $t('dashboard.settings.ai.useForChatbot') }}
            </button>

            <button
              v-if="!c.isDefaultAnalysis"
              :disabled="!c.hasApiKey || (togglingDefaultId === c.id && togglingPurpose === 'analysis')"
              class="inline-flex items-center gap-1 rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 px-2.5 py-1.5 text-xs font-medium text-surface-700 dark:text-surface-300 hover:border-warning-300 dark:hover:border-warning-700 hover:text-warning-700 dark:hover:text-warning-300 transition-colors disabled:opacity-50"
              :title="c.hasApiKey ? $t('dashboard.settings.ai.useModelAnalysis') : $t('dashboard.settings.ai.addKeyFirst')"
              @click="setDefault(c, 'analysis')"
            >
              <Loader2 v-if="togglingDefaultId === c.id && togglingPurpose === 'analysis'" class="size-3.5 animate-spin" />
              <Star v-else class="size-3.5" />
              {{ $t('dashboard.settings.ai.useForAnalysis') }}
            </button>

            <button
              :disabled="testingId === c.id || !c.hasApiKey"
              class="inline-flex items-center gap-1 rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 px-2.5 py-1.5 text-xs font-medium text-surface-700 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-700 transition-colors disabled:opacity-50"
              @click="testConnection(c)"
            >
              <Loader2 v-if="testingId === c.id" class="size-3.5 animate-spin" />
              <Zap v-else class="size-3.5" />
              {{ $t('dashboard.settings.ai.test') }}
            </button>

            <NuxtLink
              :to="$localePath(`/dashboard/settings/ai/${c.id}`)"
              class="inline-flex items-center gap-1 rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 px-2.5 py-1.5 text-xs font-medium text-surface-700 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-700 transition-colors"
            >
              <Pencil class="size-3.5" />
              {{ $t('dashboard.settings.ai.edit') }}
            </NuxtLink>

            <button
              :disabled="deletingId === c.id"
              class="inline-flex items-center gap-1 rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 px-2.5 py-1.5 text-xs font-medium text-danger-600 dark:text-danger-400 hover:border-danger-300 dark:hover:border-danger-700 hover:bg-danger-50 dark:hover:bg-danger-950/30 transition-colors disabled:opacity-50"
              :title="$t('dashboard.settings.ai.deleteModel')"
              @click="deleteConfig(c)"
            >
              <Loader2 v-if="deletingId === c.id" class="size-3.5 animate-spin" />
              <Trash2 v-else class="size-3.5" />
            </button>
          </div>
        </div>
      </li>
    </ul>

    <!-- Footer hint -->
    <p v-if="canManageAi && configs.length > 0" class="mt-4 text-xs text-surface-500 dark:text-surface-400 flex items-start gap-1.5">
      <KeyRound class="size-3.5 mt-0.5 shrink-0" />
      <span>{{ $t('dashboard.settings.ai.encryptionNote') }}</span>
    </p>
  </div>
</template>
