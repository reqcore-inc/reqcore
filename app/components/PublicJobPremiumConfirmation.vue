<script setup lang="ts">
import { ArrowRight, Check } from 'lucide-vue-next'
import type { CareerTheme, CareerLogoStyle, CareerLogoBackdropStyle } from '~~/shared/career-site'
import { JOB_TYPES } from '~~/shared/job-types'
import { careerThemeStyle } from '~/utils/careerTheme'

/**
 * PublicJobPremiumConfirmation — the "application received" page for jobs on
 * the `premium` page design (see shared/job-page-design.ts).
 *
 * The candidate just submitted the form at the end of `PublicJobPremiumPage`,
 * which wears the org's career-page theme. Landing them back in the neutral
 * Reqcore shell read as leaving the site mid-flow, so this page keeps the same
 * top bar, palette, type and footer: one more page of the site they applied
 * on. Light or dark follows the theme's appearance, not the app's colour
 * mode — the app's `dark` class is never set on public career pages.
 */
type ConfirmationJob = {
  title: string
  type: string
  location?: string | null
  remoteStatus?: string | null
  positionPercentage?: number | null
  organizationName?: string | null
  careerPageSlug?: string | null
  /** Plan entitlement resolved on the job payload; absent reads as yes. */
  poweredBy?: boolean
  /** Org setting: applicants get a link to update their application. Absent reads as yes. */
  livingApplications?: boolean
  isOpenApplication?: boolean
  /** A grants workspace's programme: grant wording, no employment details. */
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

const props = defineProps<{ job: ConfirmationJob }>()

const { t } = useI18n()
const localePath = useLocalePath()
const { careerHomePath } = useCareerDomain()
const config = useRuntimeConfig()
const { openCookieSettings } = useAnalyticsConsent()
const { isGrants, tw, wordingKey } = usePublicWording(() => props.job.workspaceMode)

const site = computed(() => props.job.site ?? null)
const orgName = computed(() => site.value?.name || props.job.organizationName || '')
const style = computed(() => careerThemeStyle(site.value?.theme))

const careerPath = computed(() =>
  props.job.careerPageSlug ? careerHomePath(props.job.careerPageSlug) : null)

/** "Full-time · 60 % · Hybrid · Oslo" — the same line the job page shows under its title. */
const typeLabels = computed<Record<string, string>>(() =>
  Object.fromEntries(JOB_TYPES.map(type => [type, t(`career.type.${type}`)])))
const remoteLabels = computed<Record<string, string>>(() => ({
  remote: t('career.remote.remote'),
  hybrid: t('career.remote.hybrid'),
  onsite: t('career.remote.onsite'),
}))
const subline = computed(() => [
  // A programme has no employment type, position size or workplace.
  isGrants.value ? null : typeLabels.value[props.job.type] ?? props.job.type,
  !isGrants.value && props.job.positionPercentage ? t('jobs.detail.positionPercentage', { percent: props.job.positionPercentage }) : null,
  !isGrants.value && props.job.remoteStatus ? remoteLabels.value[props.job.remoteStatus] ?? props.job.remoteStatus : null,
  props.job.location,
].filter((v): v is string => !!v).join(' · '))

// The badge is a plan entitlement, resolved server-side on the job payload.
// Absent reads as "show it" — never white-label a page by accident.
const showPoweredBy = computed(() => props.job.poweredBy !== false)

const year = new Date().getFullYear()
</script>

<template>
  <div
    class="cs relative flex min-h-full flex-1 flex-col bg-[var(--cs-bg)] text-[var(--cs-text)] antialiased"
    :style="[style, { fontFamily: 'var(--cs-font-body)' }]"
  >
    <!-- ── Top bar ───────────────────────────────────────── -->
    <!-- The shared career-site bar, in normal flow: there is no hero photo
         here, so it takes its colours from the theme. -->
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

    <!-- ── Confirmation ──────────────────────────────────── -->
    <!-- The same quiet column the form sat in: eyebrow, heading in the theme's
         display face, one paragraph, the role, and the way back. The accent
         appears where it did on the form — the eyebrow and the primary pill. -->
    <section class="flex flex-1 items-center border-t border-[var(--cs-border)] bg-[var(--cs-bg-alt)]">
      <div class="mx-auto w-full max-w-2xl px-5 py-16 sm:px-6 md:py-24">
        <span
          class="flex size-14 items-center justify-center rounded-full bg-[var(--cs-accent-soft)] text-[var(--cs-accent)]"
          aria-hidden="true"
        >
          <Check class="size-7" :stroke-width="2.5" />
        </span>

        <p class="mt-8 text-2xs font-semibold uppercase tracking-[0.24em] text-[var(--cs-accent)]">
          {{ t('jobs.confirmation.received') }}
        </p>
        <h1
          class="mt-3 text-3xl leading-tight text-[var(--cs-text)] md:mt-4 md:text-5xl"
          :style="{ fontFamily: 'var(--cs-font-heading)', fontWeight: 'var(--cs-heading-weight)', letterSpacing: 'var(--cs-heading-tracking)' }"
        >
          {{ t('jobs.confirmation.title') }}
        </h1>
        <p class="mt-5 max-w-xl text-lg leading-8 text-[var(--cs-muted)]">
          <i18n-t :keypath="wordingKey('jobs.confirmation.thanksWithTitle')" tag="span">
            <template #title>
              <strong class="font-semibold text-[var(--cs-text)]">{{ job.title }}</strong>
            </template>
          </i18n-t>
        </p>
        <!-- Living application: the receipt email carries the manage link.
             Not for open applications, which get their own acknowledgement. -->
        <p v-if="job.livingApplications !== false && !job.isOpenApplication" class="mt-3 text-sm leading-6 text-[var(--cs-muted)]">{{ tw('jobs.confirmation.manageHint') }}</p>

        <!-- The role, as the sticky apply bar showed it. -->
        <div class="mt-10 rounded-[var(--cs-radius)] border border-[var(--cs-border)] bg-[var(--cs-surface)] px-5 py-4">
          <p class="truncate text-sm font-semibold text-[var(--cs-text)]">{{ job.title }}</p>
          <p class="mt-0.5 truncate text-xs text-[var(--cs-muted)]">
            {{ [orgName, subline].filter(Boolean).join(' · ') }}
          </p>
        </div>

        <div class="mt-10 flex flex-col gap-3 sm:flex-row sm:items-center">
          <NuxtLink
            v-if="careerPath"
            :to="careerPath"
            class="group inline-flex min-h-11 items-center justify-center gap-2 rounded-[var(--cs-radius)] bg-[var(--cs-accent)] px-6 py-2.5 text-sm font-semibold text-[var(--cs-accent-fg)] no-underline shadow-md transition hover:-translate-y-0.5 hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cs-accent-ring)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--cs-bg-alt)]"
          >
            <span class="max-w-72 truncate">{{ tw('jobs.confirmation.backToCareerPage', { name: orgName }) }}</span>
            <ArrowRight class="size-4 shrink-0 transition-transform group-hover:translate-x-0.5" />
          </NuxtLink>
          <NuxtLink
            :to="localePath('/jobs')"
            class="inline-flex min-h-11 items-center justify-center gap-2 rounded-[var(--cs-radius)] px-6 py-2.5 text-sm font-semibold no-underline transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cs-accent-ring)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--cs-bg-alt)]"
            :class="careerPath
              ? 'border border-[var(--cs-border)] text-[var(--cs-text)] hover:border-[var(--cs-accent-ring)] hover:bg-[var(--cs-surface)]'
              : 'bg-[var(--cs-accent)] text-[var(--cs-accent-fg)] shadow-md hover:-translate-y-0.5 hover:shadow-lg'"
          >
            {{ tw('jobs.confirmation.browseMore') }}
            <ArrowRight v-if="!careerPath" class="size-4 shrink-0" />
          </NuxtLink>
        </div>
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
