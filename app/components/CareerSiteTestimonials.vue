<script setup lang="ts">
import { Quote } from 'lucide-vue-next'
import type { TestimonialsData } from '~~/shared/career-site'

const props = defineProps<{
  data: TestimonialsData
  assets: Record<string, { url: string; alt: string }>
}>()

function portrait(id: string | null) {
  return id ? props.assets[id] ?? null : null
}
function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('') || '·'
}
</script>

<template>
  <div class="mx-auto max-w-6xl px-6 @md:px-10">
    <CareerSiteSectionHeading :title="data.title" :intro="data.intro" align="center" />
    <div
      v-if="data.items.length"
      class="grid gap-6"
      :class="data.items.length === 1 ? 'mx-auto max-w-3xl' : data.items.length === 2 ? '@md:grid-cols-2' : '@md:grid-cols-2 @lg:grid-cols-3'"
    >
      <figure
        v-for="item in data.items"
        :key="item.id"
        class="flex flex-col rounded-[var(--cs-radius)] border border-[var(--cs-border)] bg-[var(--cs-surface)] p-7"
      >
        <Quote class="size-6 text-[var(--cs-accent)]" />
        <blockquote class="mt-4 flex-1 text-lg leading-relaxed text-[var(--cs-text)]">
          {{ item.quote }}
        </blockquote>
        <figcaption class="mt-6 flex items-center gap-3">
          <img
            v-if="portrait(item.imageAssetId)"
            :src="portrait(item.imageAssetId)!.url"
            :alt="item.name"
            class="size-11 rounded-full object-cover"
          >
          <span
            v-else
            class="inline-flex size-11 items-center justify-center rounded-full text-sm font-semibold text-[var(--cs-accent)]"
            style="background: var(--cs-accent-soft)"
          >{{ initials(item.name) }}</span>
          <div class="min-w-0">
            <p class="truncate font-semibold text-[var(--cs-text)]">{{ item.name }}</p>
            <p v-if="item.role.trim()" class="truncate text-sm text-[var(--cs-muted)]">{{ item.role }}</p>
          </div>
        </figcaption>
      </figure>
    </div>
  </div>
</template>
