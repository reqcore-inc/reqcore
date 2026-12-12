<script setup lang="ts">
import { ArrowRight } from 'lucide-vue-next'
import type { CtaData } from '~~/shared/career-site'

const props = withDefaults(defineProps<{
  data: CtaData
  preview?: boolean
  /**
   * Where `#jobs` resolves to. On the career page the roles list is on the same
   * page, so the anchor is right; on a premium job page it is not — that page
   * passes the career site's path instead, or null when there is none.
   */
  jobsHref?: string | null
}>(), { preview: false, jobsHref: '#jobs' })

const href = computed(() => {
  const value = props.data.buttonHref.trim() || '#jobs'
  return value === '#jobs' ? (props.jobsHref ?? '#jobs') : value
})
// Only links that leave the site open in a new tab; a resolved career-page
// path is internal even though it is not an anchor.
const external = computed(() => /^(https?:|mailto:)/i.test(href.value))
</script>

<template>
  <div class="mx-auto max-w-6xl px-6 @md:px-10">
    <div
      class="relative overflow-hidden rounded-[calc(var(--cs-radius)*1.5)] px-8 py-14 text-center @md:px-16 @md:py-20"
      style="background: linear-gradient(135deg, var(--cs-accent) 0%, color-mix(in srgb, var(--cs-accent) 65%, #000) 100%)"
    >
      <div class="absolute inset-0 opacity-[0.12]" style="background-image: radial-gradient(circle at 15% 30%, #fff 0, transparent 40%), radial-gradient(circle at 85% 80%, #fff 0, transparent 35%)" />
      <div class="relative">
        <h2
          class="mx-auto max-w-2xl text-3xl leading-tight text-white @md:text-4xl"
          :style="{ fontFamily: 'var(--cs-font-heading)', fontWeight: 'var(--cs-heading-weight)', letterSpacing: 'var(--cs-heading-tracking)' }"
        >
          {{ data.title }}
        </h2>
        <p v-if="data.text.trim()" class="mx-auto mt-4 max-w-xl text-lg text-white/85">{{ data.text }}</p>
        <a
          v-if="data.buttonLabel.trim()"
          :href="href"
          :target="external ? '_blank' : undefined"
          :rel="external ? 'noopener noreferrer' : undefined"
          class="mt-8 inline-flex items-center gap-2 rounded-[var(--cs-radius)] bg-white px-6 py-3 text-sm font-semibold text-neutral-900 shadow-lg transition hover:-translate-y-0.5 hover:shadow-xl"
          @click="preview && $event.preventDefault()"
        >
          {{ data.buttonLabel }}
          <ArrowRight class="size-4" />
        </a>
      </div>
    </div>
  </div>
</template>
