<script setup lang="ts">
import type { GalleryData } from '~~/shared/career-site'

const props = defineProps<{
  data: GalleryData
  assets: Record<string, { url: string; alt: string; width: number | null; height: number | null }>
  preview?: boolean
}>()

const images = computed(() =>
  props.data.imageAssetIds.map((id) => props.assets[id]).filter((a): a is NonNullable<typeof a> => !!a))

/** Editorial mosaic: the first image spans two columns on wide layouts. */
function spanClass(index: number) {
  if (images.value.length >= 3 && index === 0) return '@md:col-span-2 @md:row-span-2'
  return ''
}
</script>

<template>
  <div class="mx-auto max-w-6xl px-6 @md:px-10">
    <CareerSiteSectionHeading :title="data.title" :intro="data.intro" />
    <div v-if="images.length" class="grid auto-rows-[180px] grid-cols-2 gap-3 @md:auto-rows-[220px] @md:grid-cols-4 @md:gap-4">
      <div
        v-for="(img, i) in images"
        :key="data.imageAssetIds[i]"
        class="overflow-hidden rounded-[var(--cs-radius)] bg-[var(--cs-bg-alt)]"
        :class="spanClass(i)"
      >
        <img :src="img.url" :alt="img.alt" loading="lazy" class="size-full object-cover transition duration-500 hover:scale-[1.03]">
      </div>
    </div>
    <div
      v-else-if="preview"
      class="grid auto-rows-[160px] grid-cols-2 gap-3 @md:grid-cols-4"
    >
      <div v-for="i in 4" :key="i" class="flex items-center justify-center rounded-[var(--cs-radius)] border border-dashed border-[var(--cs-border)] bg-[var(--cs-bg-alt)] text-xs text-[var(--cs-muted)]" :class="i === 1 ? '@md:col-span-2' : ''">
        Add photos
      </div>
    </div>
  </div>
</template>
