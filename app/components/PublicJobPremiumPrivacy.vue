<script setup lang="ts">
import { ArrowLeft } from 'lucide-vue-next'
import type { CareerTheme, CareerLogoStyle, CareerLogoBackdropStyle } from '~~/shared/career-site'
import { careerThemeStyle } from '~/utils/careerTheme'

/**
 * PublicJobPremiumPrivacy — the Art. 13 notice in the org's career-site theme,
 * for jobs on the `premium` page design (see shared/job-page-design.ts).
 *
 * The link to this page sits inside the application form, next to the box the
 * candidate has to tick. Following it used to land them in the neutral Reqcore
 * shell — mid-application, the brand dropping away reads as having left the
 * employer's site, on the one page whose job is to be trusted. So it keeps the
 * same top bar, palette, type and footer as the page the form is on, exactly as
 * the confirmation page does after submitting.
 *
 * The notice itself is the shared `JobPrivacyNotice`, passed in as the default
 * slot: the words must not differ between the two skins. The `.cs-notice` rules
 * below re-skin its card with the theme's variables rather than forking it.
 */
type PrivacyJob = {
  title: string
  slug: string
  organizationName?: string | null
  careerPageSlug?: string | null
  /** Plan entitlement resolved on the job payload; absent reads as yes. */
  poweredBy?: boolean
  workspaceMode?: 'recruiting' | 'grants' | null
  site?: {
    name: string
    logo: string | null
    logoStyle?: CareerLogoStyle | null
    logoScale?: number | null
    logoBackdrop?: boolean | null
    logoBackdropStyle?: CareerLogoBackdropStyle | null
    theme: CareerTheme | null
  } | null
}

const props = defineProps<{ job: PrivacyJob }>()

const { t } = useI18n()
const localePath = useLocalePath()
const { careerHomePath } = useCareerDomain()
const config = useRuntimeConfig()
const { openCookieSettings } = useAnalyticsConsent()
const { tw } = usePublicWording(() => props.job.workspaceMode)

const site = computed(() => props.job.site ?? null)
const orgName = computed(() => site.value?.name || props.job.organizationName || '')
const style = computed(() => careerThemeStyle(site.value?.theme))

const careerPath = computed(() =>
  props.job.careerPageSlug ? careerHomePath(props.job.careerPageSlug) : null)

/** The premium form is a section of the job page, so back means back to it. */
const applyPath = computed(() => localePath(`/jobs/${props.job.slug}`))

// The badge is a plan entitlement, resolved server-side on the job payload.
// Absent reads as "show it" — never white-label a page by accident.
const showPoweredBy = computed(() => props.job.poweredBy !== false)

const year = new Date().getFullYear()
</script>

<template>
  <div
    class="cs cs-notice relative flex min-h-full flex-1 flex-col bg-[var(--cs-bg)] text-[var(--cs-text)] antialiased"
    :style="[style, { fontFamily: 'var(--cs-font-body)' }]"
  >
    <!-- ── Top bar ───────────────────────────────────────── -->
    <CareerSiteNav
      scope="viewport"
      :cta-label="careerPath ? tw('jobs.premium.openRoles') : null"
      :cta-to="careerPath ? { path: careerPath, hash: '#jobs' } : null"
    >
      <template #brand>
        <NuxtLink
          v-if="careerPath"
          :to="careerPath"
          class="group flex min-w-0 items-center gap-3 no-underline transition-opacity hover:opacity-85"
        >
          <CareerSiteBrand
            :name="orgName"
            :logo="site?.logo"
            :logo-style="site?.logoStyle"
            :logo-scale="site?.logoScale"
            :logo-backdrop="site?.logoBackdrop"
            :logo-backdrop-style="site?.logoBackdropStyle"
            size="sm"
            surface="nav"
          />
        </NuxtLink>
        <CareerSiteBrand
          v-else
          :name="orgName"
          :logo="site?.logo"
          :logo-style="site?.logoStyle"
          :logo-scale="site?.logoScale"
          :logo-backdrop="site?.logoBackdrop"
          :logo-backdrop-style="site?.logoBackdropStyle"
          size="sm"
          surface="nav"
        />
      </template>
      <template #end>
        <LanguageSwitcher show-name align="right" />
      </template>
    </CareerSiteNav>

    <!-- ── The notice ────────────────────────────────────── -->
    <section class="flex-1 border-t border-[var(--cs-border)] bg-[var(--cs-bg-alt)]">
      <div class="mx-auto w-full max-w-2xl px-5 py-10 sm:px-6 md:py-16">
        <NuxtLink
          :to="{ path: applyPath, hash: '#apply' }"
          class="group mb-6 inline-flex items-center gap-1.5 text-sm text-[var(--cs-muted)] no-underline transition-colors hover:text-[var(--cs-text)]"
        >
          <ArrowLeft class="size-3.5 transition-transform group-hover:-translate-x-0.5" />
          {{ t('jobs.privacy.backToApplication') }}
        </NuxtLink>

        <slot />
      </div>
    </section>

    <!-- ── Footer ────────────────────────────────────────── -->
    <footer class="border-t border-[var(--cs-border)] bg-[var(--cs-bg)]">
      <div class="mx-auto flex max-w-6xl flex-col gap-3 px-6 py-8 text-xs text-[var(--cs-muted)] md:flex-row md:items-center md:justify-between md:px-10">
        <p>© {{ year }} {{ orgName }}</p>
        <p class="flex flex-wrap items-center gap-x-2">
          <template v-if="showPoweredBy">
            <span>
              {{ t('career.poweredBy') }}
              <a :href="config.public.marketingUrl" class="font-medium underline underline-offset-2 hover:text-[var(--cs-text)]">Reqcore</a>
            </span>
            <span aria-hidden="true">·</span>
          </template>
          <button type="button" class="underline underline-offset-2 hover:text-[var(--cs-text)]" @click="openCookieSettings">
            {{ t('career.cookieSettings') }}
          </button>
        </p>
      </div>
    </footer>
  </div>
</template>

<style>
/*
  Notice skin. `JobPrivacyNotice` is styled for the app's neutral surface ramp —
  a white card with `surface-*` type and `brand-*` links. Rather than fork the
  notice (two copies of an Art. 13 text is exactly the drift nobody notices
  until it matters), the card is re-skinned here in the theme's variables.

  Unlayered on purpose — Tailwind utilities live in `@layer utilities`, so these
  rules win regardless of utility order — and scoped under `.cs-notice`, so
  nothing else on the site is touched. `dark:` variants in the notice never
  apply here: the app's colour-mode class is not set on public career pages, and
  a dark *theme* is expressed through these variables instead.
*/
.cs-notice article {
  background: var(--cs-surface);
  border-radius: calc(var(--cs-radius) * 1.5);
  box-shadow: none;
  color: var(--cs-text);
}

/* Every hairline in the card — the header rule and the section dividers. */
.cs-notice article,
.cs-notice article * {
  border-color: var(--cs-border);
}

.cs-notice article h1 {
  font-family: var(--cs-font-heading);
  font-weight: var(--cs-heading-weight);
  letter-spacing: var(--cs-heading-tracking);
}

.cs-notice article :is(h1, h2),
.cs-notice article :is(.text-surface-950, .text-surface-900, .text-surface-800) {
  color: var(--cs-text);
}

.cs-notice article :is(p, li),
.cs-notice article :is(.text-surface-600, .text-surface-500, .text-surface-400) {
  color: var(--cs-muted);
}

.cs-notice article a {
  color: var(--cs-accent);
}

/* The band carrying the org's own notice, verbatim. */
.cs-notice article .bg-surface-50\/70 {
  background: var(--cs-bg-alt);
}
</style>
