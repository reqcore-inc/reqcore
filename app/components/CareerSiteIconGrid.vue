<script setup lang="ts">
import type { IconItem } from '~~/shared/career-site'

/** Shared grid for the Values and Benefits sections. */
const props = defineProps<{
  title: string
  intro: string
  items: IconItem[]
  /**
   * 'cards' is the Benefits treatment: an editorial grid of hairline-ruled
   * entries, no icons and no motion. 'plain' keeps the icon plate for Values.
   */
  variant?: 'cards' | 'plain'
}>()

/**
 * Two and four items are stranded by a three-column grid — four leaves a lone
 * entry on its own row — so even counts settle into two wider columns.
 */
const columns = computed(() =>
  props.items.length === 2 || props.items.length === 4 ? '@lg:grid-cols-2' : '@lg:grid-cols-3',
)
</script>

<template>
  <div class="mx-auto max-w-6xl px-6 @md:px-10">
    <CareerSiteSectionHeading :title="title" :intro="intro" />

    <!-- Benefits: quiet rule above each entry, typography carries the weight. -->
    <div
      v-if="items.length && variant === 'cards'"
      class="grid gap-x-10 gap-y-10 @sm:grid-cols-2 @md:gap-y-12"
      :class="columns"
    >
      <div
        v-for="item in items"
        :key="item.id"
        class="border-t border-[var(--cs-border)] pt-6"
      >
        <h3
          class="text-[17px] font-semibold text-balance text-[var(--cs-text)]"
          :style="{ fontFamily: 'var(--cs-font-heading)', letterSpacing: 'var(--cs-heading-tracking)' }"
        >
          {{ item.title || '—' }}
        </h3>
        <p v-if="item.text.trim()" class="mt-2 text-[15px] leading-relaxed text-pretty text-[var(--cs-muted)]">
          {{ item.text }}
        </p>
      </div>
    </div>

    <!-- Values: airy grid with a small icon plate beside the title, no motion. -->
    <div
      v-else-if="items.length"
      class="grid gap-6 @sm:grid-cols-2"
      :class="columns"
    >
      <div
        v-for="item in items"
        :key="item.id"
        class="py-2"
      >
        <div class="flex items-center gap-3">
          <div
            class="inline-flex size-10 shrink-0 items-center justify-center rounded-[var(--cs-radius)] text-[var(--cs-accent)]"
            style="background: var(--cs-accent-soft)"
          >
            <CareerSiteIcon :name="item.icon" class="size-[18px]" />
          </div>
          <h3
            class="text-lg font-semibold text-balance text-[var(--cs-text)]"
            :style="{ fontFamily: 'var(--cs-font-heading)', letterSpacing: 'var(--cs-heading-tracking)' }"
          >
            {{ item.title || '—' }}
          </h3>
        </div>
        <p v-if="item.text.trim()" class="mt-2 text-[15px] leading-relaxed text-pretty text-[var(--cs-muted)]">
          {{ item.text }}
        </p>
      </div>
    </div>
  </div>
</template>
