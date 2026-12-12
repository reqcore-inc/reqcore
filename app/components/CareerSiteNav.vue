<script setup lang="ts">
import type { RouteLocationRaw } from 'vue-router'

/**
 * CareerSiteNav — the top bar the career site and the premium job page share,
 * so a candidate moving career page → job sees one bar, not two.
 *
 * The bar is transparent and scrolls away with the page; it never sticks. Over
 * a full-bleed dark hero (`over-image`) it draws in white on a soft scrim, with
 * glass pills for the controls; anywhere else it sits in normal flow and takes
 * its colours from the career theme, since those heroes are on a light surface
 * where white text would vanish.
 *
 * `scope` picks which breakpoints drive the layout. The career site renders
 * inside a `@container` so the builder can preview tablet and phone widths;
 * the premium job page has no container (a `container-type` there would
 * re-anchor its fixed apply bar), so it sizes off the viewport instead.
 */
const props = withDefaults(defineProps<{
  /** Float over a dark full-bleed hero: white text, scrim, glass controls. */
  overImage?: boolean
  scope?: 'container' | 'viewport'
  /** Right-hand call to action; a string is an anchor, otherwise a route. */
  ctaLabel?: string | null
  ctaTo?: RouteLocationRaw | string | null
  /** Preview mode: the CTA renders but doesn't navigate. */
  ctaInert?: boolean
}>(), {
  overImage: false,
  scope: 'container',
  ctaLabel: null,
  ctaTo: null,
  ctaInert: false,
})

const ctaTag = computed(() => (typeof props.ctaTo === 'string' ? 'a' : resolveComponent('NuxtLink')))
const ctaAttrs = computed(() => (typeof props.ctaTo === 'string' ? { href: props.ctaTo } : { to: props.ctaTo }))
</script>

<template>
  <nav
    class="cs-nav z-20"
    :class="overImage ? 'cs-nav-over absolute inset-x-0 top-0 text-white' : 'relative text-[var(--cs-text)]'"
  >
    <!-- Scrim: fades down from the top edge so the bar reads on any image. -->
    <div
      v-if="overImage"
      class="cs-nav-scrim pointer-events-none absolute inset-x-0 top-0 h-40 bg-gradient-to-b from-black/60 via-black/25 to-transparent"
      aria-hidden="true"
    />

    <div
      class="relative mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-5"
      :class="scope === 'container' ? '@md:px-10' : 'md:px-10'"
    >
      <slot name="brand" />

      <div class="flex items-center gap-2">
        <slot name="end" />

        <component
          :is="ctaTag"
          v-if="ctaLabel && ctaTo"
          v-bind="ctaAttrs"
          class="hidden h-9 items-center px-4 text-sm no-underline transition"
          :class="[
            scope === 'container' ? '@sm:inline-flex' : 'sm:inline-flex',
            overImage
              ? 'rounded-full border border-white/25 bg-white/10 font-medium text-white backdrop-blur-md hover:border-white/40 hover:bg-white/20'
              : 'rounded-[var(--cs-radius)] font-semibold text-[var(--cs-accent-fg)] hover:opacity-90',
          ]"
          :style="overImage ? undefined : { background: 'var(--cs-accent)' }"
          @click="ctaInert && $event.preventDefault()"
        >
          {{ ctaLabel }}
        </component>
      </div>
    </div>
  </nav>
</template>

<style>
/*
  Top-bar language switcher. `LanguageSwitcher` is styled for the app's neutral
  surface ramp (grey text, faint border, class-based dark mode), which reads as
  a washed-out pill on a themed career site — and stays light even when the
  site's appearance is dark, because the app's `dark` class isn't set here.
  Re-skin the trigger and its menu from the career theme's own variables so the
  control belongs to the org's palette instead of the dashboard's.

  Unlayered so it wins over the utilities (Tailwind's live in `@layer
  utilities`), and scoped under `.cs-nav` so nothing else changes.
*/
.cs-nav button[aria-haspopup='listbox'] {
  height: 2.25rem; /* matches the "Open roles" button beside it */
  padding: 0 0.75rem;
  border-radius: var(--cs-radius);
  border-color: var(--cs-border);
  background: transparent;
  color: var(--cs-muted);
  font-size: 0.875rem;
  font-weight: 500;
  text-transform: none; /* the app trigger lowercases the language name */
}
.cs-nav button[aria-haspopup='listbox']:hover,
.cs-nav button[aria-haspopup='listbox']:focus {
  border-color: var(--cs-accent-ring);
  color: var(--cs-text);
}

/* Over a photo the theme's own colours vanish, so the trigger becomes a glass
   pill matching the "Open roles" button beside it. The dropdown keeps the
   light surface below so the list stays readable. */
.cs-nav-over button[aria-haspopup='listbox'] {
  padding: 0 0.875rem;
  border-radius: 9999px;
  border-color: rgba(255, 255, 255, 0.25);
  background: rgba(255, 255, 255, 0.1);
  color: #fff;
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
}
.cs-nav-over button[aria-haspopup='listbox']:hover,
.cs-nav-over button[aria-haspopup='listbox']:focus {
  border-color: rgba(255, 255, 255, 0.4);
  background: rgba(255, 255, 255, 0.2);
  color: #fff;
}

.cs-nav ul[role='listbox'] {
  border-color: var(--cs-border);
  background: var(--cs-surface);
  border-radius: var(--cs-radius);
  color: var(--cs-text);
}
.cs-nav ul[role='listbox'] li {
  color: var(--cs-muted);
}
.cs-nav ul[role='listbox'] li:hover,
.cs-nav ul[role='listbox'] li[aria-selected='true'] {
  background: var(--cs-accent-soft);
  color: var(--cs-text);
}
.cs-nav ul[role='listbox'] li[aria-selected='true'] svg {
  color: var(--cs-accent);
}
</style>
