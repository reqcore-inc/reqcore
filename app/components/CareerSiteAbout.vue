<script setup lang="ts">
import type { AboutData } from '~~/shared/career-site'

const props = defineProps<{
  data: AboutData
  assets: Record<string, { url: string; alt: string; width: number | null; height: number | null }>
}>()

const image = computed(() => (props.data.imageAssetId ? props.assets[props.data.imageAssetId] ?? null : null))
/** Older sections have no `align`, so an absent value keeps the original left alignment. */
const centered = computed(() => props.data.align === 'center')
</script>

<template>
  <div class="mx-auto max-w-6xl px-6 @md:px-10">
    <!-- Without a photo the story takes the full width rather than sitting in a half-empty grid. -->
    <div class="grid items-center gap-12 @lg:gap-16" :class="image ? '@lg:grid-cols-12' : ''">
      <div
        :class="[
          image ? '@lg:col-span-6' : 'mx-auto w-full max-w-3xl',
          image && data.imagePosition === 'left' ? '@lg:order-2' : '',
          centered ? 'text-center' : '',
        ]"
      >
        <h2
          v-if="data.title.trim()"
          class="text-3xl leading-tight text-[var(--cs-text)] @md:text-4xl"
          :style="{ fontFamily: 'var(--cs-font-heading)', fontWeight: 'var(--cs-heading-weight)', letterSpacing: 'var(--cs-heading-tracking)' }"
        >
          {{ data.title }}
        </h2>
        <!-- Inside-markers keep list bullets with the centered text instead of stranded in the margin. -->
        <div class="cs-prose mt-6 text-lg" :class="centered ? '[&_ol]:list-inside [&_ul]:list-inside [&_ol]:pl-0 [&_ul]:pl-0' : ''">
          <MarkdownDescription :value="data.body" />
        </div>
      </div>
      <div
        v-if="image"
        class="@lg:col-span-6"
        :class="data.imagePosition === 'left' ? '@lg:order-1' : ''"
      >
        <div class="overflow-hidden rounded-[calc(var(--cs-radius)*1.5)] border border-[var(--cs-border)] shadow-xl">
          <img
            :src="image.url"
            :alt="image.alt"
            :width="image.width ?? undefined"
            :height="image.height ?? undefined"
            loading="lazy"
            class="aspect-[4/3] size-full object-cover"
          >
        </div>
      </div>
    </div>
  </div>
</template>
