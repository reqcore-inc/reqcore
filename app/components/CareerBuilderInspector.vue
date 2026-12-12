<script setup lang="ts">
import {
  Plus, Trash2, ChevronUp, ChevronDown, ImageUp, Loader2, X, Crop, Image as ImageIcon, CircleCheck, CircleAlert,
} from 'lucide-vue-next'
import {
  CAREER_LIMITS, CAREER_ICON_NAMES, HERO_LAYOUTS, VIDEO_LAYOUTS, JOBS_GROUP_BY, createId, parseCareerVideoUrl,
  type CareerSection, type CareerIconName, type IconItem,
} from '~~/shared/career-site'
import type { CareerLibraryAsset } from '~/composables/useCareerPage'
import type { ImageEditorOptions } from '~/composables/useImageEditor'

const { hasPage } = useEdition()

const { t } = useI18n()
// The job page's apply button defaults to "Apply for this job" or, in a grants
// workspace, "Apply for this grant"; the placeholder shows which.
const { tw } = useAwardTerms()
const defaultApplyLabel = computed(() => tw('jobs.premium.applyForThisJob'))
const { sectionMeta } = useCareerBuilderLabels()

/**
 * Right rail "Content" tab: the field editor for the selected section. The
 * section object is reactive and mutated in place; the parent watches the
 * content tree and autosaves.
 */
const props = withDefaults(defineProps<{
  section: CareerSection | null
  library: CareerLibraryAsset[]
  libraryMap: Record<string, { url: string; alt: string }>
  /**
   * Hero banner slot (managed outside the draft, persists immediately). Only
   * the career page has one — the job page builder never selects a hero
   * section, so it leaves these at their defaults.
   */
  bannerUrl?: string | null
  bannerPosition?: number
  bannerUploading?: boolean
  disabled?: boolean
  uploadLibraryImage: (file: File) => Promise<CareerLibraryAsset>
  deleteLibraryImage: (id: string) => Promise<void>
  setLibraryImageAlt: (id: string, alt: string | null) => Promise<void>
}>(), {
  bannerUrl: null,
  bannerPosition: 50,
  bannerUploading: false,
  disabled: false,
})

const emit = defineEmits<{
  changed: []
  'upload-banner': [file: File]
  'remove-banner': []
  'update:bannerPosition': [value: number]
}>()

const btnCls = 'inline-flex items-center gap-1.5 rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 px-2.5 py-1.5 text-xs font-medium text-surface-600 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed'

function touched() {
  emit('changed')
}

// ── Media picker wiring ─────────────────────────────────────
const picker = reactive<{ open: boolean; onPick: ((id: string) => void) | null; selected: string[] }>({
  open: false, onPick: null, selected: [],
})
function pickImage(selected: string[], onPick: (id: string) => void) {
  picker.selected = selected
  picker.onPick = onPick
  picker.open = true
}
function onPicked(id: string) {
  picker.onPick?.(id)
  picker.open = false
  touched()
}
/** Gallery "add photo": appends a picked image, skipping duplicates and the cap. */
function addGalleryImage(id: string) {
  if (props.section?.type !== 'gallery') return
  const images = props.section.data.imageAssetIds
  if (!images.includes(id) && images.length < CAREER_LIMITS.maxGalleryImages) images.push(id)
}

// ── List item helpers (values / perks / stats / testimonials) ──
function moveItem<T>(list: T[], index: number, dir: -1 | 1) {
  const target = index + dir
  if (target < 0 || target >= list.length) return
  const [item] = list.splice(index, 1)
  if (item === undefined) return
  list.splice(target, 0, item)
  touched()
}
function removeItem<T>(list: T[], index: number) {
  list.splice(index, 1)
  touched()
}
function addIconItem(list: IconItem[], icon: CareerIconName = 'sparkles') {
  if (list.length >= CAREER_LIMITS.maxItems) return
  list.push({ id: createId(), icon, title: '', text: '' })
  touched()
}

// ── Icon picker (one open at a time) ────────────────────────
const iconPickerFor = ref<string | null>(null)
function setIcon(item: IconItem, icon: CareerIconName) {
  item.icon = icon
  iconPickerFor.value = null
  touched()
}

// ── Hero banner slot ────────────────────────────────────────
const bannerInput = ref<HTMLInputElement | null>(null)
const bannerError = ref('')
const {
  bindings: editorBindings, edit: editImage, editUrl: editImageUrl,
  apply: applyEdit, cancel: cancelEdit, loadingSource: loadingBannerSource,
} = useImageEditor()

/** Crop shapes that suit a hero band; 2400px matches what the server keeps. */
function bannerEditorOptions(): ImageEditorOptions {
  return {
    title: t('dashboard.careerBuilder.inspector.cropTitle'),
    description: t('dashboard.careerBuilder.inspector.cropBody'),
    aspects: [IMAGE_ASPECTS.banner, IMAGE_ASPECTS.ultrawide, IMAGE_ASPECTS.widescreen, IMAGE_ASPECTS.original],
    outputMaxPx: 2400,
    outputMaxBytes: 8 * 1024 * 1024,
    applyLabel: t('dashboard.careerBuilder.inspector.cropApply'),
  }
}

async function onBannerChange(e: Event) {
  const el = e.target as HTMLInputElement
  const file = el.files?.[0]
  el.value = ''
  if (!file) return
  bannerError.value = ''
  if (!EDITABLE_IMAGE_TYPES.includes(file.type)) { bannerError.value = t('dashboard.careerBuilder.inspector.errImageType'); return }
  if (file.size > 15 * 1024 * 1024) { bannerError.value = t('dashboard.careerBuilder.inspector.errImageSize'); return }
  const edited = await editImage(file, bannerEditorOptions())
  if (edited) emit('upload-banner', edited)
}

/** Re-crop the hero image that is already saved. */
async function cropCurrentBanner() {
  if (!props.bannerUrl || loadingBannerSource.value) return
  bannerError.value = ''
  try {
    const edited = await editImageUrl(props.bannerUrl, { ...bannerEditorOptions(), fileName: 'hero' })
    if (edited) emit('upload-banner', edited)
  } catch (err: unknown) {
    bannerError.value = err instanceof Error ? err.message : t('dashboard.careerBuilder.inspector.errImageLoad')
  }
}

const heroLayoutLabels = computed<Record<(typeof HERO_LAYOUTS)[number], string>>(() => ({
  cover: t('dashboard.careerBuilder.inspector.heroCover'),
  split: t('dashboard.careerBuilder.inspector.heroSplit'),
  centered: t('dashboard.careerBuilder.inspector.heroCentered'),
}))

// ── Roles list ──────────────────────────────────────────────
const groupByLabels = computed<Record<(typeof JOBS_GROUP_BY)[number], string>>(() => ({
  none: t('dashboard.careerBuilder.inspector.groupByNone'),
  department: t('dashboard.careerBuilder.inspector.groupByDepartment'),
}))

// ── Video ───────────────────────────────────────────────────
const videoLayoutLabels = computed<Record<(typeof VIDEO_LAYOUTS)[number], string>>(() => ({
  wide: t('dashboard.careerBuilder.inspector.videoWide'),
  split: t('dashboard.careerBuilder.inspector.videoSplit'),
}))
const videoProviderLabels = { youtube: 'YouTube', vimeo: 'Vimeo' } as const
/**
 * Bound rather than written inline: vue-tsc 3.3.12 rewrites a `//` inside a
 * static attribute as a block comment and leaves a stray comment terminator
 * behind, which breaks type narrowing for the rest of the template.
 */
const ctaLinkHint = '#jobs scrolls to your roles. Otherwise use an https:// link or mailto: address.'
/** What the pasted link resolves to, so the editor can confirm or warn before publish. */
const videoEmbed = computed(() => (props.section?.type === 'video' ? parseCareerVideoUrl(props.section.data.url) : null))
const videoUrlInvalid = computed(() => props.section?.type === 'video' && props.section.data.url.trim() !== '' && !videoEmbed.value)
</script>

<template>
  <div v-if="!section" class="px-4 py-10 text-center text-sm text-surface-400">
    {{ $t('dashboard.careerBuilder.inspector.selectSection') }}
  </div>

  <div v-else class="space-y-5 p-4">
    <div>
      <p class="text-3xs font-semibold uppercase tracking-wide text-surface-400">{{ $t('dashboard.careerBuilder.inspector.editing') }}</p>
      <h2 class="text-sm font-semibold text-surface-900 dark:text-surface-100">{{ sectionMeta[section.type].label }}</h2>
      <p class="text-xs text-surface-500 dark:text-surface-400">{{ sectionMeta[section.type].description }}</p>
    </div>

    <!-- ── Hero ─────────────────────────────────────────────── -->
    <template v-if="section.type === 'hero'">
      <CareerBuilderField :label="$t('dashboard.careerBuilder.inspector.labelHeadline')" :count="section.data.headline.length" :max="140">
        <input v-model="section.data.headline" type="text" maxlength="140" class="input" :disabled="disabled" :placeholder="$t('dashboard.careerBuilder.inspector.phHeadline')" @input="touched">
      </CareerBuilderField>
      <CareerBuilderField :label="$t('dashboard.careerBuilder.inspector.labelIntro')" :count="section.data.subheadline.length" :max="CAREER_LIMITS.intro">
        <textarea v-model="section.data.subheadline" rows="3" :maxlength="CAREER_LIMITS.intro" class="input resize-y" :disabled="disabled" :placeholder="$t('dashboard.careerBuilder.inspector.phIntro')" @input="touched" />
      </CareerBuilderField>
      <CareerBuilderField :label="$t('dashboard.careerBuilder.inspector.labelButtonLabel')" :count="section.data.ctaLabel.length" :max="CAREER_LIMITS.cta">
        <input v-model="section.data.ctaLabel" type="text" :maxlength="CAREER_LIMITS.cta" class="input" :disabled="disabled" :placeholder="$t('dashboard.careerBuilder.inspector.phButtonLabel')" @input="touched">
      </CareerBuilderField>

      <CareerBuilderField :label="$t('dashboard.careerBuilder.inspector.labelLayout')">
        <div class="grid grid-cols-3 gap-1.5">
          <button
            v-for="l in HERO_LAYOUTS"
            :key="l"
            type="button"
            :disabled="disabled"
            class="rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors"
            :class="section.data.layout === l
              ? 'border-brand-500 bg-brand-50 dark:bg-brand-950/40 text-brand-700 dark:text-brand-300'
              : 'border-surface-200 dark:border-surface-700 text-surface-600 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-800'"
            @click="section.data.layout = l; touched()"
          >
            {{ heroLayoutLabels[l] }}
          </button>
        </div>
      </CareerBuilderField>

      <label class="flex items-center justify-between gap-3">
        <span class="text-xs font-medium text-surface-700 dark:text-surface-300">{{ $t('dashboard.careerBuilder.inspector.showLogoInHero') }}</span>
        <button
          type="button"
          role="switch"
          :aria-checked="section.data.showLogo"
          :disabled="disabled"
          class="relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-50"
          :class="section.data.showLogo ? 'bg-brand-600' : 'bg-surface-300 dark:bg-surface-700'"
          @click="section.data.showLogo = !section.data.showLogo; touched()"
        >
          <span class="inline-block size-4 transform rounded-full bg-white shadow transition-transform" :class="section.data.showLogo ? 'translate-x-4' : 'translate-x-0.5'" />
        </button>
      </label>

      <!-- Hero image (banner slot) -->
      <div>
        <p class="mb-1.5 text-xs font-medium text-surface-700 dark:text-surface-300">{{ $t('dashboard.careerBuilder.inspector.heroImage') }}</p>
        <div class="overflow-hidden rounded-xl border border-surface-200 dark:border-surface-700 bg-surface-50 dark:bg-surface-800">
          <div class="flex aspect-[16/7] w-full items-center justify-center">
            <img v-if="bannerUrl" :src="bannerUrl" :alt="$t('dashboard.careerBuilder.inspector.heroImage')" class="size-full object-cover" :style="{ objectPosition: `center ${bannerPosition}%` }">
            <ImageUp v-else class="size-6 text-surface-300" />
          </div>
        </div>
        <div class="mt-2 flex items-center gap-2">
          <button type="button" :class="btnCls" :disabled="disabled || bannerUploading" @click="bannerInput?.click()">
            <Loader2 v-if="bannerUploading" class="size-3.5 animate-spin" />
            <ImageUp v-else class="size-3.5" />
            {{ bannerUrl ? $t('dashboard.careerBuilder.inspector.replace') : $t('dashboard.careerBuilder.inspector.upload') }}
          </button>
          <input ref="bannerInput" type="file" accept="image/png,image/jpeg,image/webp" class="hidden" :disabled="disabled || bannerUploading" @change="onBannerChange">
          <button
            v-if="bannerUrl"
            type="button"
            class="inline-flex items-center gap-1 text-xs text-surface-500 hover:text-brand-600 disabled:opacity-50 dark:text-surface-400 dark:hover:text-brand-400"
            :disabled="disabled || bannerUploading || loadingBannerSource"
            @click="cropCurrentBanner"
          >
            <Loader2 v-if="loadingBannerSource" class="size-3 animate-spin" />
            <Crop v-else class="size-3" />
            {{ loadingBannerSource ? $t('dashboard.actions.loading') : $t('dashboard.careerBuilder.inspector.cropCurrent') }}
          </button>
          <button v-if="bannerUrl" type="button" class="inline-flex items-center gap-1 text-xs text-surface-400 hover:text-danger-600 disabled:opacity-50" :disabled="disabled || bannerUploading" @click="emit('remove-banner')">
            <Trash2 class="size-3" /> {{ $t('dashboard.careerBuilder.inspector.remove') }}
          </button>
        </div>
        <p v-if="bannerError" class="mt-2 text-2xs text-danger-600">{{ bannerError }}</p>
        <p class="mt-1 text-2xs text-surface-400">{{ $t('dashboard.careerBuilder.inspector.uploadHint') }}</p>

        <div v-if="bannerUrl" class="mt-3 space-y-3">
          <div>
            <div class="flex items-center justify-between">
              <label for="cb-banner-pos" class="text-2xs font-medium text-surface-600 dark:text-surface-300">{{ $t('dashboard.careerBuilder.inspector.focalPoint') }}</label>
              <button v-if="bannerPosition !== 50" type="button" class="text-2xs text-surface-400 hover:text-surface-600" :disabled="disabled" @click="emit('update:bannerPosition', 50)">{{ $t('dashboard.careerBuilder.inspector.center') }}</button>
            </div>
            <input id="cb-banner-pos" type="range" min="0" max="100" step="1" :value="bannerPosition" :disabled="disabled" class="mt-1 w-full accent-brand-600" @input="emit('update:bannerPosition', Number(($event.target as HTMLInputElement).value))">
          </div>
          <div v-if="section.data.layout === 'cover'">
            <div class="flex items-center justify-between">
              <label for="cb-overlay" class="text-2xs font-medium text-surface-600 dark:text-surface-300">{{ $t('dashboard.careerBuilder.inspector.darkenImage') }}</label>
              <span class="text-2xs tabular-nums text-surface-400">{{ section.data.overlay }}%</span>
            </div>
            <input id="cb-overlay" v-model.number="section.data.overlay" type="range" min="0" max="80" step="5" :disabled="disabled" class="mt-1 w-full accent-brand-600" @input="touched">
          </div>
        </div>
      </div>
    </template>

    <!-- ── About ───────────────────────────────────────────── -->
    <template v-else-if="section.type === 'about'">
      <CareerBuilderField :label="$t('dashboard.careerBuilder.inspector.labelTitle')" :count="section.data.title.length" :max="CAREER_LIMITS.title">
        <input v-model="section.data.title" type="text" :maxlength="CAREER_LIMITS.title" class="input" :disabled="disabled" @input="touched">
      </CareerBuilderField>
      <CareerBuilderField :label="$t('dashboard.careerBuilder.inspector.labelBody')" hint="Markdown: **bold**, lists with -, headings with ##." :count="section.data.body.length" :max="CAREER_LIMITS.body">
        <textarea v-model="section.data.body" rows="10" :maxlength="CAREER_LIMITS.body" class="input resize-y font-mono text-xs leading-relaxed" :disabled="disabled" @input="touched" />
      </CareerBuilderField>
      <div>
        <p class="mb-1.5 text-xs font-medium text-surface-700 dark:text-surface-300">{{ $t('dashboard.careerBuilder.inspector.image') }}</p>
        <div class="flex items-center gap-3">
          <div class="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-surface-200 dark:border-surface-700 bg-surface-50 dark:bg-surface-800">
            <img v-if="section.data.imageAssetId && libraryMap[section.data.imageAssetId]" :src="libraryMap[section.data.imageAssetId]!.url" alt="" class="size-full object-cover">
            <ImageIcon v-else class="size-5 text-surface-300" />
          </div>
          <div class="flex flex-col gap-1.5">
            <button type="button" :class="btnCls" :disabled="disabled" @click="pickImage(section.data.imageAssetId ? [section.data.imageAssetId] : [], (id) => { (section as Extract<CareerSection, { type: 'about' }>).data.imageAssetId = id })">
              <ImageIcon class="size-3.5" /> {{ section.data.imageAssetId ? $t('dashboard.careerBuilder.inspector.change') : $t('dashboard.careerBuilder.inspector.chooseImage') }}
            </button>
            <button v-if="section.data.imageAssetId" type="button" class="inline-flex items-center gap-1 text-xs text-surface-400 hover:text-danger-600" :disabled="disabled" @click="section.data.imageAssetId = null; touched()">
              <X class="size-3" /> {{ $t('dashboard.careerBuilder.inspector.remove') }}
            </button>
          </div>
        </div>
        <!-- "None" is the explicit way to run the section without a photo; left/right pick the side and open the picker when nothing is chosen yet. -->
        <div class="mt-3 grid grid-cols-3 gap-1.5">
          <button
            v-for="opt in ([
              { key: 'none', label: $t('dashboard.careerBuilder.inspector.imageNone') },
              { key: 'left', label: $t('dashboard.careerBuilder.inspector.imageLeft') },
              { key: 'right', label: $t('dashboard.careerBuilder.inspector.imageRight') },
            ] as const)"
            :key="opt.key"
            type="button"
            :disabled="disabled"
            class="rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors"
            :class="(section.data.imageAssetId ? section.data.imagePosition : 'none') === opt.key ? 'border-brand-500 bg-brand-50 dark:bg-brand-950/40 text-brand-700 dark:text-brand-300' : 'border-surface-200 dark:border-surface-700 text-surface-600 dark:text-surface-300'"
            @click="() => {
              const about = section as Extract<CareerSection, { type: 'about' }>
              if (opt.key === 'none') { about.data.imageAssetId = null; touched(); return }
              about.data.imagePosition = opt.key
              touched()
              if (!about.data.imageAssetId) pickImage([], (id) => { about.data.imageAssetId = id })
            }"
          >
            {{ opt.label }}
          </button>
        </div>
      </div>
      <div>
        <p class="mb-1.5 text-xs font-medium text-surface-700 dark:text-surface-300">{{ $t('dashboard.careerBuilder.inspector.labelAlignment') }}</p>
        <div class="grid grid-cols-2 gap-1.5">
          <button
            v-for="align in (['left', 'center'] as const)"
            :key="align"
            type="button"
            :disabled="disabled"
            class="rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors"
            :class="section.data.align === align ? 'border-brand-500 bg-brand-50 dark:bg-brand-950/40 text-brand-700 dark:text-brand-300' : 'border-surface-200 dark:border-surface-700 text-surface-600 dark:text-surface-300'"
            @click="section.data.align = align; touched()"
          >
            {{ align === 'left' ? $t('dashboard.careerBuilder.inspector.alignLeft') : $t('dashboard.careerBuilder.inspector.alignCenter') }}
          </button>
        </div>
      </div>
    </template>

    <!-- ── Values / Benefits ───────────────────────────────── -->
    <template v-else-if="section.type === 'values' || section.type === 'perks'">
      <CareerBuilderField :label="$t('dashboard.careerBuilder.inspector.labelTitle')" :count="section.data.title.length" :max="CAREER_LIMITS.title">
        <input v-model="section.data.title" type="text" :maxlength="CAREER_LIMITS.title" class="input" :disabled="disabled" @input="touched">
      </CareerBuilderField>
      <CareerBuilderField :label="$t('dashboard.careerBuilder.inspector.labelIntro')" :count="section.data.intro.length" :max="CAREER_LIMITS.intro">
        <textarea v-model="section.data.intro" rows="2" :maxlength="CAREER_LIMITS.intro" class="input resize-y" :disabled="disabled" @input="touched" />
      </CareerBuilderField>

      <div>
        <div class="mb-2 flex items-center justify-between">
          <p class="text-xs font-medium text-surface-700 dark:text-surface-300">{{ $t('dashboard.careerBuilder.inspector.items') }}</p>
          <span class="text-3xs tabular-nums text-surface-400">{{ section.data.items.length }}/{{ CAREER_LIMITS.maxItems }}</span>
        </div>
        <div class="space-y-2">
          <div v-for="(item, i) in section.data.items" :key="item.id" class="rounded-xl border border-surface-200 dark:border-surface-700 bg-surface-50 dark:bg-surface-800/60 p-3">
            <div class="flex items-start gap-2">
              <button
                type="button"
                class="flex size-9 shrink-0 items-center justify-center rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 text-brand-600 dark:text-brand-400 hover:border-brand-400"
                :disabled="disabled"
                :title="$t('dashboard.careerBuilder.inspector.changeIcon')"
                @click="iconPickerFor = iconPickerFor === item.id ? null : item.id"
              >
                <CareerSiteIcon :name="item.icon" class="size-4" />
              </button>
              <div class="min-w-0 flex-1 space-y-1.5">
                <input v-model="item.title" type="text" :maxlength="CAREER_LIMITS.short" class="input py-1.5" :disabled="disabled" :placeholder="$t('dashboard.careerBuilder.inspector.labelTitle')" @input="touched">
                <textarea v-model="item.text" rows="2" :maxlength="CAREER_LIMITS.intro" class="input resize-y py-1.5" :disabled="disabled" :placeholder="$t('dashboard.careerBuilder.inspector.phShortDescription')" @input="touched" />
              </div>
              <div class="flex shrink-0 flex-col">
                <button type="button" class="rounded p-0.5 text-surface-400 hover:text-surface-700 disabled:opacity-30" :disabled="disabled || i === 0" @click="moveItem(section.data.items, i, -1)"><ChevronUp class="size-3.5" /></button>
                <button type="button" class="rounded p-0.5 text-surface-400 hover:text-surface-700 disabled:opacity-30" :disabled="disabled || i === section.data.items.length - 1" @click="moveItem(section.data.items, i, 1)"><ChevronDown class="size-3.5" /></button>
                <button type="button" class="rounded p-0.5 text-surface-400 hover:text-danger-600 disabled:opacity-30" :disabled="disabled" @click="removeItem(section.data.items, i)"><Trash2 class="size-3.5" /></button>
              </div>
            </div>
            <div v-if="iconPickerFor === item.id" class="mt-2 grid grid-cols-8 gap-1 rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 p-1.5">
              <button
                v-for="name in CAREER_ICON_NAMES"
                :key="name"
                type="button"
                class="flex aspect-square items-center justify-center rounded-md transition-colors"
                :class="item.icon === name ? 'bg-brand-100 dark:bg-brand-900/50 text-brand-700 dark:text-brand-300' : 'text-surface-500 hover:bg-surface-100 dark:hover:bg-surface-800'"
                :title="name"
                @click="setIcon(item, name)"
              >
                <CareerSiteIcon :name="name" class="size-4" />
              </button>
            </div>
          </div>
        </div>
        <button type="button" :class="btnCls" class="mt-2 w-full justify-center" :disabled="disabled || section.data.items.length >= CAREER_LIMITS.maxItems" @click="addIconItem(section.data.items, section.type === 'values' ? 'heart' : 'gift')">
          <Plus class="size-3.5" /> {{ $t('dashboard.careerBuilder.inspector.addItem') }}
        </button>
      </div>
    </template>

    <!-- ── Stats ───────────────────────────────────────────── -->
    <template v-else-if="section.type === 'stats'">
      <CareerBuilderField :label="$t('dashboard.careerBuilder.inspector.labelTitleOptional')" :count="section.data.title.length" :max="CAREER_LIMITS.title">
        <input v-model="section.data.title" type="text" :maxlength="CAREER_LIMITS.title" class="input" :disabled="disabled" :placeholder="$t('dashboard.careerBuilder.inspector.phInNumbers')" @input="touched">
      </CareerBuilderField>
      <CareerBuilderField :label="$t('dashboard.careerBuilder.inspector.labelSubtextOptional')" :count="section.data.intro.length" :max="CAREER_LIMITS.intro">
        <textarea v-model="section.data.intro" rows="2" :maxlength="CAREER_LIMITS.intro" class="input resize-y" :disabled="disabled" @input="touched" />
      </CareerBuilderField>
      <div>
        <div class="mb-2 flex items-center justify-between">
          <p class="text-xs font-medium text-surface-700 dark:text-surface-300">{{ $t('dashboard.careerBuilder.inspector.figures') }}</p>
          <span class="text-3xs tabular-nums text-surface-400">{{ section.data.items.length }}/{{ CAREER_LIMITS.maxStats }}</span>
        </div>
        <div class="space-y-2">
          <div v-for="(item, i) in section.data.items" :key="item.id" class="rounded-xl border border-surface-200 dark:border-surface-700 bg-surface-50 dark:bg-surface-800/60 p-3">
            <div class="flex items-start gap-2">
              <div class="min-w-0 flex-1 space-y-1.5">
                <input v-model="item.value" type="text" :maxlength="CAREER_LIMITS.statValue" class="input py-1.5 font-semibold" :disabled="disabled" placeholder="120+" @input="touched">
                <input v-model="item.label" type="text" :maxlength="CAREER_LIMITS.short" class="input py-1.5" :disabled="disabled" :placeholder="$t('dashboard.careerBuilder.inspector.phColleagues')" @input="touched">
              </div>
              <button type="button" class="shrink-0 rounded p-1 text-surface-400 hover:text-danger-600 disabled:opacity-30" :disabled="disabled" @click="removeItem(section.data.items, i)"><Trash2 class="size-3.5" /></button>
            </div>
          </div>
        </div>
        <button type="button" :class="btnCls" class="mt-2 w-full justify-center" :disabled="disabled || section.data.items.length >= CAREER_LIMITS.maxStats" @click="section.data.items.push({ id: createId(), value: '', label: '' }); touched()">
          <Plus class="size-3.5" /> {{ $t('dashboard.careerBuilder.inspector.addFigure') }}
        </button>
      </div>
    </template>

    <!-- ── Gallery ─────────────────────────────────────────── -->
    <template v-else-if="section.type === 'gallery'">
      <CareerBuilderField :label="$t('dashboard.careerBuilder.inspector.labelTitle')" :count="section.data.title.length" :max="CAREER_LIMITS.title">
        <input v-model="section.data.title" type="text" :maxlength="CAREER_LIMITS.title" class="input" :disabled="disabled" @input="touched">
      </CareerBuilderField>
      <CareerBuilderField :label="$t('dashboard.careerBuilder.inspector.labelIntro')" :count="section.data.intro.length" :max="CAREER_LIMITS.intro">
        <textarea v-model="section.data.intro" rows="2" :maxlength="CAREER_LIMITS.intro" class="input resize-y" :disabled="disabled" @input="touched" />
      </CareerBuilderField>
      <div>
        <div class="mb-2 flex items-center justify-between">
          <p class="text-xs font-medium text-surface-700 dark:text-surface-300">{{ $t('dashboard.careerBuilder.inspector.photos') }}</p>
          <span class="text-3xs tabular-nums text-surface-400">{{ section.data.imageAssetIds.length }}/{{ CAREER_LIMITS.maxGalleryImages }}</span>
        </div>
        <div class="grid grid-cols-3 gap-2">
          <div v-for="(id, i) in section.data.imageAssetIds" :key="id" class="group relative aspect-square overflow-hidden rounded-lg border border-surface-200 dark:border-surface-700 bg-surface-100 dark:bg-surface-800">
            <img v-if="libraryMap[id]" :src="libraryMap[id]!.url" alt="" class="size-full object-cover">
            <div v-else class="flex size-full items-center justify-center text-3xs text-surface-400">{{ $t('dashboard.careerBuilder.inspector.missing') }}</div>
            <div class="absolute inset-x-0 bottom-0 flex justify-between bg-gradient-to-t from-black/60 to-transparent p-1 opacity-0 transition-opacity group-hover:opacity-100">
              <button type="button" class="rounded p-0.5 text-white/90 hover:text-white disabled:opacity-30" :disabled="disabled || i === 0" :title="$t('dashboard.careerBuilder.inspector.moveEarlier')" @click="moveItem(section.data.imageAssetIds, i, -1)"><ChevronUp class="size-3.5 -rotate-90" /></button>
              <button type="button" class="rounded p-0.5 text-white/90 hover:text-white" :disabled="disabled" :title="$t('dashboard.careerBuilder.inspector.remove')" @click="removeItem(section.data.imageAssetIds, i)"><X class="size-3.5" /></button>
              <button type="button" class="rounded p-0.5 text-white/90 hover:text-white disabled:opacity-30" :disabled="disabled || i === section.data.imageAssetIds.length - 1" :title="$t('dashboard.careerBuilder.inspector.moveLater')" @click="moveItem(section.data.imageAssetIds, i, 1)"><ChevronDown class="size-3.5 -rotate-90" /></button>
            </div>
          </div>
          <button
            v-if="section.data.imageAssetIds.length < CAREER_LIMITS.maxGalleryImages"
            type="button"
            class="flex aspect-square items-center justify-center rounded-lg border-2 border-dashed border-surface-300 dark:border-surface-700 text-surface-400 hover:border-brand-400 hover:text-brand-600 disabled:opacity-50"
            :disabled="disabled"
            :title="$t('dashboard.careerBuilder.inspector.addPhoto')"
            @click="pickImage(section.data.imageAssetIds, addGalleryImage)"
          >
            <Plus class="size-5" />
          </button>
        </div>
        <p class="mt-1.5 text-2xs text-surface-400">{{ $t('dashboard.careerBuilder.inspector.firstPhotoLargest') }}</p>
      </div>
    </template>

    <!-- ── Video ───────────────────────────────────────────── -->
    <template v-else-if="section.type === 'video'">
      <CareerBuilderField :label="$t('dashboard.careerBuilder.inspector.labelVideoLink')" hint="Paste the page URL of a YouTube or Vimeo video. Shorts are shown portrait.">
        <input
          v-model="section.data.url"
          type="url"
          inputmode="url"
          :maxlength="CAREER_LIMITS.videoUrl"
          class="input font-mono text-xs"
          :disabled="disabled"
          placeholder="https://www.youtube.com/watch?v=…"
          :aria-invalid="videoUrlInvalid || undefined"
          @input="touched"
        >
        <p v-if="videoEmbed" class="mt-1.5 inline-flex items-center gap-1 text-2xs text-success-600 dark:text-success-400">
          <CircleCheck class="size-3" /> {{ videoProviderLabels[videoEmbed.provider] }} video found
        </p>
        <p v-else-if="videoUrlInvalid" class="mt-1.5 inline-flex items-center gap-1 text-2xs text-danger-600">
          <CircleAlert class="size-3" /> {{ $t('dashboard.careerBuilder.inspector.videoUnsupported') }}
        </p>
      </CareerBuilderField>
      <CareerBuilderField :label="$t('dashboard.careerBuilder.inspector.labelTitle')" :count="section.data.title.length" :max="CAREER_LIMITS.title">
        <input v-model="section.data.title" type="text" :maxlength="CAREER_LIMITS.title" class="input" :disabled="disabled" :placeholder="$t('dashboard.careerBuilder.inspector.phSeeUsInAction')" @input="touched">
      </CareerBuilderField>
      <CareerBuilderField :label="$t('dashboard.careerBuilder.inspector.labelIntro')" :count="section.data.intro.length" :max="CAREER_LIMITS.intro">
        <textarea v-model="section.data.intro" rows="3" :maxlength="CAREER_LIMITS.intro" class="input resize-y" :disabled="disabled" :placeholder="$t('dashboard.careerBuilder.inspector.phVideoBody')" @input="touched" />
      </CareerBuilderField>
      <CareerBuilderField :label="$t('dashboard.careerBuilder.inspector.labelCaptionOptional')" :count="section.data.caption.length" :max="CAREER_LIMITS.short">
        <input v-model="section.data.caption" type="text" :maxlength="CAREER_LIMITS.short" class="input" :disabled="disabled" :placeholder="$t('dashboard.careerBuilder.inspector.phCaption')" @input="touched">
      </CareerBuilderField>
      <CareerBuilderField :label="$t('dashboard.careerBuilder.inspector.labelLayout')">
        <div class="grid grid-cols-2 gap-1.5">
          <button
            v-for="l in VIDEO_LAYOUTS"
            :key="l"
            type="button"
            :disabled="disabled"
            class="rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors"
            :class="section.data.layout === l
              ? 'border-brand-500 bg-brand-50 dark:bg-brand-950/40 text-brand-700 dark:text-brand-300'
              : 'border-surface-200 dark:border-surface-700 text-surface-600 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-800'"
            @click="section.data.layout = l; touched()"
          >
            {{ videoLayoutLabels[l] }}
          </button>
        </div>
      </CareerBuilderField>
      <p class="rounded-lg bg-surface-50 dark:bg-surface-800/50 px-3 py-2.5 text-2xs leading-snug text-surface-500 dark:text-surface-400">
        {{ $t('dashboard.careerBuilder.inspector.videoPrivacyNote') }}
      </p>
    </template>

    <!-- ── Testimonials ────────────────────────────────────── -->
    <template v-else-if="section.type === 'testimonials'">
      <CareerBuilderField :label="$t('dashboard.careerBuilder.inspector.labelTitle')" :count="section.data.title.length" :max="CAREER_LIMITS.title">
        <input v-model="section.data.title" type="text" :maxlength="CAREER_LIMITS.title" class="input" :disabled="disabled" @input="touched">
      </CareerBuilderField>
      <CareerBuilderField :label="$t('dashboard.careerBuilder.inspector.labelIntro')" :count="section.data.intro.length" :max="CAREER_LIMITS.intro">
        <textarea v-model="section.data.intro" rows="2" :maxlength="CAREER_LIMITS.intro" class="input resize-y" :disabled="disabled" @input="touched" />
      </CareerBuilderField>
      <div>
        <div class="mb-2 flex items-center justify-between">
          <p class="text-xs font-medium text-surface-700 dark:text-surface-300">{{ $t('dashboard.careerBuilder.inspector.quotes') }}</p>
          <span class="text-3xs tabular-nums text-surface-400">{{ section.data.items.length }}/{{ CAREER_LIMITS.maxTestimonials }}</span>
        </div>
        <div class="space-y-2">
          <div v-for="(item, i) in section.data.items" :key="item.id" class="rounded-xl border border-surface-200 dark:border-surface-700 bg-surface-50 dark:bg-surface-800/60 p-3 space-y-1.5">
            <textarea v-model="item.quote" rows="3" :maxlength="CAREER_LIMITS.quote" class="input resize-y py-1.5" :disabled="disabled" :placeholder="$t('dashboard.careerBuilder.inspector.phTestimonialBody')" @input="touched" />
            <div class="flex items-start gap-2">
              <button
                type="button"
                class="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-full border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 text-surface-400 hover:border-brand-400"
                :disabled="disabled"
                :title="$t('dashboard.careerBuilder.inspector.portrait')"
                @click="pickImage(item.imageAssetId ? [item.imageAssetId] : [], (id) => { item.imageAssetId = id })"
              >
                <img v-if="item.imageAssetId && libraryMap[item.imageAssetId]" :src="libraryMap[item.imageAssetId]!.url" alt="" class="size-full object-cover">
                <ImageIcon v-else class="size-4" />
              </button>
              <div class="min-w-0 flex-1 space-y-1.5">
                <input v-model="item.name" type="text" :maxlength="CAREER_LIMITS.short" class="input py-1.5" :disabled="disabled" :placeholder="$t('dashboard.careerBuilder.inspector.phName')" @input="touched">
                <input v-model="item.role" type="text" :maxlength="CAREER_LIMITS.short" class="input py-1.5" :disabled="disabled" :placeholder="$t('dashboard.careerBuilder.inspector.phRole')" @input="touched">
              </div>
              <button type="button" class="shrink-0 rounded p-1 text-surface-400 hover:text-danger-600 disabled:opacity-30" :disabled="disabled" @click="removeItem(section.data.items, i)"><Trash2 class="size-3.5" /></button>
            </div>
            <button v-if="item.imageAssetId" type="button" class="text-2xs text-surface-400 hover:text-danger-600" :disabled="disabled" @click="item.imageAssetId = null; touched()">{{ $t('dashboard.careerBuilder.inspector.removePortrait') }}</button>
          </div>
        </div>
        <button type="button" :class="btnCls" class="mt-2 w-full justify-center" :disabled="disabled || section.data.items.length >= CAREER_LIMITS.maxTestimonials" @click="section.data.items.push({ id: createId(), quote: '', name: '', role: '', imageAssetId: null }); touched()">
          <Plus class="size-3.5" /> {{ $t('dashboard.careerBuilder.inspector.addQuote') }}
        </button>
      </div>
    </template>

    <!-- ── Jobs ────────────────────────────────────────────── -->
    <template v-else-if="section.type === 'jobs'">
      <CareerBuilderField :label="$t('dashboard.careerBuilder.inspector.labelTitle')" :count="section.data.title.length" :max="CAREER_LIMITS.title">
        <input v-model="section.data.title" type="text" :maxlength="CAREER_LIMITS.title" class="input" :disabled="disabled" :placeholder="$t('dashboard.careerBuilder.inspector.phOpenRoles')" @input="touched">
      </CareerBuilderField>
      <CareerBuilderField :label="$t('dashboard.careerBuilder.inspector.labelIntro')" :count="section.data.intro.length" :max="CAREER_LIMITS.intro">
        <textarea v-model="section.data.intro" rows="2" :maxlength="CAREER_LIMITS.intro" class="input resize-y" :disabled="disabled" @input="touched" />
      </CareerBuilderField>
      <CareerBuilderField :label="$t('dashboard.careerBuilder.inspector.labelGroupBy')">
        <div class="grid grid-cols-2 gap-1.5">
          <button
            v-for="opt in JOBS_GROUP_BY"
            :key="opt"
            type="button"
            :disabled="disabled"
            class="rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors"
            :class="section.data.groupBy === opt
              ? 'border-brand-500 bg-brand-50 dark:bg-brand-950/40 text-brand-700 dark:text-brand-300'
              : 'border-surface-200 dark:border-surface-700 text-surface-600 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-800'"
            @click="section.data.groupBy = opt; touched()"
          >
            {{ groupByLabels[opt] }}
          </button>
        </div>
      </CareerBuilderField>
      <p class="rounded-lg bg-surface-50 dark:bg-surface-800/50 px-3 py-2.5 text-2xs leading-snug text-surface-500 dark:text-surface-400">
        {{ $t('dashboard.careerBuilder.inspector.rolesAutoNote') }}
      </p>
    </template>

    <!-- ── Departments ─────────────────────────────────────── -->
    <template v-else-if="section.type === 'departments'">
      <CareerBuilderField :label="$t('dashboard.careerBuilder.inspector.labelTitle')" :count="section.data.title.length" :max="CAREER_LIMITS.title">
        <input v-model="section.data.title" type="text" :maxlength="CAREER_LIMITS.title" class="input" :disabled="disabled" @input="touched">
      </CareerBuilderField>
      <CareerBuilderField :label="$t('dashboard.careerBuilder.inspector.labelIntro')" :count="section.data.intro.length" :max="CAREER_LIMITS.intro">
        <textarea v-model="section.data.intro" rows="2" :maxlength="CAREER_LIMITS.intro" class="input resize-y" :disabled="disabled" @input="touched" />
      </CareerBuilderField>
      <label class="flex items-start gap-2 text-xs text-surface-600 dark:text-surface-300">
        <input v-model="section.data.showCounts" type="checkbox" class="mt-0.5 size-3.5 rounded border-surface-300 text-brand-600 focus:ring-brand-500 dark:border-surface-600" :disabled="disabled" @change="touched">
        <span>{{ $t('dashboard.careerBuilder.inspector.labelShowRoleCounts') }}</span>
      </label>
      <!-- No department list on purpose: the cards are folded out of the open
           roles below. See DepartmentsData in shared/career-site.ts. -->
      <p class="rounded-lg bg-surface-50 dark:bg-surface-800/50 px-3 py-2.5 text-2xs leading-snug text-surface-500 dark:text-surface-400">
        {{ $t('dashboard.careerBuilder.inspector.departmentsAutoNote') }}
      </p>
      <NuxtLink
        v-if="hasPage('/dashboard/settings/departments')"
        :to="$localePath('/dashboard/settings/departments')"
        class="inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:underline dark:text-brand-400"
      >
        {{ $t('dashboard.careerBuilder.inspector.departmentsManage') }}
      </NuxtLink>
    </template>

    <!-- ── Open application ────────────────────────────────── -->
    <template v-else-if="section.type === 'open_application'">
      <CareerBuilderField :label="$t('dashboard.careerBuilder.inspector.labelTitle')" :count="section.data.title.length" :max="CAREER_LIMITS.title">
        <input v-model="section.data.title" type="text" :maxlength="CAREER_LIMITS.title" class="input" :disabled="disabled" @input="touched">
      </CareerBuilderField>
      <CareerBuilderField :label="$t('dashboard.careerBuilder.inspector.labelText')" :count="section.data.text.length" :max="CAREER_LIMITS.intro">
        <textarea v-model="section.data.text" rows="3" :maxlength="CAREER_LIMITS.intro" class="input resize-y" :disabled="disabled" @input="touched" />
      </CareerBuilderField>
      <CareerBuilderField :label="$t('dashboard.careerBuilder.inspector.labelButtonLabel')" :count="section.data.buttonLabel.length" :max="CAREER_LIMITS.cta">
        <input v-model="section.data.buttonLabel" type="text" :maxlength="CAREER_LIMITS.cta" class="input" :disabled="disabled" @input="touched">
      </CareerBuilderField>
      <!-- No link field on purpose: the button always goes to this org's own
           open application. See OpenApplicationData in shared/career-site.ts. -->
      <p class="rounded-lg bg-surface-50 dark:bg-surface-800/50 px-3 py-2.5 text-2xs leading-snug text-surface-500 dark:text-surface-400">
        {{ $t('dashboard.careerBuilder.inspector.openApplicationNote') }}
      </p>
    </template>

    <!-- ── Team ────────────────────────────────────────────── -->
    <template v-else-if="section.type === 'team'">
      <CareerBuilderField :label="$t('dashboard.careerBuilder.inspector.labelTitle')" :count="section.data.title.length" :max="CAREER_LIMITS.title">
        <input v-model="section.data.title" type="text" :maxlength="CAREER_LIMITS.title" class="input" :disabled="disabled" :placeholder="$t('dashboard.careerBuilder.inspector.phMeetTheTeam')" @input="touched">
      </CareerBuilderField>
      <CareerBuilderField :label="$t('dashboard.careerBuilder.inspector.labelIntro')" :count="section.data.intro.length" :max="CAREER_LIMITS.intro">
        <textarea v-model="section.data.intro" rows="2" :maxlength="CAREER_LIMITS.intro" class="input resize-y" :disabled="disabled" @input="touched" />
      </CareerBuilderField>
      <!-- No member list on purpose: every colleague owns their own card
           from Settings → My profile. See TeamData in shared/career-site.ts. -->
      <p class="rounded-lg bg-surface-50 dark:bg-surface-800/50 px-3 py-2.5 text-2xs leading-snug text-surface-500 dark:text-surface-400">
        {{ $t('dashboard.careerBuilder.inspector.teamAutoNote') }}
      </p>
      <NuxtLink
        :to="$localePath('/dashboard/settings/profile')"
        class="inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:underline dark:text-brand-400"
      >
        {{ $t('dashboard.careerBuilder.inspector.teamEditOwn') }}
      </NuxtLink>
    </template>

    <!-- ── CTA ─────────────────────────────────────────────── -->
    <template v-else-if="section.type === 'cta'">
      <CareerBuilderField :label="$t('dashboard.careerBuilder.inspector.labelTitle')" :count="section.data.title.length" :max="CAREER_LIMITS.title">
        <input v-model="section.data.title" type="text" :maxlength="CAREER_LIMITS.title" class="input" :disabled="disabled" @input="touched">
      </CareerBuilderField>
      <CareerBuilderField :label="$t('dashboard.careerBuilder.inspector.labelText')" :count="section.data.text.length" :max="CAREER_LIMITS.intro">
        <textarea v-model="section.data.text" rows="2" :maxlength="CAREER_LIMITS.intro" class="input resize-y" :disabled="disabled" @input="touched" />
      </CareerBuilderField>
      <CareerBuilderField :label="$t('dashboard.careerBuilder.inspector.labelButtonLabel')" :count="section.data.buttonLabel.length" :max="CAREER_LIMITS.cta">
        <input v-model="section.data.buttonLabel" type="text" :maxlength="CAREER_LIMITS.cta" class="input" :disabled="disabled" @input="touched">
      </CareerBuilderField>
      <CareerBuilderField :label="$t('dashboard.careerBuilder.inspector.labelButtonLink')" :hint="ctaLinkHint">
        <input v-model="section.data.buttonHref" type="text" maxlength="500" class="input font-mono text-xs" :disabled="disabled" :placeholder="$t('dashboard.careerBuilder.inspector.phButtonLink')" @input="touched">
      </CareerBuilderField>
    </template>

    <!-- ── Job description (job page) ──────────────────────── -->
    <template v-else-if="section.type === 'description'">
      <CareerBuilderField :label="$t('dashboard.careerBuilder.inspector.labelHeading')" hint="Optional. Leave empty to open straight into the text." :count="section.data.title.length" :max="CAREER_LIMITS.title">
        <input v-model="section.data.title" type="text" :maxlength="CAREER_LIMITS.title" class="input" :disabled="disabled" :placeholder="$t('dashboard.careerBuilder.inspector.phAboutTheRole')" @input="touched">
      </CareerBuilderField>
      <p class="rounded-lg bg-surface-50 dark:bg-surface-800/50 px-3 py-2.5 text-2xs leading-snug text-surface-500 dark:text-surface-400">
        {{ $t('dashboard.careerBuilder.inspector.descriptionNote') }}
      </p>
    </template>

    <!-- ── Company story (job page) ────────────────────────── -->
    <template v-else-if="section.type === 'company'">
      <CareerBuilderField :label="$t('dashboard.careerBuilder.inspector.labelHeading')" hint="Optional. Leave empty to keep your career page's own heading." :count="section.data.title.length" :max="CAREER_LIMITS.title">
        <input v-model="section.data.title" type="text" :maxlength="CAREER_LIMITS.title" class="input" :disabled="disabled" @input="touched">
      </CareerBuilderField>
      <p class="rounded-lg bg-surface-50 dark:bg-surface-800/50 px-3 py-2.5 text-2xs leading-snug text-surface-500 dark:text-surface-400">
        {{ $t('dashboard.careerBuilder.inspector.aboutNote') }}
      </p>
    </template>

    <!-- ── Application form (job page) ─────────────────────── -->
    <template v-else-if="section.type === 'form'">
      <CareerBuilderField :label="$t('dashboard.careerBuilder.inspector.labelEyebrow')" hint="The small line above the heading." :count="section.data.eyebrow.length" :max="CAREER_LIMITS.short">
        <input v-model="section.data.eyebrow" type="text" :maxlength="CAREER_LIMITS.short" class="input" :disabled="disabled" :placeholder="$t('dashboard.careerBuilder.inspector.phYourApplication')" @input="touched">
      </CareerBuilderField>
      <CareerBuilderField :label="$t('dashboard.careerBuilder.inspector.labelHeading')" hint="Empty falls back to the job title." :count="section.data.title.length" :max="CAREER_LIMITS.title">
        <input v-model="section.data.title" type="text" :maxlength="CAREER_LIMITS.title" class="input" :disabled="disabled" @input="touched">
      </CareerBuilderField>
      <CareerBuilderField :label="$t('dashboard.careerBuilder.inspector.labelIntro')" hint="Empty keeps the role's own summary line and key dates." :count="section.data.intro.length" :max="CAREER_LIMITS.intro">
        <textarea v-model="section.data.intro" rows="3" :maxlength="CAREER_LIMITS.intro" class="input resize-y" :disabled="disabled" @input="touched" />
      </CareerBuilderField>
      <CareerBuilderField
        :label="$t('dashboard.careerBuilder.inspector.labelApplyButton')"
        :hint="$t('dashboard.careerBuilder.inspector.applyButtonHint', { label: defaultApplyLabel })"
        :count="section.data.buttonLabel.length"
        :max="CAREER_LIMITS.cta"
      >
        <input v-model="section.data.buttonLabel" type="text" :maxlength="CAREER_LIMITS.cta" class="input" :disabled="disabled" :placeholder="defaultApplyLabel" @input="touched">
      </CareerBuilderField>
      <p class="rounded-lg bg-surface-50 dark:bg-surface-800/50 px-3 py-2.5 text-2xs leading-snug text-surface-500 dark:text-surface-400">
        {{ $t('dashboard.careerBuilder.inspector.formFieldsNote') }}
      </p>
    </template>

    <CareerBuilderMediaPicker
      :open="picker.open"
      :assets="library"
      :selected-ids="picker.selected"
      :upload="uploadLibraryImage"
      :remove="deleteLibraryImage"
      :set-alt="setLibraryImageAlt"
      :disabled="disabled"
      @close="picker.open = false"
      @select="onPicked"
    />

    <ImageEditor v-bind="editorBindings" @close="cancelEdit" @apply="applyEdit" />
  </div>
</template>
