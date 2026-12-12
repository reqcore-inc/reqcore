<script setup lang="ts">
import { Sun, Moon, ImageUp, Loader2, Trash2, Crop, Pipette } from 'lucide-vue-next'
import {
  CAREER_THEME_PRESETS, CAREER_THEME_FONTS,
  CAREER_THEME_RADII, CAREER_LOGO_STYLES,
  CAREER_LOGO_SCALE_MIN, CAREER_LOGO_SCALE_MAX, CAREER_LOGO_SCALE_STEP, DEFAULT_CAREER_LOGO_SCALE,
  CAREER_LOGO_BACKDROP_PRESETS, DEFAULT_CAREER_LOGO_BACKDROP_STYLE,
  isCareerLogoBackdropColor, isCareerLogoBackdropPreset,
  type CareerTheme, type CareerLogoStyle, type CareerLogoBackdropStyle, type CareerLogoBackdropPreset,
} from '~~/shared/career-site'
import type { ImageEditorOptions } from '~/composables/useImageEditor'
import {
  CONTENT_LANGUAGES, CONTENT_LANGUAGE_NAMES, type ContentLanguage,
} from '~~/shared/content-language'

const { t } = useI18n()
const {
  themePresetMeta,
  fontMeta,
  radiusMeta,
  logoStyleMeta,
  logoBackdropMeta,
} = useCareerBuilderLabels()

/**
 * Right rail "Design" tab: the logo (image + how it is shown) and the theme
 * controls. The logo saves on its own the moment it changes — it is brand
 * identity shared with the job and apply pages, not draft content — while the
 * theme mutates `theme` in place and rides the draft/publish flow.
 */
const props = defineProps<{
  theme: CareerTheme
  disabled?: boolean
  orgName: string
  /** Uploaded career-page logo, else the organization logo, else null. */
  logoUrl: string | null
  /** True when the shown logo is a career-page upload (and can be removed). */
  hasOwnLogo: boolean
  logoStyle: CareerLogoStyle
  /** Logo size as a percent of each slot's default (50-200). */
  logoScale: number
  /** Whether the logo gets a plate behind it. */
  logoBackdrop: boolean
  /** Which plate: a preset keyword, or a custom `#rrggbb` colour. */
  logoBackdropStyle: CareerLogoBackdropStyle
  logoUploading?: boolean
  logoStyleSaving?: boolean
  onUploadLogo: (file: File) => Promise<void>
  onRemoveLogo: () => Promise<void>
  onSetLogoStyle: (style: CareerLogoStyle) => Promise<void>
  onSetLogoScale: (scale: number) => void
  onSetLogoBackdrop: (on: boolean) => Promise<void>
  onSetLogoBackdropStyle: (style: CareerLogoBackdropStyle) => void
  /** The org's candidate-facing content language, or null if never chosen. */
  contentLanguage: ContentLanguage | null
  onSetContentLanguage: (language: ContentLanguage) => Promise<void>
  contentLanguageSaving?: boolean
}>()
const emit = defineEmits<{ changed: [] }>()

// ─────────────────────────────────────────────
// Content language
// ─────────────────────────────────────────────
// Saves immediately rather than riding the draft/publish flow: like the logo,
// it is an org-level fact about how this company talks to candidates, and it
// governs emails that go out whether or not a draft was ever published.
function onContentLanguageChange(e: Event) {
  const value = (e.target as HTMLSelectElement).value
  if (value) props.onSetContentLanguage(value as ContentLanguage)
}

// ─────────────────────────────────────────────
// Logo
// ─────────────────────────────────────────────
const logoInput = ref<HTMLInputElement | null>(null)
const logoError = ref('')
const {
  bindings: editorBindings, edit: editImage, editUrl: editImageUrl,
  apply: applyEdit, cancel: cancelEdit, loadingSource: loadingCropSource,
} = useImageEditor()

/**
 * Editor setup for the logo slot: crops that suit a mark or a wordmark, and an
 * output small enough for the 2 MB logo limit. The upload runs as the editor's
 * submit step, so a failed upload keeps the crop on screen.
 */
function logoEditorOptions(): ImageEditorOptions {
  return {
    title: t('dashboard.careerBuilder.design.cropTitle'),
    description: t('dashboard.careerBuilder.design.cropBody'),
    aspects: [IMAGE_ASPECTS.square, IMAGE_ASPECTS.wordmark, IMAGE_ASPECTS.original],
    initialAspectId: props.logoStyle === 'wordmark' ? 'wordmark' : 'square',
    outputMaxPx: 1200,
    outputMaxBytes: 2 * 1024 * 1024,
    applyLabel: t('dashboard.careerBuilder.design.cropApply'),
    submit: (file) => props.onUploadLogo(file),
  }
}

function onLogoChange(e: Event) {
  const el = e.target as HTMLInputElement
  const file = el.files?.[0]
  el.value = ''
  if (!file) return
  logoError.value = ''
  if (!EDITABLE_IMAGE_TYPES.includes(file.type)) { logoError.value = t('dashboard.careerBuilder.design.errImageType'); return }
  if (file.size > 2 * 1024 * 1024) { logoError.value = t('dashboard.careerBuilder.design.errLogoSize'); return }
  editImage(file, logoEditorOptions())
}

/** Re-crop the logo that is already saved, without re-picking a file. */
async function cropCurrentLogo() {
  if (!props.logoUrl || loadingCropSource.value) return
  logoError.value = ''
  try {
    await editImageUrl(props.logoUrl, { ...logoEditorOptions(), fileName: 'logo' })
  } catch (err: unknown) {
    logoError.value = err instanceof Error ? err.message : t('dashboard.careerBuilder.design.errLogoLoad')
  }
}

async function onRemove() {
  logoError.value = ''
  try {
    await props.onRemoveLogo()
  } catch (err: unknown) {
    const fetchErr = err as { data?: { statusMessage?: string }; message?: string }
    logoError.value = fetchErr.data?.statusMessage ?? fetchErr.message ?? t('dashboard.careerBuilder.design.errLogoRemove')
  }
}

/**
 * The style swatches sit in a fixed 48px row, so they preview a shrunk logo
 * faithfully but never a blown-up one — the live preview shows the real size.
 */
const swatchScale = computed(() => Math.min(props.logoScale, DEFAULT_CAREER_LOGO_SCALE))

function onScaleInput(e: Event) {
  props.onSetLogoScale(Number((e.target as HTMLInputElement).value))
}

// ─────────────────────────────────────────────
// Backdrop plate
// ─────────────────────────────────────────────
/** The accent the plate would take, so the "Accent" swatch shows the real colour. */
const accentSwatch = computed(() => props.theme.accentColor ?? '#4f46e5')

/** How each preset paints its swatch. `auto` is split light/dark; glass is a veil. */
function backdropSwatchStyle(preset: CareerLogoBackdropPreset) {
  switch (preset) {
    case 'auto': return { background: 'linear-gradient(135deg,#ffffff 50%,#0f172a 50%)' }
    case 'white': return { background: '#ffffff' }
    case 'dark': return { background: '#0f172a' }
    case 'accent': return { background: accentSwatch.value }
    case 'glass': return { background: 'linear-gradient(135deg,rgba(148,163,184,0.75),rgba(255,255,255,0.85))' }
  }
}

const customBackdrop = computed(() => (isCareerLogoBackdropColor(props.logoBackdropStyle) ? props.logoBackdropStyle : null))
const activeBackdropPreset = computed<CareerLogoBackdropPreset | null>(() =>
  (isCareerLogoBackdropPreset(props.logoBackdropStyle) ? props.logoBackdropStyle : null))

// The hex field keeps its own text so a half-typed colour doesn't reach the
// preview; it only commits once the value parses.
const backdropHex = ref(customBackdrop.value ?? '')
watch(customBackdrop, (v) => { if (v) backdropHex.value = v })
const backdropHexValid = computed(() =>
  backdropHex.value.trim() === '' || isCareerLogoBackdropColor(backdropHex.value))

function onBackdropHexInput() {
  const value = backdropHex.value.trim()
  if (!value) { props.onSetLogoBackdropStyle(DEFAULT_CAREER_LOGO_BACKDROP_STYLE); return }
  if (isCareerLogoBackdropColor(value)) props.onSetLogoBackdropStyle(value.toLowerCase())
}

const accentPresets = [
  '#1f4ed8', // corporate blue
  '#0f766e', // teal
  '#7c3aed', // violet
  '#db2777', // pink
  '#ea580c', // orange
  '#16a34a', // green
  '#0f172a', // near-black
  '#b91c1c', // red
]

const hexInput = ref(props.theme.accentColor ?? '')
watch(() => props.theme.accentColor, (v) => { hexInput.value = v ?? '' })
const hexValid = computed(() => hexInput.value.trim() === '' || /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(hexInput.value.trim()))

/**
 * `<input type="color">` only accepts a full `#rrggbb`, so shorthand typed into
 * the hex field (`#abc`) is expanded before it reaches the picker — otherwise
 * the picker silently falls back to black.
 */
const accentPickerValue = computed(() => {
  const v = accentSwatch.value
  return /^#[0-9a-fA-F]{3}$/.test(v) ? `#${[...v.slice(1)].map(c => c + c).join('')}` : v
})

function setAccent(v: string | null) {
  props.theme.accentColor = v
  emit('changed')
}
function onHexInput() {
  if (!hexValid.value) return
  setAccent(hexInput.value.trim() || null)
}

/** Native picker always hands back a `#rrggbb`, so it can commit on every drag step. */
function onPickAccent(e: Event) {
  setAccent((e.target as HTMLInputElement).value.toLowerCase())
}
</script>

<template>
  <div class="space-y-5 p-4">
    <!-- Content language.
         First, and not buried under "advanced": it is the one setting on this
         panel a page is broken without. It tells assistive technology which
         voice to read the page in (WCAG 3.1.1) and decides which language
         candidates get their emails in, including the consent-withdrawal link
         on the talent-bank reminder. -->
    <div id="career-content-language">
      <p class="mb-2 text-xs font-medium text-surface-700 dark:text-surface-300">
        {{ $t('dashboard.careerBuilder.design.contentLanguage') }}
      </p>
      <div class="rounded-xl border border-surface-200 dark:border-surface-800 p-3">
        <label for="career-content-language-select" class="sr-only">
          {{ $t('dashboard.careerBuilder.design.contentLanguage') }}
        </label>
        <select
          id="career-content-language-select"
          class="w-full rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 px-2.5 py-1.5 text-xs text-surface-800 dark:text-surface-200 disabled:opacity-50"
          :value="contentLanguage ?? ''"
          :disabled="disabled || contentLanguageSaving"
          @change="onContentLanguageChange"
        >
          <!-- Only offered while unset, so "not chosen" can never be
               re-selected as if it were an answer. -->
          <option v-if="!contentLanguage" value="" disabled>
            {{ $t('dashboard.careerBuilder.design.contentLanguageUnset') }}
          </option>
          <option v-for="code in CONTENT_LANGUAGES" :key="code" :value="code">
            {{ CONTENT_LANGUAGE_NAMES[code] }}
          </option>
        </select>
        <p class="mt-1.5 text-2xs leading-snug text-surface-500 dark:text-surface-400">
          {{ $t('dashboard.careerBuilder.design.contentLanguageHint') }}
        </p>
      </div>
    </div>

    <!-- Logo -->
    <div id="career-logo">
      <p class="mb-2 text-xs font-medium text-surface-700 dark:text-surface-300">{{ $t('dashboard.careerBuilder.design.logo') }}</p>
      <div class="rounded-xl border border-surface-200 dark:border-surface-800 p-3">
        <div class="flex items-center gap-3">
          <div
            class="flex h-14 min-w-14 max-w-36 shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-white px-2 dark:bg-surface-800"
            :class="logoUrl ? 'border-surface-200 dark:border-surface-700' : 'border-dashed border-surface-300 dark:border-surface-600'"
          >
            <img v-if="logoUrl" :src="logoUrl" :alt="$t('dashboard.careerBuilder.design.logo')" class="max-h-10 w-auto max-w-full object-contain">
            <ImageUp v-else class="size-5 text-surface-300" />
          </div>
          <div class="flex min-w-0 flex-col items-start gap-1.5">
            <button
              type="button"
              :disabled="disabled || logoUploading"
              class="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors disabled:opacity-50"
              :class="logoUrl
                ? 'border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 text-surface-600 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-700'
                : 'bg-brand-600 text-white hover:bg-brand-700'"
              @click="logoInput?.click()"
            >
              <Loader2 v-if="logoUploading" class="size-3.5 animate-spin" />
              <ImageUp v-else class="size-3.5" />
              {{ logoUploading ? $t('dashboard.actions.uploading') : (logoUrl ? $t('dashboard.careerBuilder.design.replaceLogo') : $t('dashboard.careerBuilder.design.uploadLogo')) }}
            </button>
            <input ref="logoInput" type="file" accept="image/png,image/jpeg,image/webp" class="hidden" :disabled="disabled || logoUploading" @change="onLogoChange">
            <button
              v-if="hasOwnLogo"
              type="button"
              class="inline-flex items-center gap-1 text-xs text-surface-500 hover:text-brand-600 disabled:opacity-50 dark:text-surface-400 dark:hover:text-brand-400"
              :disabled="disabled || logoUploading || loadingCropSource"
              @click="cropCurrentLogo"
            >
              <Loader2 v-if="loadingCropSource" class="size-3 animate-spin" />
              <Crop v-else class="size-3" />
              {{ loadingCropSource ? $t('dashboard.actions.loading') : $t('dashboard.careerBuilder.design.cropCurrent') }}
            </button>
            <button
              v-if="hasOwnLogo"
              type="button"
              class="inline-flex items-center gap-1 text-xs text-surface-400 hover:text-danger-600 disabled:opacity-50"
              :disabled="disabled || logoUploading"
              @click="onRemove"
            >
              <Trash2 class="size-3" /> {{ $t('dashboard.careerBuilder.design.remove') }}
            </button>
          </div>
        </div>
        <p v-if="logoError" class="mt-2 text-2xs text-danger-600">{{ logoError }}</p>
        <p v-else-if="!logoUrl" class="mt-2 text-2xs text-surface-400">
          {{ $t('dashboard.careerBuilder.design.logoHint') }}
        </p>
        <p v-else class="mt-2 text-2xs text-surface-400">
          {{ $t('dashboard.careerBuilder.design.logoHintShort') }}
        </p>

        <!-- How the logo is shown -->
        <p class="mb-1.5 mt-3 text-xs font-medium text-surface-700 dark:text-surface-300">{{ $t('dashboard.careerBuilder.design.showAs') }}</p>
        <div class="space-y-1.5" role="radiogroup" :aria-label="$t('dashboard.careerBuilder.design.ariaLogoStyle')">
          <button
            v-for="s in CAREER_LOGO_STYLES"
            :key="s"
            type="button"
            role="radio"
            :aria-checked="logoStyle === s"
            :disabled="disabled || logoStyleSaving"
            class="flex w-full flex-col gap-2 rounded-lg border p-2.5 text-left transition-colors disabled:opacity-60"
            :class="logoStyle === s
              ? 'border-brand-500 bg-brand-50 dark:bg-brand-950/40'
              : 'border-surface-200 dark:border-surface-700 hover:bg-surface-50 dark:hover:bg-surface-800'"
            @click="onSetLogoStyle(s)"
          >
            <!-- What this option looks like, with the real logo and name -->
            <span class="flex h-12 w-full items-center overflow-hidden rounded-md bg-white px-3 text-surface-900 ring-1 ring-surface-200 dark:bg-surface-800 dark:text-surface-100 dark:ring-surface-700">
              <CareerSiteBrand
                :name="orgName" :logo="logoUrl" :logo-style="s"
                :logo-scale="swatchScale" :logo-backdrop="logoBackdrop" :logo-backdrop-style="logoBackdropStyle"
                :theme="theme" size="sm" surface="plain"
              />
            </span>
            <span class="min-w-0">
              <span class="block text-xs font-semibold text-surface-900 dark:text-surface-100">{{ logoStyleMeta[s].label }}</span>
              <span class="mt-0.5 block text-3xs leading-snug text-surface-500 dark:text-surface-400">{{ logoStyleMeta[s].description }}</span>
            </span>
          </button>
        </div>
        <p v-if="!logoUrl && logoStyle === 'wordmark'" class="mt-1.5 text-2xs text-amber-600 dark:text-amber-400">
          {{ $t('dashboard.careerBuilder.design.uploadLogoFirst') }}
        </p>

        <!-- Size -->
        <div v-if="logoUrl && logoStyle !== 'name'" class="mt-3">
          <div class="mb-1.5 flex items-baseline justify-between">
            <p class="text-xs font-medium text-surface-700 dark:text-surface-300">{{ $t('dashboard.careerBuilder.design.size') }}</p>
            <span class="text-2xs tabular-nums text-surface-400">{{ logoScale }}%</span>
          </div>
          <div class="flex items-center gap-2">
            <input
              type="range"
              :min="CAREER_LOGO_SCALE_MIN"
              :max="CAREER_LOGO_SCALE_MAX"
              :step="CAREER_LOGO_SCALE_STEP"
              :value="logoScale"
              :disabled="disabled"
              class="h-1.5 w-full appearance-none rounded-full bg-surface-200 accent-brand-600 disabled:opacity-50 dark:bg-surface-700"
              :aria-label="$t('dashboard.careerBuilder.design.ariaLogoSize')"
              @input="onScaleInput"
            >
            <button
              v-if="logoScale !== DEFAULT_CAREER_LOGO_SCALE"
              type="button"
              class="shrink-0 text-2xs text-surface-400 hover:text-surface-600 dark:hover:text-surface-200"
              :disabled="disabled"
              @click="onSetLogoScale(DEFAULT_CAREER_LOGO_SCALE)"
            >
              {{ $t('dashboard.careerBuilder.design.reset') }}
            </button>
          </div>
        </div>

        <!-- Backdrop -->
        <div v-if="logoUrl && logoStyle !== 'name'" class="mt-3 flex items-start justify-between gap-3">
          <div class="min-w-0">
            <p class="text-xs font-medium text-surface-700 dark:text-surface-300">{{ $t('dashboard.careerBuilder.design.backdrop') }}</p>
            <p class="mt-0.5 text-2xs leading-snug text-surface-400">
              {{ $t('dashboard.careerBuilder.design.backdropHint') }}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            :aria-checked="logoBackdrop"
            :aria-label="$t('dashboard.careerBuilder.design.ariaLogoBackdrop')"
            :disabled="disabled"
            class="relative mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-50"
            :class="logoBackdrop ? 'bg-brand-600' : 'bg-surface-300 dark:bg-surface-700'"
            @click="onSetLogoBackdrop(!logoBackdrop)"
          >
            <span class="inline-block size-4 transform rounded-full bg-white shadow transition-transform" :class="logoBackdrop ? 'translate-x-4' : 'translate-x-0.5'" />
          </button>
        </div>

        <!-- Which plate. White is wrong for a white logo, so it is a choice. -->
        <div v-if="logoUrl && logoStyle !== 'name' && logoBackdrop" class="mt-2.5">
          <div class="grid grid-cols-3 gap-1.5" role="radiogroup" :aria-label="$t('dashboard.careerBuilder.design.ariaBackdropColor')">
            <button
              v-for="b in CAREER_LOGO_BACKDROP_PRESETS"
              :key="b"
              type="button"
              role="radio"
              :aria-checked="activeBackdropPreset === b"
              :disabled="disabled"
              :title="logoBackdropMeta[b].description"
              class="flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-left transition-colors disabled:opacity-50"
              :class="activeBackdropPreset === b
                ? 'border-brand-500 bg-brand-50 dark:bg-brand-950/40'
                : 'border-surface-200 dark:border-surface-700 hover:bg-surface-50 dark:hover:bg-surface-800'"
              @click="onSetLogoBackdropStyle(b)"
            >
              <span class="size-4 shrink-0 rounded-full ring-1 ring-black/10 dark:ring-white/20" :style="backdropSwatchStyle(b)" />
              <span class="truncate text-2xs font-medium text-surface-700 dark:text-surface-200">{{ logoBackdropMeta[b].label }}</span>
            </button>
          </div>
          <div class="mt-1.5 flex items-center gap-2">
            <span
              class="size-7 shrink-0 rounded-md ring-1 ring-black/10 dark:ring-white/20"
              :class="customBackdrop ? 'ring-2 ring-brand-500' : ''"
              :style="{ backgroundColor: customBackdrop ?? 'transparent' }"
            />
            <input
              v-model="backdropHex"
              type="text"
              :placeholder="$t('dashboard.careerBuilder.design.phCustomHex')"
              :disabled="disabled"
              :aria-label="$t('dashboard.careerBuilder.design.ariaCustomBackdropColor')"
              class="w-32 rounded-lg border bg-white dark:bg-surface-800 px-2.5 py-1.5 text-xs font-mono text-surface-900 dark:text-surface-100 focus:outline-none focus:ring-2 focus:ring-brand-500 transition-colors"
              :class="backdropHexValid ? 'border-surface-200 dark:border-surface-700' : 'border-danger-400'"
              @input="onBackdropHexInput"
            >
            <button
              v-if="customBackdrop"
              type="button"
              class="text-2xs text-surface-400 hover:text-surface-600 dark:hover:text-surface-200"
              :disabled="disabled"
              @click="backdropHex = ''; onSetLogoBackdropStyle(DEFAULT_CAREER_LOGO_BACKDROP_STYLE)"
            >
              {{ $t('dashboard.careerBuilder.design.reset') }}
            </button>
          </div>
          <p v-if="!backdropHexValid" class="mt-1 text-2xs text-danger-600">{{ $t('dashboard.careerBuilder.design.hexHintBackdrop') }}</p>
          <p v-else-if="activeBackdropPreset" class="mt-1 text-2xs leading-snug text-surface-400">
            {{ logoBackdropMeta[activeBackdropPreset].description }}
          </p>
          <p v-else class="mt-1 text-2xs leading-snug text-surface-400">
            {{ $t('dashboard.careerBuilder.design.backdropCustomHint') }}
          </p>
        </div>
      </div>
    </div>

    <ImageEditor v-bind="editorBindings" @close="cancelEdit" @apply="applyEdit" />

    <!-- Style preset -->
    <div>
      <p class="mb-2 text-xs font-medium text-surface-700 dark:text-surface-300">{{ $t('dashboard.careerBuilder.design.style') }}</p>
      <div class="grid grid-cols-2 gap-2">
        <button
          v-for="p in CAREER_THEME_PRESETS"
          :key="p"
          type="button"
          :disabled="disabled"
          class="rounded-xl border p-3 text-left transition-colors"
          :class="theme.preset === p
            ? 'border-brand-500 bg-brand-50 dark:bg-brand-950/40'
            : 'border-surface-200 dark:border-surface-700 hover:bg-surface-50 dark:hover:bg-surface-800'"
          @click="theme.preset = p; emit('changed')"
        >
          <span class="block text-xs font-semibold text-surface-900 dark:text-surface-100">{{ themePresetMeta[p].label }}</span>
          <span class="mt-0.5 block text-3xs leading-snug text-surface-500 dark:text-surface-400">{{ themePresetMeta[p].description }}</span>
        </button>
      </div>
    </div>

    <!-- Appearance -->
    <div>
      <p class="mb-2 text-xs font-medium text-surface-700 dark:text-surface-300">{{ $t('dashboard.careerBuilder.design.appearance') }}</p>
      <div class="grid grid-cols-2 gap-1.5">
        <button
          type="button"
          :disabled="disabled"
          class="inline-flex items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors"
          :class="theme.appearance === 'light' ? 'border-brand-500 bg-brand-50 dark:bg-brand-950/40 text-brand-700 dark:text-brand-300' : 'border-surface-200 dark:border-surface-700 text-surface-600 dark:text-surface-300'"
          @click="theme.appearance = 'light'; emit('changed')"
        >
          <Sun class="size-3.5" /> {{ $t('dashboard.careerBuilder.design.light') }}
        </button>
        <button
          type="button"
          :disabled="disabled"
          class="inline-flex items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors"
          :class="theme.appearance === 'dark' ? 'border-brand-500 bg-brand-50 dark:bg-brand-950/40 text-brand-700 dark:text-brand-300' : 'border-surface-200 dark:border-surface-700 text-surface-600 dark:text-surface-300'"
          @click="theme.appearance = 'dark'; emit('changed')"
        >
          <Moon class="size-3.5" /> {{ $t('dashboard.careerBuilder.design.dark') }}
        </button>
      </div>
    </div>

    <!-- Accent -->
    <div>
      <p class="mb-2 text-xs font-medium text-surface-700 dark:text-surface-300">{{ $t('dashboard.careerBuilder.design.accentColor') }}</p>
      <div class="flex flex-wrap items-center gap-2">
        <button
          v-for="c in accentPresets"
          :key="c"
          type="button"
          :disabled="disabled"
          class="size-7 rounded-full border-2 transition-transform hover:scale-110"
          :class="theme.accentColor === c ? 'border-surface-900 dark:border-white' : 'border-transparent'"
          :style="{ backgroundColor: c }"
          :aria-label="$t('dashboard.careerBuilder.design.ariaAccent', { color: c })"
          @click="setAccent(theme.accentColor === c ? null : c)"
        />
      </div>
      <div class="mt-2 flex items-center gap-2">
        <!-- The swatch is the picker: click it for the OS colour wheel, or type a hex beside it. -->
        <label
          class="relative size-7 shrink-0 rounded-md border border-surface-200 transition-transform dark:border-surface-700"
          :class="disabled ? 'opacity-50' : 'cursor-pointer hover:scale-105'"
          :style="{ backgroundColor: accentSwatch }"
          :title="$t('dashboard.careerBuilder.design.pickAccentTitle', { color: accentPickerValue })"
        >
          <Pipette class="pointer-events-none absolute inset-0 m-auto size-3.5 text-white mix-blend-difference" />
          <input
            type="color"
            :value="accentPickerValue"
            :disabled="disabled"
            :aria-label="$t('dashboard.careerBuilder.design.ariaPickAccent')"
            class="absolute inset-0 size-full opacity-0 disabled:cursor-default"
            @input="onPickAccent"
          >
        </label>
        <input
          v-model="hexInput"
          type="text"
          placeholder="#1f4ed8"
          :disabled="disabled"
          class="w-28 rounded-lg border bg-white dark:bg-surface-800 px-2.5 py-1.5 text-sm font-mono text-surface-900 dark:text-surface-100 focus:outline-none focus:ring-2 focus:ring-brand-500 transition-colors"
          :class="hexValid ? 'border-surface-200 dark:border-surface-700' : 'border-danger-400'"
          @input="onHexInput"
        >
        <button v-if="theme.accentColor" type="button" class="text-xs text-surface-400 hover:text-surface-600" :disabled="disabled" @click="setAccent(null)">{{ $t('dashboard.careerBuilder.design.reset') }}</button>
      </div>
      <p v-if="!hexValid" class="mt-1 text-2xs text-danger-600">{{ $t('dashboard.careerBuilder.design.hexHintAccent') }}</p>
    </div>

    <!-- Typography -->
    <div>
      <p class="mb-2 text-xs font-medium text-surface-700 dark:text-surface-300">{{ $t('dashboard.careerBuilder.design.typography') }}</p>
      <div class="space-y-1.5">
        <button
          v-for="f in CAREER_THEME_FONTS"
          :key="f"
          type="button"
          :disabled="disabled"
          class="flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left transition-colors"
          :class="theme.font === f ? 'border-brand-500 bg-brand-50 dark:bg-brand-950/40' : 'border-surface-200 dark:border-surface-700 hover:bg-surface-50 dark:hover:bg-surface-800'"
          @click="theme.font = f; emit('changed')"
        >
          <span class="text-xs font-medium text-surface-700 dark:text-surface-200">{{ fontMeta[f].label }}</span>
          <span class="text-base text-surface-900 dark:text-surface-100" :style="{ fontFamily: fontMeta[f].heading }">Aa</span>
        </button>
      </div>
    </div>

    <!-- Corners -->
    <div>
      <p class="mb-2 text-xs font-medium text-surface-700 dark:text-surface-300">{{ $t('dashboard.careerBuilder.design.corners') }}</p>
      <div class="grid grid-cols-3 gap-1.5">
        <button
          v-for="r in CAREER_THEME_RADII"
          :key="r"
          type="button"
          :disabled="disabled"
          class="flex flex-col items-center gap-1.5 rounded-lg border px-2 py-2 text-xs font-medium transition-colors"
          :class="theme.radius === r ? 'border-brand-500 bg-brand-50 dark:bg-brand-950/40 text-brand-700 dark:text-brand-300' : 'border-surface-200 dark:border-surface-700 text-surface-600 dark:text-surface-300'"
          @click="theme.radius = r; emit('changed')"
        >
          <span class="block h-5 w-8 border-2 border-current" :style="{ borderRadius: radiusMeta[r].value }" />
          {{ radiusMeta[r].label }}
        </button>
      </div>
    </div>
  </div>
</template>
