<script setup lang="ts">
import { X, Check, Loader2, Sparkles } from 'lucide-vue-next'
import { CAREER_TEMPLATES, type CareerTemplateId } from '~~/shared/career-site'
import { FINN_URL_EXAMPLE, parseFinnAdId } from '~~/shared/finn-import'
import type { CareerPageImportResult } from '~/composables/useCareerPage'

const { t } = useI18n()
const { sectionMeta, templateMeta } = useCareerBuilderLabels()

defineProps<{
  open: boolean
  /** When true the picker is the first-run experience and can't be dismissed. */
  required?: boolean
}>()

const emit = defineEmits<{
  close: []
  choose: [template: CareerTemplateId]
  imported: [result: CareerPageImportResult]
}>()

const PREVIEW_ACCENT: Record<CareerTemplateId, string> = {
  corporate: '#1f4ed8',
  startup: '#7c3aed',
  minimal: '#111827',
}

// ─────────────────────────────────────────────
// Draft the page from a FINN ad
// ─────────────────────────────────────────────
/**
 * A template still leaves eight sections of placeholder copy to rewrite, which
 * is where most first drafts stop. The org has already written about itself in
 * the ad it published, so this offers that as the other starting point: paste
 * the link, the server reads the ad with the same importer the create-job
 * wizard uses, and the AI turns its description into a page to edit.
 */
const finnUrl = ref('')
const importing = ref(false)
const importError = ref<string | null>(null)

async function importFromFinn() {
  if (importing.value) return

  // Answered here so an obvious mispaste — a car, a search page, FINN's front
  // page — costs neither a round trip nor a model call.
  if (!parseFinnAdId(finnUrl.value)) {
    importError.value = t('dashboard.careerBuilder.templatePicker.errFinnUrl', { example: FINN_URL_EXAMPLE })
    return
  }

  importing.value = true
  importError.value = null
  try {
    const result = await $fetch<CareerPageImportResult>('/api/career-page/generate', {
      method: 'POST',
      body: { url: finnUrl.value },
    })
    emit('imported', result)
    finnUrl.value = ''
  }
  catch (err: any) {
    importError.value = err?.data?.statusMessage
      || err?.statusMessage
      || t('dashboard.careerBuilder.templatePicker.errDraft')
  }
  finally {
    importing.value = false
  }
}

const { aiFeature } = useAiFeatures()
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" :aria-label="$t('dashboard.careerBuilder.templatePicker.title')">
      <div class="absolute inset-0 bg-surface-950/60 backdrop-blur-sm" @click="!required && emit('close')" />
      <div class="relative max-h-[90vh] w-full max-w-4xl overflow-y-auto overscroll-contain rounded-2xl border border-surface-200 dark:border-surface-800 bg-white dark:bg-surface-900 shadow-2xl">
        <div class="flex items-start justify-between border-b border-surface-200 dark:border-surface-800 px-6 py-5">
          <div>
            <h2 class="text-base font-semibold text-surface-900 dark:text-surface-100">{{ $t('dashboard.careerBuilder.templatePicker.title') }}</h2>
            <p class="mt-1 text-sm text-surface-500 dark:text-surface-400">
              {{ $t('dashboard.careerBuilder.templatePicker.subtitle') }}
            </p>
          </div>
          <button v-if="!required" type="button" class="rounded-lg p-1.5 text-surface-400 hover:bg-surface-100 dark:hover:bg-surface-800 hover:text-surface-700" :aria-label="$t('dashboard.careerBuilder.templatePicker.close')" @click="emit('close')">
            <X class="size-4" />
          </button>
        </div>

        <!-- Draft from a FINN ad (AI; hidden in AI-Free mode) -->
        <div v-if="aiFeature('careerPageGeneration')" class="border-b border-surface-200 dark:border-surface-800 bg-surface-50 dark:bg-surface-950/40 px-6 py-5">
          <div class="flex items-start gap-3">
            <span class="mt-0.5 inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-600 dark:bg-brand-500/10 dark:text-brand-300">
              <Sparkles class="size-4" />
            </span>
            <div class="min-w-0 flex-1">
              <p class="text-sm font-semibold text-surface-900 dark:text-surface-100">{{ $t('dashboard.careerBuilder.templatePicker.fromFinn') }}</p>
              <p class="mt-0.5 text-xs text-surface-500 dark:text-surface-400">
                {{ $t('dashboard.careerBuilder.templatePicker.fromFinnBody') }}
              </p>
              <div class="mt-3 flex flex-col gap-2 sm:flex-row">
                <input
                  id="career-finn-url"
                  v-model="finnUrl"
                  type="url"
                  inputmode="url"
                  autocomplete="off"
                  :placeholder="FINN_URL_EXAMPLE"
                  :disabled="importing"
                  :aria-label="$t('dashboard.careerBuilder.templatePicker.ariaFinnLink')"
                  class="min-w-0 flex-1 rounded-lg border bg-white dark:bg-surface-900 px-3 py-2 text-sm text-surface-900 dark:text-surface-100 placeholder:text-surface-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-100 dark:focus:ring-brand-500/20 disabled:opacity-60"
                  :class="importError ? 'border-danger-300 ring-1 ring-danger-100' : 'border-surface-300 dark:border-surface-700'"
                  @keydown.enter.prevent="importFromFinn()"
                  @input="importError = null"
                >
                <button
                  type="button"
                  :disabled="!finnUrl.trim() || importing"
                  class="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-brand-600 px-3.5 py-2 text-sm font-semibold text-white transition-colors hover:bg-brand-700 disabled:opacity-50"
                  @click="importFromFinn()"
                >
                  <Loader2 v-if="importing" class="size-4 animate-spin" />
                  <Sparkles v-else class="size-4" />
                  {{ importing ? $t('dashboard.careerBuilder.templatePicker.writingPage') : $t('dashboard.careerBuilder.templatePicker.draftMyPage') }}
                </button>
              </div>
              <p v-if="importError" class="mt-2 text-xs font-medium text-danger-600 dark:text-danger-400">
                {{ importError }}
              </p>
              <p v-else-if="importing" class="mt-2 text-xs text-surface-500 dark:text-surface-400">
                {{ $t('dashboard.careerBuilder.templatePicker.reading') }}
              </p>
            </div>
          </div>
        </div>

        <p class="px-6 pt-5 text-xs font-semibold uppercase tracking-wide text-surface-400 dark:text-surface-500">{{ $t('dashboard.careerBuilder.templatePicker.orTemplate') }}</p>

        <div class="grid gap-4 px-6 pb-6 pt-4 md:grid-cols-3">
          <button
            v-for="t in CAREER_TEMPLATES"
            :key="t"
            type="button"
            class="group flex flex-col overflow-hidden rounded-xl border border-surface-200 dark:border-surface-700 text-left transition hover:-translate-y-0.5 hover:border-brand-400 hover:shadow-lg"
            @click="emit('choose', t)"
          >
            <!-- Miniature wireframe -->
            <div class="aspect-[4/3] bg-surface-100 dark:bg-surface-800 p-3">
              <div class="flex h-full flex-col gap-1.5 overflow-hidden rounded-md bg-white dark:bg-surface-900 p-2 shadow-sm">
                <div class="flex items-center justify-between">
                  <span class="h-1.5 w-8 rounded bg-surface-300 dark:bg-surface-600" />
                  <span class="h-1.5 w-5 rounded" :style="{ background: PREVIEW_ACCENT[t] }" />
                </div>
                <div class="rounded p-2" :style="{ background: PREVIEW_ACCENT[t] }">
                  <span class="block h-2 w-3/4 rounded bg-white/90" />
                  <span class="mt-1 block h-1 w-1/2 rounded bg-white/60" />
                </div>
                <div
                  v-for="(s, i) in templateMeta[t].sections.slice(1, 6)"
                  :key="i"
                  class="flex gap-1"
                >
                  <template v-if="s === 'values' || s === 'perks' || s === 'stats'">
                    <span v-for="j in 3" :key="j" class="h-2.5 flex-1 rounded bg-surface-200 dark:bg-surface-700" />
                  </template>
                  <template v-else-if="s === 'jobs'">
                    <span class="h-2.5 flex-1 rounded border border-surface-300 dark:border-surface-600" />
                  </template>
                  <template v-else-if="s === 'cta'">
                    <span class="h-2.5 flex-1 rounded opacity-70" :style="{ background: PREVIEW_ACCENT[t] }" />
                  </template>
                  <template v-else>
                    <span class="h-2.5 flex-[2] rounded bg-surface-200 dark:bg-surface-700" />
                    <span class="h-2.5 flex-1 rounded bg-surface-300 dark:bg-surface-600" />
                  </template>
                </div>
              </div>
            </div>
            <div class="flex flex-1 flex-col p-4">
              <p class="text-sm font-semibold text-surface-900 dark:text-surface-100">{{ templateMeta[t].label }}</p>
              <p class="mt-1 flex-1 text-xs leading-relaxed text-surface-500 dark:text-surface-400">{{ templateMeta[t].description }}</p>
              <ul class="mt-3 flex flex-wrap gap-1">
                <li v-for="s in templateMeta[t].sections" :key="s" class="rounded-full bg-surface-100 dark:bg-surface-800 px-2 py-0.5 text-3xs font-medium text-surface-600 dark:text-surface-300">
                  {{ sectionMeta[s].label }}
                </li>
              </ul>
              <span class="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-brand-600 dark:text-brand-400 opacity-0 transition-opacity group-hover:opacity-100">
                <Check class="size-3.5" /> {{ $t('dashboard.careerBuilder.templatePicker.useTemplate') }}
              </span>
            </div>
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
