<script setup lang="ts">
/**
 * Settings → AI → Edit
 *
 * Full-page form for editing an existing AI configuration.
 */
import { Loader2, AlertTriangle } from 'lucide-vue-next'

definePageMeta({})

const { t } = useI18n()

useSeoMeta({
  title: () => t('dashboard.settings.ai.editModelSeo'),
  description: () => t('dashboard.settings.ai.editModelSeoDescription'),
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
  hasApiKey: boolean
  source?: 'byok' | 'platform'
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

const route = useRoute()
const localePath = useLocalePath()
const id = computed(() => String(route.params.id))

/** The AI list, kept on the visitor's locale. */
const aiListPath = computed(() => localePath('/dashboard/settings/ai'))

const { allowed: canManageAi, isLoading: isPermissionLoading } = usePermission({ aiConfig: ['update'] })

const { data: configsData, status: configsStatus } = useFetch<AiConfigRow[]>('/api/ai-config', {
  key: 'ai-configs',
  headers: useRequestHeaders(['cookie']),
  default: () => [],
})

const { data: providers, status: providersStatus } = useFetch<Record<string, ProviderInfo>>('/api/ai-config/providers', {
  key: 'ai-providers',
  headers: useRequestHeaders(['cookie']),
})

const config = computed<AiConfigRow | null>(() => {
  return (configsData.value ?? []).find(c => c.id === id.value) ?? null
})

const isReady = computed(() =>
  configsStatus.value !== 'pending' && providersStatus.value !== 'pending' && providers.value,
)
const notFound = computed(() => isReady.value && !config.value)

// The platform ("company") AI is server-managed and not editable — bounce
// straight back to the list, where it can be enabled or disabled.
watch([isReady, config], () => {
  if (isReady.value && config.value?.source === 'platform') {
    navigateTo(aiListPath.value)
  }
}, { immediate: true })

async function onSaved() {
  await navigateTo(aiListPath.value)
}
function onCancel() {
  navigateTo(aiListPath.value)
}
</script>

<template>
  <div>
    <div v-if="isPermissionLoading" class="flex items-center justify-center py-12">
      <Loader2 class="size-6 animate-spin text-surface-400" />
    </div>

    <div
      v-else-if="!canManageAi"
      class="mx-auto max-w-2xl rounded-xl border border-warning-200 dark:border-warning-800 bg-warning-50 dark:bg-warning-950 p-5 text-sm text-warning-700 dark:text-warning-400 flex items-start gap-3"
    >
      <AlertTriangle class="size-5 shrink-0 mt-0.5" />
      <div>
        <p class="font-semibold mb-1">{{ $t('dashboard.settings.ai.noPermissionTitle') }}</p>
        <p>{{ $t('dashboard.settings.ai.noPermissionShort') }}</p>
      </div>
    </div>

    <div v-else-if="!isReady" class="flex items-center justify-center py-12">
      <Loader2 class="size-6 animate-spin text-surface-400" />
    </div>

    <div
      v-else-if="notFound"
      class="mx-auto max-w-2xl rounded-xl border border-danger-200 dark:border-danger-800 bg-danger-50 dark:bg-danger-950 p-5 text-sm text-danger-700 dark:text-danger-400 flex items-start gap-3"
    >
      <AlertTriangle class="size-5 shrink-0 mt-0.5" />
      <div>
        <p class="font-semibold mb-1">{{ $t('dashboard.settings.ai.notFoundTitle') }}</p>
        <p class="mb-3">{{ $t('dashboard.settings.ai.notFoundBody') }}</p>
        <NuxtLink
          :to="aiListPath"
          class="inline-flex items-center gap-1.5 rounded-lg bg-danger-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-danger-700 transition-colors"
        >
          {{ $t('dashboard.settings.ai.backToAi') }}
        </NuxtLink>
      </div>
    </div>

    <AiConfigForm
      v-else
      :config="config"
      :providers="providers ?? null"
      :is-first="false"
      @saved="onSaved"
      @cancel="onCancel"
    />
  </div>
</template>
