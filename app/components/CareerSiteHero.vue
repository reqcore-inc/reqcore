<script setup lang="ts">
import { ArrowDown } from 'lucide-vue-next'
import type { HeroData, CareerLogoStyle, CareerLogoBackdropStyle } from '~~/shared/career-site'

const props = defineProps<{
  data: HeroData
  name: string
  logo: string | null
  logoStyle?: CareerLogoStyle | null
  logoScale?: number | null
  logoBackdrop?: boolean | null
  logoBackdropStyle?: CareerLogoBackdropStyle | null
  banner: string | null
  bannerPosition: number
  jobCount: number
  preview?: boolean
}>()

const objectPosition = computed(() => `center ${Math.min(100, Math.max(0, props.bannerPosition ?? 50))}%`)
const overlay = computed(() => Math.min(80, Math.max(0, props.data.overlay)) / 100)

/** The hero's logo slot: only with an image, and never for the text-only style. */
const showLogo = computed(() => props.data.showLogo && !!props.logo && props.logoStyle !== 'name')

const { t } = useI18n()
const ctaLabel = computed(() => props.data.ctaLabel.trim() || t('career.viewOpenRoles'))
const headline = computed(() => props.data.headline.trim() || t('career.headlineWithName', { name: props.name }))
</script>

<template>
  <!--
    ── Cover: full-bleed image (or accent gradient) with text on top ──
    The cover fills the screen, with the top bar floating over it. In the
    builder there is no viewport to fill — the preview is a container, not an
    iframe — so it takes a 16:9 slice of the previewed device width instead,
    which keeps the phone and tablet frames honest.
  -->
  <div
    v-if="data.layout === 'cover'"
    class="relative flex flex-col justify-center overflow-hidden text-white"
    :class="preview ? 'min-h-[max(24rem,56.25cqw)]' : 'min-h-svh'"
    :style="banner ? undefined : { background: 'linear-gradient(135deg, var(--cs-accent) 0%, color-mix(in srgb, var(--cs-accent) 55%, #000) 100%)' }"
  >
    <img
      v-if="banner"
      :src="banner"
      :alt="`${name} banner`"
      class="absolute inset-0 size-full object-cover"
      :style="{ objectPosition }"
    >
    <div
      v-if="banner"
      class="absolute inset-0"
      :style="{ background: `linear-gradient(180deg, rgba(0,0,0,${overlay * 0.6}) 0%, rgba(0,0,0,${overlay}) 100%)` }"
    />
    <div v-else class="absolute inset-0 opacity-[0.12]" style="background-image: radial-gradient(circle at 20% 20%, #fff 0, transparent 40%), radial-gradient(circle at 80% 70%, #fff 0, transparent 35%)" />

    <div class="relative mx-auto w-full max-w-6xl px-6 py-24 @md:px-10 @md:py-32">
      <div v-if="showLogo" class="mb-8">
        <CareerSiteBrand
          :name="name" :logo="logo" :logo-style="logoStyle" :logo-scale="logoScale" :logo-backdrop="logoBackdrop" :logo-backdrop-style="logoBackdropStyle"
          size="lg" surface="image" :show-name="false"
        />
      </div>
      <h1
        class="max-w-3xl text-[calc(var(--cs-hero-scale)*2.25rem)] leading-[1.05] @md:text-[calc(var(--cs-hero-scale)*3.75rem)]"
        :style="{ fontFamily: 'var(--cs-font-heading)', fontWeight: 'var(--cs-heading-weight)', letterSpacing: 'var(--cs-heading-tracking)' }"
      >
        {{ headline }}
      </h1>
      <p v-if="data.subheadline.trim()" class="mt-6 max-w-2xl text-lg leading-relaxed text-white/85 @md:text-xl whitespace-pre-line">
        {{ data.subheadline }}
      </p>
      <div class="mt-10 flex flex-wrap items-center gap-4">
        <a
          href="#jobs"
          class="inline-flex items-center gap-2 rounded-[var(--cs-radius)] bg-white px-6 py-3 text-sm font-semibold text-neutral-900 shadow-lg transition hover:-translate-y-0.5 hover:shadow-xl"
          @click="preview && $event.preventDefault()"
        >
          {{ ctaLabel }}
          <ArrowDown class="size-4" />
        </a>
        <span v-if="jobCount > 0" class="text-sm font-medium text-white/80">
          {{ $t('career.openRolesCount', { count: jobCount }, jobCount) }}
        </span>
      </div>
    </div>
  </div>

  <!-- ── Split: text left, image right ── -->
  <div v-else-if="data.layout === 'split'" class="bg-[var(--cs-bg)]">
    <div class="mx-auto grid max-w-6xl items-center gap-12 px-6 py-20 @md:px-10 @lg:grid-cols-2 @lg:py-28">
      <div>
        <div v-if="showLogo" class="mb-8">
          <CareerSiteBrand
            :name="name" :logo="logo" :logo-style="logoStyle" :logo-scale="logoScale" :logo-backdrop="logoBackdrop" :logo-backdrop-style="logoBackdropStyle"
            size="md" surface="card" :show-name="false"
          />
        </div>
        <h1
          class="text-[calc(var(--cs-hero-scale)*2.25rem)] leading-[1.05] text-[var(--cs-text)] @md:text-[calc(var(--cs-hero-scale)*3rem)]"
          :style="{ fontFamily: 'var(--cs-font-heading)', fontWeight: 'var(--cs-heading-weight)', letterSpacing: 'var(--cs-heading-tracking)' }"
        >
          {{ headline }}
        </h1>
        <p v-if="data.subheadline.trim()" class="mt-6 max-w-xl text-lg leading-relaxed text-[var(--cs-muted)] whitespace-pre-line">
          {{ data.subheadline }}
        </p>
        <div class="mt-10 flex flex-wrap items-center gap-4">
          <a
            href="#jobs"
            class="inline-flex items-center gap-2 rounded-[var(--cs-radius)] bg-[var(--cs-accent)] px-6 py-3 text-sm font-semibold text-[var(--cs-accent-fg)] shadow-md transition hover:-translate-y-0.5 hover:shadow-lg"
            @click="preview && $event.preventDefault()"
          >
            {{ ctaLabel }}
            <ArrowDown class="size-4" />
          </a>
          <span v-if="jobCount > 0" class="text-sm font-medium text-[var(--cs-muted)]">
            {{ $t('career.openRolesCount', { count: jobCount }, jobCount) }}
          </span>
        </div>
      </div>
      <div class="relative">
        <div class="aspect-[4/3] overflow-hidden rounded-[calc(var(--cs-radius)*1.5)] border border-[var(--cs-border)] bg-[var(--cs-bg-alt)] shadow-2xl">
          <img v-if="banner" :src="banner" :alt="`${name} banner`" class="size-full object-cover" :style="{ objectPosition }">
          <div v-else class="size-full" style="background: linear-gradient(135deg, var(--cs-accent-soft) 0%, var(--cs-accent) 140%)" />
        </div>
        <div class="pointer-events-none absolute -bottom-6 -left-6 -z-10 size-40 rounded-full opacity-60 blur-3xl" style="background: var(--cs-accent)" />
      </div>
    </div>
  </div>

  <!-- ── Centered: plain background, optional image strip beneath ── -->
  <div v-else class="bg-[var(--cs-bg)]">
    <div class="mx-auto max-w-6xl px-6 pt-20 text-center @md:px-10 @lg:pt-28">
      <div v-if="showLogo" class="mb-8 flex justify-center">
        <CareerSiteBrand
          :name="name" :logo="logo" :logo-style="logoStyle" :logo-scale="logoScale" :logo-backdrop="logoBackdrop" :logo-backdrop-style="logoBackdropStyle"
          size="lg" surface="card" :show-name="false"
        />
      </div>
      <h1
        class="mx-auto max-w-4xl text-[calc(var(--cs-hero-scale)*2.25rem)] leading-[1.05] text-[var(--cs-text)] @md:text-[calc(var(--cs-hero-scale)*3.75rem)]"
        :style="{ fontFamily: 'var(--cs-font-heading)', fontWeight: 'var(--cs-heading-weight)', letterSpacing: 'var(--cs-heading-tracking)' }"
      >
        {{ headline }}
      </h1>
      <p v-if="data.subheadline.trim()" class="mx-auto mt-6 max-w-2xl text-lg leading-relaxed text-[var(--cs-muted)] @md:text-xl whitespace-pre-line">
        {{ data.subheadline }}
      </p>
      <div class="mt-10 flex flex-wrap items-center justify-center gap-4">
        <a
          href="#jobs"
          class="inline-flex items-center gap-2 rounded-[var(--cs-radius)] bg-[var(--cs-accent)] px-6 py-3 text-sm font-semibold text-[var(--cs-accent-fg)] shadow-md transition hover:-translate-y-0.5 hover:shadow-lg"
          @click="preview && $event.preventDefault()"
        >
          {{ ctaLabel }}
          <ArrowDown class="size-4" />
        </a>
        <span v-if="jobCount > 0" class="text-sm font-medium text-[var(--cs-muted)]">
          {{ $t('career.openRolesCount', { count: jobCount }, jobCount) }}
        </span>
      </div>
    </div>
    <div class="mx-auto max-w-6xl px-6 pb-4 pt-16 @md:px-10">
      <div v-if="banner" class="aspect-[21/9] overflow-hidden rounded-[calc(var(--cs-radius)*1.5)] border border-[var(--cs-border)] shadow-2xl">
        <img :src="banner" :alt="`${name} banner`" class="size-full object-cover" :style="{ objectPosition }">
      </div>
      <div v-else class="h-px w-full bg-[var(--cs-border)]" />
    </div>
  </div>
</template>
