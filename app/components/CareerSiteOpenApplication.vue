<script setup lang="ts">
import { ArrowRight, Inbox } from 'lucide-vue-next'
import type { OpenApplicationData } from '~~/shared/career-site'

/**
 * The open-application block on a career page.
 *
 * Visually quieter than the CTA it sits near, on purpose. The CTA is the
 * page's closing pitch; this is a second door for the visitor the roles list
 * just disappointed, and it reads better as an offer than as a shout.
 *
 * Renders nothing without a destination. The block is part of the default
 * templates, so a page can carry it before its org has set an open application
 * up — and a button that goes nowhere is worse than no button.
 */
const props = withDefaults(defineProps<{
  data: OpenApplicationData
  /** Apply URL of the org's open application, or null when it has none. */
  applyHref?: string | null
  /** Editor mode: the button is inert and the block always renders. */
  preview?: boolean
}>(), { applyHref: null, preview: false })

const href = computed(() => props.applyHref ?? '#')
const visible = computed(() => props.preview || Boolean(props.applyHref))
</script>

<template>
  <div v-if="visible" class="mx-auto max-w-4xl px-6 @md:px-10">
    <div
      class="rounded-[calc(var(--cs-radius)*1.25)] border border-[var(--cs-border)] bg-[var(--cs-bg)] px-8 py-10 text-center @md:px-14 @md:py-12"
    >
      <span
        class="mx-auto mb-5 flex size-11 items-center justify-center rounded-full"
        style="background: color-mix(in srgb, var(--cs-accent) 12%, transparent); color: var(--cs-accent)"
      >
        <Inbox class="size-5" />
      </span>

      <h2
        class="mx-auto max-w-xl text-2xl leading-tight @md:text-3xl"
        :style="{ fontFamily: 'var(--cs-font-heading)', fontWeight: 'var(--cs-heading-weight)', letterSpacing: 'var(--cs-heading-tracking)' }"
      >
        {{ data.title }}
      </h2>

      <p v-if="data.text.trim()" class="mx-auto mt-3 max-w-xl text-base text-[var(--cs-muted)]">
        {{ data.text }}
      </p>

      <!-- In preview the whole page is scenery: a click selects the section
           rather than navigating, so the anchor must not follow its href. -->
      <NuxtLink
        v-if="data.buttonLabel.trim()"
        :to="preview ? undefined : href"
        class="mt-7 inline-flex items-center gap-2 rounded-[var(--cs-radius)] px-6 py-3 text-sm font-semibold text-white shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
        style="background: var(--cs-accent)"
        @click="preview && $event.preventDefault()"
      >
        {{ data.buttonLabel }}
        <ArrowRight class="size-4" />
      </NuxtLink>
    </div>
  </div>
</template>
