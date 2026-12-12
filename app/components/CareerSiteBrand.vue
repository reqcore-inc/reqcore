<script setup lang="ts">
import {
  resolveCareerBrand, clampCareerLogoScale, normalizeCareerLogoBackdropStyle, isCareerLogoBackdropColor,
  type CareerLogoStyle, type CareerLogoBackdropStyle, type CareerTheme,
} from '~~/shared/career-site'
import { careerBrandVars } from '~/utils/careerTheme'

/**
 * CareerSiteBrand — the company identity lockup: logo and/or name, drawn the
 * way the org chose under Design → Logo (`career_page.logo_style`).
 *
 * Used everywhere the site names the company — the career-site top bar and
 * hero, the premium job page, the classic job and apply pages, and the
 * application-form preview — so one setting changes all of them.
 *
 * `surface` picks the skin for the mark tile:
 *  - `nav`:   bare image, for the top bar on the site's own background
 *  - `card`:  thin border on the site surface (hero on a plain background)
 *  - `image`: white tile with a shadow, for text-on-photo heroes
 *  - `plain`: dashboard/classic-page tokens, outside the `.cs` theme scope
 *
 * `logoBackdrop: false` drops those plates and draws the artwork bare — over
 * photography it gets a drop shadow instead, so it stays readable.
 *
 * `logoBackdropStyle` picks which plate is drawn: a preset (white, soft, dark,
 * accent, glass) or a custom `#rrggbb` colour. White boxes in a white logo, so
 * the plate has to be the org's choice rather than a constant.
 *
 * `logoScale` (percent, 50–200) scales the image and the initial tile around
 * each `size` slot; the company name keeps its typographic size.
 *
 * The plate's accent and corner radius come from the career theme's CSS
 * variables. Inside the `.cs` scope they are already there; a `plain` host has
 * to hand the theme over via `theme` so the same logo isn't plated in the
 * product's blue with a dashboard corner on the job page.
 *
 * The name inherits the parent's text colour so each host controls contrast.
 */
const props = withDefaults(defineProps<{
  name: string
  logo?: string | null
  logoStyle?: CareerLogoStyle | null
  /** Logo size as a percent of the slot default (50-200). */
  logoScale?: number | null
  /** Draw the plate behind the logo (`card`/`image`/`plain` surfaces). */
  logoBackdrop?: boolean | null
  /** Which plate to draw: a preset keyword or a custom `#rrggbb` colour. */
  logoBackdropStyle?: CareerLogoBackdropStyle | null
  size?: 'sm' | 'md' | 'lg'
  surface?: 'nav' | 'card' | 'image' | 'plain'
  /** The career theme, for `plain` hosts that sit outside the `.cs` scope. */
  theme?: Partial<CareerTheme> | null
  /** Hide the text name (heroes show the mark alone). */
  showName?: boolean
}>(), {
  logo: null,
  logoStyle: null,
  logoScale: null,
  logoBackdrop: null,
  logoBackdropStyle: null,
  size: 'sm',
  surface: 'nav',
  theme: null,
  showName: true,
})

const { t } = useI18n()

// A logo that fails to load degrades to the no-logo lockup instead of a broken image.
const failed = ref(false)
watch(() => props.logo, () => { failed.value = false })

const brand = computed(() => resolveCareerBrand({
  name: props.name,
  logo: failed.value ? null : props.logo,
  style: props.logoStyle,
}))

const showText = computed(() => props.showName && !!brand.value.name)
const visible = computed(() => !!brand.value.wordmark || !!brand.value.mark || showText.value)
const alt = computed(() => t('jobs.detail.companyLogoAlt', { name: brand.value.name ?? props.name }))

const isPlain = computed(() => props.surface === 'plain')

/** Slot defaults in px, scaled by `logoScale`. */
const scale = computed(() => clampCareerLogoScale(props.logoScale) / 100)
const px = (n: number) => `${Math.round(n * scale.value)}px`

const tileStyle = computed(() => {
  const base = { sm: 36, md: 56, lg: 64 }[props.size]
  return { width: px(base), height: px(base), fontSize: px({ sm: 14, md: 20, lg: 24 }[props.size]) }
})
const wordmarkStyle = computed(() => {
  const base = { sm: { h: 32, w: 160 }, md: { h: 48, w: 224 }, lg: { h: 56, w: 256 } }[props.size]
  return { height: px(base.h), maxWidth: px(base.w) }
})
const nameText = computed(() => ({ sm: 'text-sm', md: 'text-base', lg: 'text-lg' })[props.size])

/**
 * Inside the `.cs` scope the theme already publishes these; a `plain` host
 * carries them on the lockup itself, falling back to the career defaults so an
 * org that never touched the theme still gets the same plate on both pages.
 */
const brandVars = computed(() => (isPlain.value ? careerBrandVars(props.theme) : {}))

/** The site's own corner, so the plate is the same shape everywhere. */
const radius = 'rounded-[var(--cs-radius)]'

/** The plate behind the logo, unless the org turned it off. */
const backdrop = computed(() => props.logoBackdrop !== false)
const backdropStyle = computed(() => normalizeCareerLogoBackdropStyle(props.logoBackdropStyle))
/** A custom plate colour, or null when the org picked a preset. */
const backdropColor = computed(() => (isCareerLogoBackdropColor(backdropStyle.value) ? backdropStyle.value : null))
/** `auto` is the pre-existing behaviour: a plate that matches the surface. */
const autoPlate = computed(() => !backdropColor.value && backdropStyle.value === 'auto')

/**
 * Without a plate on a photo hero the artwork needs its own separation, so it
 * keeps a soft shadow rather than dissolving into the image.
 */
const bareImageShadow = computed(() =>
  (!backdrop.value && props.surface === 'image' ? 'drop-shadow-[0_2px_8px_rgba(0,0,0,0.45)]' : ''))

/**
 * The top bar sits on the site's own surface, so `auto` draws nothing there —
 * a plate the same colour as the bar is just a box. A deliberate plate does
 * show: it is the only thing that keeps a white logo visible up there.
 */
const showPlate = computed(() => backdrop.value && (props.surface !== 'nav' || !autoPlate.value))

/** Colour and edge of the plate, independent of which slot it sits in. */
const plateClass = computed(() => {
  if (backdropColor.value) return 'ring-1 ring-black/10'
  switch (backdropStyle.value) {
    case 'white': return 'bg-white ring-1 ring-black/5'
    case 'dark': return 'bg-surface-900 ring-1 ring-white/15'
    case 'accent': return 'bg-[var(--cs-accent)]'
    // Frosted glass: translucent over photography, a soft veil elsewhere.
    case 'glass': return props.surface === 'image'
      ? 'bg-white/20 ring-1 ring-white/30 backdrop-blur-md'
      : 'bg-white/60 ring-1 ring-white/60 backdrop-blur-md'
    case 'auto':
    default:
      switch (props.surface) {
        case 'card': return 'border border-[var(--cs-border)] bg-[var(--cs-surface)]'
        case 'image': return 'bg-white/95'
        case 'plain': return 'border border-surface-200 bg-white dark:border-surface-700 dark:bg-surface-800'
        default: return ''
      }
  }
})

/** A custom colour can't be a Tailwind class, so it rides an inline style. */
const plateStyle = computed(() => (showPlate.value && backdropColor.value ? { backgroundColor: backdropColor.value } : {}))

/** Photo heroes and the top bar lift the plate off what's behind it. */
const plateShadow = computed(() => {
  if (props.surface === 'image' || props.surface === 'nav') return 'shadow-lg'
  return props.surface === 'plain' ? 'shadow-sm' : ''
})

/** Skin for the image mark tile. */
const markClass = computed(() => {
  if (!showPlate.value) return ''
  const pad = props.size === 'sm' ? 'p-1' : props.size === 'md' ? 'p-1.5' : 'p-2'
  return `${plateClass.value} ${plateShadow.value} ${pad}`
})

/**
 * A wordmark gets the plate as a band around the image. Under `auto` only the
 * photo hero plates it (as before); a chosen plate follows the wordmark
 * everywhere, since a white logo needs it on a plain page just as much.
 */
const wordmarkPlated = computed(() =>
  showPlate.value && (props.surface === 'image' || !autoPlate.value))

const wordmarkWrapClass = computed(() => (wordmarkPlated.value
  ? `inline-flex items-center px-3 py-2 ${plateClass.value} ${plateShadow.value} ${radius}`
  : 'inline-flex items-center'))

/** Skin for the initial tile shown when there is no image. */
const initialClass = 'bg-[var(--cs-accent)] text-[var(--cs-accent-fg)]'
</script>

<template>
  <span v-if="visible" class="inline-flex min-w-0 items-center gap-3" :style="brandVars">
    <!-- Wordmark: the image alone, natural width -->
    <span v-if="brand.wordmark" :class="wordmarkWrapClass" :style="wordmarkPlated ? plateStyle : {}">
      <img
        :src="brand.wordmark"
        :alt="alt"
        class="w-auto object-contain"
        :class="bareImageShadow"
        :style="wordmarkStyle"
        @error="failed = true"
      >
    </span>

    <template v-else>
      <!-- Square mark, or an initial tile when there is no image -->
      <span
        v-if="brand.mark"
        class="inline-flex shrink-0 items-center justify-center overflow-hidden"
        :class="[radius, markClass]"
        :style="{ ...tileStyle, ...plateStyle }"
      >
        <img :src="brand.mark" :alt="alt" class="size-full object-contain" :class="bareImageShadow" @error="failed = true">
      </span>
      <span
        v-else-if="logoStyle !== 'name' && showName"
        class="inline-flex shrink-0 items-center justify-center font-bold"
        :class="[radius, initialClass]"
        :style="tileStyle"
        aria-hidden="true"
      >{{ brand.initial }}</span>

      <span v-if="showText" class="truncate font-semibold" :class="nameText">{{ brand.name }}</span>
    </template>
  </span>
</template>
