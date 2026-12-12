<script setup lang="ts">
/**
 * One number on an analytics surface: the value, what it counts, and one line
 * of context under it.
 *
 * The tile is deliberately thin. It knows how to render a figure — the big
 * numeral, the optional period delta, the watermark, the hover ring — and
 * nothing about what the figure means; every label arrives already translated.
 * That is what lets the applications and candidates views draw the same row of
 * tiles from completely different data.
 */
import { ArrowDownRight, ArrowUpRight } from 'lucide-vue-next'
import type { Component } from 'vue'
import type { RouteLocationRaw } from 'vue-router'

/**
 * Tones are written out in full because Tailwind reads class names as literal
 * source text; a `text-${tone}-500` built at runtime compiles to nothing.
 */
const TONES = {
  brand: {
    ring: 'hover:ring-brand-500/25 dark:hover:ring-brand-400/25',
    mark: 'text-brand-500/[0.03] dark:text-brand-400/[0.05]',
    value: 'text-brand-600 dark:text-brand-400',
  },
  warning: {
    ring: 'hover:ring-warning-500/25 dark:hover:ring-warning-400/25',
    mark: 'text-warning-500/[0.03] dark:text-warning-400/[0.05]',
    value: 'text-warning-600 dark:text-warning-400',
  },
  success: {
    ring: 'hover:ring-success-500/25 dark:hover:ring-success-400/25',
    mark: 'text-success-500/[0.03] dark:text-success-400/[0.05]',
    value: 'text-success-600 dark:text-success-400',
  },
  accent: {
    ring: 'hover:ring-accent-500/25 dark:hover:ring-accent-400/25',
    mark: 'text-accent-500/[0.03] dark:text-accent-400/[0.05]',
    value: 'text-accent-600 dark:text-accent-400',
  },
} as const

export type StatTileTone = keyof typeof TONES

const props = withDefaults(defineProps<{
  /** The figure itself, already formatted. Use an em dash for "no value". */
  value: string | number
  label: string
  hint?: string
  icon: Component
  tone?: StatTileTone
  /**
   * Percentage change against the previous period. Null hides the badge —
   * growth from nothing has no percentage worth printing.
   */
  delta?: number | null
  /**
   * Tints the numeral in the tile's tone once it is above zero. For counts
   * that are a call to action ("to review"), where zero is the good state.
   */
  highlight?: boolean
  /** Makes the whole tile a link to the rows behind the number. */
  to?: RouteLocationRaw
}>(), {
  tone: 'brand',
  delta: null,
  highlight: false,
})

const NuxtLink = resolveComponent('NuxtLink')

const tone = computed(() => TONES[props.tone])
const isPositive = computed(() => (props.delta ?? 0) >= 0)
/** Only a number can be over zero; a formatted string is never a call to action. */
const isHighlighted = computed(() => props.highlight && typeof props.value === 'number' && props.value > 0)
</script>

<template>
  <component
    :is="to ? NuxtLink : 'div'"
    :to="to"
    class="group relative rounded-2xl bg-white dark:bg-surface-900 p-5 sm:p-6 overflow-hidden isolate ring-1 ring-surface-950/[0.04] dark:ring-white/[0.06] transition-all duration-300"
    :class="tone.ring"
  >
    <component :is="icon" class="absolute -bottom-3 -right-3 size-24 rotate-12 pointer-events-none" :class="tone.mark" />
    <div class="relative">
      <div class="flex items-baseline gap-2">
        <span
          class="text-3xl sm:text-4xl font-black tracking-tight leading-none"
          :class="isHighlighted ? tone.value : 'text-surface-900 dark:text-surface-50'"
        >{{ value }}</span>
        <span
          v-if="delta !== null && delta !== undefined"
          class="inline-flex items-center gap-0.5 text-xs font-semibold"
          :class="isPositive ? 'text-success-600 dark:text-success-400' : 'text-surface-400 dark:text-surface-500'"
        >
          <component :is="isPositive ? ArrowUpRight : ArrowDownRight" class="size-3.5" />
          {{ Math.abs(delta) }}%
        </span>
      </div>
      <span class="block mt-3 text-2xs font-semibold uppercase tracking-[0.1em] text-surface-400 dark:text-surface-500">
        {{ label }}
      </span>
      <p v-if="hint" class="text-2xs text-surface-400 dark:text-surface-600 mt-1">
        {{ hint }}
      </p>
    </div>
  </component>
</template>
