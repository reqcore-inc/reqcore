<script setup lang="ts">
import { ArrowDown, ArrowRight, ChevronDown } from 'lucide-vue-next'
import type { CareerSection, CareerTheme, CareerLogoStyle, CareerLogoBackdropStyle } from '~~/shared/career-site'
import type { CareerSiteAsset } from '~/components/CareerSiteRenderer.vue'
import { clampHeroTitleWidth, resolveJobHeroImage } from '~~/shared/job-page-design'
import { resolveJobPageSections } from '~~/shared/job-page-content'
import { JOB_TYPES } from '~~/shared/job-types'
import { careerThemeStyle } from '~/utils/careerTheme'

/**
 * PublicJobPremiumPage — the `premium` job page design (see
 * shared/job-page-design.ts).
 *
 * One page, top to bottom: a full-bleed photo hero with the apply button, the
 * description, the org's "about" story from its career page, and the
 * application form at the end. "Apply" never leaves the page — it scrolls
 * to the form, and a compact bar follows the candidate once the hero's apply
 * button has scrolled out of view so the button is always one tap away.
 *
 * Rendered inside the org's career-page theme (`careerThemeStyle`), so it reads
 * as another page of the same site the candidate came from. The form itself is
 * the shared `ApplicationFormBody`; the `.cs-apply` skin below re-skins it
 * with the theme's variables instead of forking the layout.
 *
 * Everything below the hero is an ordered section list (see
 * shared/job-page-content.ts) — the description and the form are its two
 * anchors, and a recruiter can add the company story, photos, text, a video or
 * a closing call to action between them in the page builder. This component is
 * also the builder's live preview (`preview`), so the editor is WYSIWYG.
 */
type PremiumJob = {
  id: string
  title: string
  slug: string
  description?: string | null
  location?: string | null
  type: string
  department?: string | null
  remoteStatus?: string | null
  experienceLevel?: string | null
  salaryMin?: number | null
  salaryMax?: number | null
  salaryCurrency?: string | null
  salaryUnit?: string | null
  salaryNegotiable?: boolean | null
  validThrough?: string | null
  openings?: number | null
  positionPercentage?: number | null
  startDate?: string | null
  publishedAt?: string | null
  createdAt: string
  organizationName?: string | null
  careerPageSlug?: string | null
  phoneRequirement?: 'hidden' | 'optional' | 'required'
  resumeRequirement?: 'hidden' | 'optional' | 'required'
  requireCoverLetter?: boolean
  aiScreeningEnabled?: boolean
  /** An enabled knockout rule can reject on submit with nobody reading it — Art. 22. */
  automatedRejectionEnabled?: boolean
  /** Self-hosted instance: the notice must not name Reqcore as processor. */
  selfHosted?: boolean
  questions?: { id: string; type: string; label: string; description?: string | null; required: boolean; options?: string[] | null }[]
  heroImage?: { url: string; position: number } | null
  /** Widest the hero title runs, in rem. Absent uses the default. */
  heroTitleWidth?: number | null
  /** Ordered page content below the hero. Null falls back to the default sequence. */
  pageSections?: CareerSection[] | null
  /** Media-library images the sections reference, by asset id. */
  pageAssets?: Record<string, CareerSiteAsset> | null
  /** A grants workspace's programme: grant wording, no employment details. */
  workspaceMode?: 'recruiting' | 'grants' | null
  /** Whether the footer carries the "Powered by Reqcore" badge (a plan
   *  entitlement — see the public job endpoint). Absent reads as yes. */
  poweredBy?: boolean
  site?: {
    name: string
    logo: string | null
    logoStyle?: CareerLogoStyle | null
    logoScale?: number | null
    logoBackdrop?: boolean | null
    logoBackdropStyle?: CareerLogoBackdropStyle | null
    banner: { url: string; position: number } | null
    theme: CareerTheme | null
    about: { title: string; body: string; image: { url: string; alt: string } | null } | null
  } | null
}

const props = withDefaults(defineProps<{
  job: PremiumJob
  /** Source-tracking params (?ref=, utm_*) forwarded onto internal links. */
  applyQuery?: Record<string, string>
  /** Builder mode: hidden sections stay visible, and clicking one selects it. */
  preview?: boolean
  /** Builder: the section outlined in the preview. */
  selectedId?: string | null
}>(), {
  applyQuery: () => ({}),
  preview: false,
  selectedId: null,
})

const emit = defineEmits<{ select: [id: string] }>()

const { t, locale } = useI18n()
const localePath = useLocalePath()
const { careerHomePath } = useCareerDomain()
const route = useRoute()
const config = useRuntimeConfig()
const { openCookieSettings } = useAnalyticsConsent()
const { isGrants, tw } = usePublicWording(() => props.job.workspaceMode)

const site = computed(() => props.job.site ?? null)
const orgName = computed(() => site.value?.name || props.job.organizationName || '')
const style = computed(() => careerThemeStyle(site.value?.theme))

const careerPath = computed(() =>
  props.job.careerPageSlug ? { path: careerHomePath(props.job.careerPageSlug), query: props.applyQuery } : null)

/** `#jobs` on a job page has nowhere to go — resolve it to the career site. */
const careerJobsHref = computed(() => {
  const target = careerPath.value
  if (!target) return null
  const query = new URLSearchParams(target.query as Record<string, string>).toString()
  return `${target.path}${query ? `?${query}` : ''}#jobs`
})

const assetMap = computed(() => props.job.pageAssets ?? {})

/**
 * The page's content. A job saved before the builder existed (or never opened
 * in it) has no list, so it falls back to the default sequence — which renders
 * exactly what this layout showed when the order was hard-coded.
 */
const sections = computed(() => resolveJobPageSections(props.job.pageSections, orgName.value))
const visibleSections = computed(() => sections.value.filter((s) => props.preview || s.visible))

/** Alternate surfaces so consecutive blocks read as distinct, as on the career site. */
function sectionBg(index: number) {
  return index % 2 === 0 ? 'bg-[var(--cs-bg)]' : 'bg-[var(--cs-bg-alt)]'
}

function onSelect(section: CareerSection) {
  if (props.preview) emit('select', section.id)
}

/**
 * The form section owns the `#apply` anchor and the sticky bar's target, so its
 * element is captured as the list renders rather than through a static ref.
 */
function setApplyEl(el: Element | ComponentPublicInstance | null) {
  applyEl.value = (el as HTMLElement | null) ?? null
}

// ─────────────────────────────────────────────
// Hero
// ─────────────────────────────────────────────
const hero = computed(() => resolveJobHeroImage({ jobHero: props.job.heroImage, siteBanner: site.value?.banner }))
const heroObjectPosition = computed(() => `center ${hero.value?.position ?? 50}%`)
/** The title's measure. `min()` keeps it inside the padding on a phone. */
const heroTitleStyle = computed(() => ({ maxWidth: `min(100%, ${clampHeroTitleWidth(props.job.heroTitleWidth)}rem)` }))

// ─────────────────────────────────────────────
// Labels
// ─────────────────────────────────────────────
const typeLabels = computed<Record<string, string>>(() =>
  Object.fromEntries(JOB_TYPES.map(type => [type, t(`career.type.${type}`)])))
const remoteLabels = computed<Record<string, string>>(() => ({
  remote: t('career.remote.remote'),
  hybrid: t('career.remote.hybrid'),
  onsite: t('career.remote.onsite'),
}))

/** "Engineering · Oslo, Norway" above the title; whichever parts exist. */
const eyebrow = computed(() =>
  [props.job.department, props.job.location].filter((v): v is string => !!v && v.trim().length > 0).join(' · '))

/**
 * "Full-time · 60 % · Hybrid" — the shape of the role, under the title.
 *
 * Without the location on purpose: the eyebrow directly above already states
 * it, and having it in both put the same city on screen twice in one hero, a
 * third time in the line above the form, and a fourth in the sticky bar.
 */
// A grants programme has no employment type, position size or workplace: the
// programme form hides those fields, so what is stored is only the default
// ("Full-time"), never something the funder chose. The line is left empty.
const subline = computed(() => [
  isGrants.value ? null : typeLabels.value[props.job.type] ?? props.job.type,
  !isGrants.value && props.job.positionPercentage ? t('jobs.detail.positionPercentage', { percent: props.job.positionPercentage }) : null,
  !isGrants.value && props.job.remoteStatus ? remoteLabels.value[props.job.remoteStatus] ?? props.job.remoteStatus : null,
].filter((v): v is string => !!v).join(' · '))

/**
 * The same line plus the place, for the two spots that stand on their own —
 * the sticky bar and the line above the form. Neither is ever on screen with
 * the hero's eyebrow, so there the location is stated once, not repeated.
 */
const sublineWithPlace = computed(() =>
  [subline.value, props.job.location?.trim()].filter(Boolean).join(' · '))

/**
 * Deadline and start date are calendar days, not instants: the dashboard
 * stores the deadline as the last moment of that day in UTC and the start date
 * as YYYY-MM-DD. Formatting in UTC prints the day that was chosen — in the
 * viewer's own zone a 17 September deadline read as the 18th in Oslo.
 */
function formatDate(value: string) {
  return new Date(value).toLocaleDateString(locale.value, { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
}

/**
 * "Apply by 30 September · Starts 1 November · 3 openings" — the facts a
 * candidate decides on, shown under the subline in the hero and above the form.
 * Each part is only present when the role states it.
 */
const keyDates = computed(() => [
  props.job.validThrough ? t('jobs.detail.applyBy', { date: formatDate(props.job.validThrough) }) : null,
  props.job.startDate && !isGrants.value ? t('jobs.detail.startsOn', { date: formatDate(props.job.startDate) }) : null,
  props.job.openings && props.job.openings > 1 ? tw('jobs.detail.openings', { count: props.job.openings }, props.job.openings) : null,
].filter((v): v is string => !!v).join(' · '))

// ─────────────────────────────────────────────
// Scrolling: the apply button scrolls to the form, and a compact bar follows
// the candidate between the hero and the form. The bar is keyed to the hero's
// own apply button (not the whole hero): the moment that button leaves the
// viewport the bar takes over, so there is never a stretch without one.
// ─────────────────────────────────────────────
const heroCtaEl = ref<HTMLElement | null>(null)
const contentEl = ref<HTMLElement | null>(null)
const applyEl = ref<HTMLElement | null>(null)
const heroCtaVisible = ref(true)
const applyVisible = ref(false)
const showStickyBar = computed(() => !heroCtaVisible.value && !applyVisible.value)
/** The cookie banner shares the bottom edge; the bar sits on top of it rather than under it. */
const consentInset = useConsentBannerInset()

function scrollTo(el: HTMLElement | null) {
  el?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

/**
 * Scroll to the form *and* move focus into it.
 *
 * Scrolling alone moves the viewport and nothing else: the next Tab press
 * carries on from the hero button at the top of the page, and a screen-reader
 * user hears nothing happen at all. The form section is `tabindex="-1"` so it
 * can take focus without becoming a tab stop; `preventScroll` leaves the smooth
 * scroll above to do the travelling.
 */
function scrollToApply() {
  const el = applyEl.value
  if (!el) return
  el.scrollIntoView({ behavior: 'smooth', block: 'start' })
  el.focus({ preventScroll: true })
}

onMounted(() => {
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (entry.target === heroCtaEl.value) heroCtaVisible.value = entry.isIntersecting
      if (entry.target === applyEl.value) applyVisible.value = entry.isIntersecting
    }
  }, { threshold: 0 })
  if (heroCtaEl.value) observer.observe(heroCtaEl.value)
  if (applyEl.value) observer.observe(applyEl.value)
  onBeforeUnmount(() => observer.disconnect())

  // /jobs/:slug/apply redirects here with #apply. The browser handles the hash
  // on a fresh load; after a client-side navigation it may not.
  if (route.hash === '#apply') nextTick(() => applyEl.value?.scrollIntoView({ block: 'start' }))
})

// ─────────────────────────────────────────────
// Form — shared logic with the classic apply page.
// ─────────────────────────────────────────────
const jobRef = toRef(props, 'job')
const {
  form, responses, resumeFile, coverLetterText, privacyAccepted, talentBankOptIn,
  isSubmitting, errors, submitError, handleFileSelected, clearError, handleSubmit,
  draftState, saveDraft, uploadProgress,
} = usePublicApplicationForm(props.job.slug, jobRef, {
  // In the builder this form is scenery around the recruiter's own page: it
  // must not emit candidate funnel events, and must not prompt them about
  // unsaved answers on the way out of the editor.
  preview: () => props.preview,
})

/** The apply button's text: the builder's own label, else the workspace default. */
const formSection = computed(() => sections.value.find((s) => s.type === 'form'))
const applyLabel = computed(() => {
  const custom = formSection.value?.type === 'form' ? formSection.value.data.buttonLabel?.trim() : ''
  return custom || tw('jobs.premium.applyForThisJob')
})
/** The phone-width sticky bar keeps a one-word default; a custom label is used everywhere. */
const stickyApplyLabel = computed(() => {
  const custom = formSection.value?.type === 'form' ? formSection.value.data.buttonLabel?.trim() : ''
  return custom || tw('jobs.premium.stickyApply')
})

const organizationLabel = computed(() => orgName.value || t('retention.privacy.thisOrganization'))
const privacyHref = computed(() => localePath(`/jobs/${props.job.slug}/privacy`))

// The badge is a plan entitlement, resolved server-side on the job payload.
// Absent reads as "show it" — never white-label a page by accident.
const showPoweredBy = computed(() => props.job.poweredBy !== false)

const year = new Date().getFullYear()
</script>

<template>
  <div
    class="cs premium-job relative flex min-h-full flex-1 flex-col bg-[var(--cs-bg)] text-[var(--cs-text)] antialiased"
    :class="{ 'premium-job--brand-hero': !hero }"
    :style="[style, { fontFamily: 'var(--cs-font-body)' }]"
  >
    <!-- ── Top bar ───────────────────────────────────────── -->
    <!-- The shared career-site bar, so this page, the career site it came from
         and the application form all wear the same header. -->
    <CareerSiteNav
      over-image
      scope="viewport"
      :cta-label="careerPath ? tw('jobs.premium.openRoles') : null"
      :cta-to="careerPath ? { ...careerPath, hash: '#jobs' } : null"
    >
      <template #brand>
        <NuxtLink
          v-if="careerPath"
          :to="careerPath"
          class="group flex min-w-0 items-center gap-3 no-underline"
        >
          <CareerSiteBrand
            :name="orgName"
            :logo="site?.logo"
            :logo-style="site?.logoStyle"
            :logo-scale="site?.logoScale"
            :logo-backdrop="site?.logoBackdrop"
            :logo-backdrop-style="site?.logoBackdropStyle"
            size="sm"
            surface="image"
            class="text-white transition-opacity group-hover:opacity-85"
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
          surface="image"
          class="text-white"
        />
      </template>
      <template #end>
        <LanguageSwitcher show-name align="right" />
      </template>
    </CareerSiteNav>

    <!-- ── Hero ──────────────────────────────────────────── -->
    <!-- Without a photo the hero is the brand gradient (`.cs-brand-deep` below). -->
    <section
      class="relative isolate flex min-h-svh w-full items-center overflow-hidden text-white"
      :class="{ 'cs-brand-deep cs-brand-deep--hero': !hero }"
    >
      <img
        v-if="hero"
        :src="hero.url"
        alt=""
        class="absolute inset-0 -z-20 size-full object-cover"
        :style="{ objectPosition: heroObjectPosition }"
        fetchpriority="high"
      >
      <!-- Scrim over the photo: brand-tinted ink, not black (`.cs-hero-scrim`). -->
      <div v-if="hero" class="cs-hero-scrim absolute inset-0 -z-10" />

      <!-- As wide as the widest title the builder allows; the title sets its own
           measure (heroTitleStyle) and the lines under it stay narrow. -->
      <div class="relative mx-auto w-full max-w-7xl px-6 pb-28 pt-32 text-center md:pb-36 md:pt-40">
        <p v-if="eyebrow" class="text-2xs font-semibold uppercase tracking-[0.24em] text-white/75">
          {{ eyebrow }}
        </p>
        <!-- Size is the theme's hero scale times a fixed rem, not `1em`: an em
             here would resolve against the section's font size and collapse
             the headline to body text. -->
        <h1
          class="mx-auto mt-5 text-balance text-[calc(var(--cs-hero-scale)*2.5rem)] leading-[1.05] drop-shadow-sm md:text-[calc(var(--cs-hero-scale)*4rem)]"
          :style="[heroTitleStyle, { fontFamily: 'var(--cs-font-heading)', fontWeight: 'var(--cs-heading-weight)', letterSpacing: 'var(--cs-heading-tracking)' }]"
        >
          {{ job.title }}
        </h1>
        <p v-if="subline" class="mx-auto mt-5 max-w-2xl text-lg text-white/85 md:text-xl">
          {{ subline }}
        </p>
        <p v-if="keyDates" class="mx-auto mt-2 max-w-2xl text-sm text-white/70">
          {{ keyDates }}
        </p>
        <div class="mt-10 flex flex-col items-center gap-3">
          <a
            ref="heroCtaEl"
            href="#apply"
            class="inline-flex items-center gap-2 rounded-full bg-white px-7 py-3.5 text-sm font-semibold text-neutral-900 no-underline shadow-xl transition hover:-translate-y-0.5 hover:shadow-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:ring-offset-2 focus-visible:ring-offset-black/40"
            @click.prevent="scrollToApply"
          >
            {{ applyLabel }}
            <ArrowDown class="size-4" />
          </a>
        </div>
      </div>

      <button
        type="button"
        class="absolute bottom-6 left-1/2 inline-flex size-10 -translate-x-1/2 items-center justify-center rounded-full border border-white/40 bg-white/10 text-white backdrop-blur transition hover:bg-white/20 motion-safe:animate-bounce"
        :aria-label="t('jobs.premium.scrollToContent')"
        @click="scrollTo(contentEl)"
      >
        <ChevronDown class="size-5" />
      </button>
    </section>

    <!-- ── Page content ──────────────────────────────────── -->
    <!-- An ordered section list (shared/job-page-content.ts): the description
         and the form are its anchors, and the company story, media or text
         blocks sit between them. `@container` is on the list rather than the
         page root — the career-site blocks size themselves with container
         queries, and a containment context on the root would re-anchor the
         fixed sticky bar to it instead of the viewport. -->
    <div ref="contentEl" class="@container scroll-mt-4">
      <section
        v-for="(section, index) in visibleSections"
        :id="section.type === 'form' ? 'apply' : `cs-${section.id}`"
        :key="section.id"
        :ref="section.type === 'form' ? setApplyEl : undefined"
        :tabindex="section.type === 'form' ? -1 : undefined"
        class="relative"
        :class="[
          sectionBg(index),
          section.type === 'form' && 'cs-apply scroll-mt-0 border-t border-[var(--cs-border)] focus:outline-none',
          section.type !== 'description' && section.type !== 'form' && 'py-16 @md:py-24',
          preview && 'cursor-pointer transition-shadow',
          preview && selectedId === section.id && 'z-10 ring-2 ring-inset ring-brand-500',
          preview && !section.visible && 'opacity-40',
        ]"
        :data-section-id="section.id"
        @click="onSelect(section)"
      >
        <span
          v-if="preview && selectedId === section.id"
          class="absolute left-3 top-3 z-10 rounded-md bg-brand-600 px-2 py-0.5 text-3xs font-semibold uppercase tracking-wide text-white shadow"
        >
          {{ section.type }}
        </span>

        <!-- Description — the role's own text, written in the job editor. -->
        <div v-if="section.type === 'description'" class="mx-auto max-w-3xl px-6 py-16 @md:py-24">
          <h2
            v-if="section.data.title.trim()"
            class="mb-6 text-3xl leading-tight text-[var(--cs-text)] @md:text-4xl"
            :style="{ fontFamily: 'var(--cs-font-heading)', fontWeight: 'var(--cs-heading-weight)', letterSpacing: 'var(--cs-heading-tracking)' }"
          >
            {{ section.data.title }}
          </h2>
          <div v-if="job.description" class="cs-prose">
            <MarkdownDescription :value="job.description" />
          </div>
          <p v-else-if="preview" class="text-sm text-[var(--cs-muted)]">
            {{ tw('jobs.premium.emptyDescription') }}
          </p>

          <NuxtLink
            v-if="careerPath"
            :to="{ ...careerPath, hash: '#jobs' }"
            class="group mt-8 inline-flex items-center gap-2 text-sm font-medium text-[var(--cs-accent)] no-underline hover:underline"
            @click="preview && $event.preventDefault()"
          >
            {{ tw('jobs.premium.backToCareers', { name: orgName }) }}
            <ArrowRight class="size-4 transition-transform group-hover:translate-x-0.5" />
          </NuxtLink>
        </div>

        <!-- Company story — pulled live from the career page's "about" section. -->
        <template v-else-if="section.type === 'company'">
          <div
            v-if="site?.about"
            class="mx-auto grid max-w-6xl items-center gap-12 px-6 @md:px-10"
            :class="site.about.image ? '@lg:grid-cols-2' : 'max-w-3xl'"
          >
            <div>
              <h2
                class="text-3xl leading-tight text-[var(--cs-text)] @md:text-4xl"
                :style="{ fontFamily: 'var(--cs-font-heading)', fontWeight: 'var(--cs-heading-weight)', letterSpacing: 'var(--cs-heading-tracking)' }"
              >
                {{ section.data.title.trim() || site.about.title.trim() || t('jobs.premium.aboutFallbackTitle', { name: orgName }) }}
              </h2>
              <div class="cs-prose mt-6">
                <MarkdownDescription :value="site.about.body" />
              </div>
            </div>
            <div v-if="site.about.image" class="overflow-hidden rounded-[calc(var(--cs-radius)*1.5)] border border-[var(--cs-border)] shadow-2xl">
              <img :src="site.about.image.url" :alt="site.about.image.alt" class="aspect-[4/3] size-full object-cover" loading="lazy">
            </div>
          </div>
          <p v-else-if="preview" class="mx-auto max-w-3xl px-6 text-sm text-[var(--cs-muted)]">
            {{ t('jobs.premium.emptyCompany') }}
          </p>
        </template>

        <!-- Application form. One quiet column on the site's surface: heading,
             the form, and a short privacy line. The brand colour appears only
             where it earns its place — focus rings and the submit pill. -->
        <div v-else-if="section.type === 'form'" class="mx-auto max-w-2xl px-5 py-12 sm:px-6 @md:py-24">
          <p class="text-2xs font-semibold uppercase tracking-[0.24em] text-[var(--cs-accent)]">
            {{ section.data.eyebrow.trim() || tw('jobs.premium.applyEyebrow') }}
          </p>
          <h2
            class="mt-3 text-2xl leading-tight text-[var(--cs-text)] @md:mt-4 @md:text-4xl"
            :style="{ fontFamily: 'var(--cs-font-heading)', fontWeight: 'var(--cs-heading-weight)', letterSpacing: 'var(--cs-heading-tracking)' }"
          >
            {{ section.data.title.trim() || job.title }}
          </h2>
          <p v-if="section.data.intro.trim()" class="mt-3 text-[var(--cs-muted)]">{{ section.data.intro }}</p>
          <template v-else>
            <p v-if="sublineWithPlace" class="mt-3 text-[var(--cs-muted)]">{{ sublineWithPlace }}</p>
            <p v-if="keyDates" class="mt-1 text-sm text-[var(--cs-muted)]">{{ keyDates }}</p>
          </template>

          <!-- In the builder the form is scenery: it must look exactly right,
               but a click on it selects the section rather than starting a
               real application. -->
          <div class="cs-form mt-10 @md:mt-12" :class="preview && 'pointer-events-none select-none'">
            <ApplicationFormBody
              v-model:form="form"
              v-model:responses="responses"
              v-model:resume="resumeFile"
              v-model:cover-letter="coverLetterText"
              v-model:privacy-accepted="privacyAccepted"
              v-model:talent-bank-opt-in="talentBankOptIn"
              :job="job"
              :privacy-href="privacyHref"
              :errors="errors"
              :submit-error="submitError"
              :is-submitting="isSubmitting"
              :draft="preview ? null : draftState"
              :upload-progress="uploadProgress"
              @save-draft="saveDraft"
              @file-selected="handleFileSelected"
              @clear-error="clearError"
              @submit="handleSubmit"
            />
          </div>

          <!-- Art. 13 notice, in summary. The full text lives on /jobs/:slug/privacy. -->
          <p class="mt-10 text-xs leading-relaxed text-[var(--cs-muted)]">
            {{ t(job.selfHosted ? 'jobs.privacy.summarySelfHosted' : 'jobs.privacy.summary', { organization: organizationLabel }) }}
            <template v-if="job.aiScreeningEnabled"> {{ t('jobs.privacy.summaryAi') }}</template>
            <template v-if="job.automatedRejectionEnabled"> {{ t('jobs.privacy.summaryAutomatedRejection') }}</template>
            {{ ' ' }}
            <NuxtLink
              :to="privacyHref"
              target="_blank"
              rel="noopener noreferrer"
              class="font-medium text-[var(--cs-text)] underline underline-offset-2 hover:text-[var(--cs-accent)]"
            >{{ t('jobs.form.privacyConsentLink') }}</NuxtLink>
          </p>
        </div>

        <!-- Content blocks — the same components the career site renders. -->
        <CareerSiteAbout v-else-if="section.type === 'about'" :data="section.data" :assets="assetMap" />
        <CareerSiteIconGrid
          v-else-if="section.type === 'values'"
          :title="section.data.title"
          :intro="section.data.intro"
          :items="section.data.items"
          variant="plain"
        />
        <CareerSiteStats v-else-if="section.type === 'stats'" :data="section.data" />
        <CareerSiteIconGrid
          v-else-if="section.type === 'perks'"
          :title="section.data.title"
          :intro="section.data.intro"
          :items="section.data.items"
          variant="cards"
        />
        <CareerSiteGallery v-else-if="section.type === 'gallery'" :data="section.data" :assets="assetMap" :preview="preview" />
        <CareerSiteVideo v-else-if="section.type === 'video'" :data="section.data" :preview="preview" />
        <CareerSiteTestimonials v-else-if="section.type === 'testimonials'" :data="section.data" :assets="assetMap" />
        <CareerSiteCta v-else-if="section.type === 'cta'" :data="section.data" :preview="preview" :jobs-href="careerJobsHref" />
      </section>
    </div>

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

    <!-- ── Sticky apply bar ──────────────────────────────── -->
    <Transition name="premium-bar">
      <div
        v-if="showStickyBar"
        class="fixed inset-x-0 bottom-0 z-30 border-t border-[var(--cs-border)] bg-[var(--cs-bg)]/90 backdrop-blur"
        :style="consentInset ? { bottom: `${consentInset}px` } : undefined"
      >
        <div class="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-3 md:px-10">
          <div class="min-w-0">
            <p class="truncate text-sm font-semibold text-[var(--cs-text)]">{{ job.title }}</p>
            <p v-if="sublineWithPlace" class="truncate text-xs text-[var(--cs-muted)]">{{ sublineWithPlace }}</p>
          </div>
          <button
            type="button"
            class="inline-flex shrink-0 items-center gap-2 rounded-[var(--cs-radius)] bg-[var(--cs-accent)] px-5 py-2.5 text-sm font-semibold text-[var(--cs-accent-fg)] shadow-md transition hover:-translate-y-0.5 hover:shadow-lg"
            @click="scrollToApply"
          >
            <span class="sm:hidden">{{ stickyApplyLabel }}</span>
            <span class="hidden sm:inline">{{ applyLabel }}</span>
            <ArrowDown class="size-4" />
          </button>
        </div>
      </div>
    </Transition>
  </div>
</template>

<style scoped>
/* The nav's scrim is sized for photos; on the brand gradient it only needs a hint. */
.premium-job--brand-hero :deep(.cs-nav-scrim) {
  opacity: 0.45;
}
.premium-bar-enter-active,
.premium-bar-leave-active {
  transition: transform 0.25s ease, opacity 0.25s ease;
}
.premium-bar-enter-from,
.premium-bar-leave-to {
  transform: translateY(100%);
  opacity: 0;
}
</style>

<style>
/*
  Photo scrim. The hero photo needs darkening for the white title to read,
  but a plain black fade flattens every brand to the same grey. Three layers:

    1. a faint pool of the accent top-left, so the tint isn't uniform;
    2. a light brand tint — the accent's hue taken far down in lightness and
       desaturated, at low alpha, so the photo leans toward the brand as it
       darkens without looking colour-cast;
    3. a neutral fade that does the actual contrast work, light at the top
       (the photo stays the hero) and heavy at the bottom under the title.
*/
.cs-hero-scrim {
  --_l: var(--cs-accent-ok-l);
  --_c: var(--cs-accent-ok-c);
  --_h: var(--cs-accent-ok-h);
  --_ink: oklch(clamp(0.12, calc(var(--_l) - 0.3), 0.22) calc(var(--_c) * 0.6) var(--_h));
  --_glow: oklch(calc(var(--_l) + 0.12) calc(var(--_c) * 1.1 + 0.02) calc(var(--_h) + 14));
  background-image:
    radial-gradient(70rem 44rem at 20% 10%, oklch(from var(--_glow) l c h / 0.14) 0%, oklch(from var(--_glow) l c h / 0) 100%),
    linear-gradient(in oklch 180deg, oklch(from var(--_ink) l c h / 0.14) 0%, oklch(from var(--_ink) l c h / 0.3) 100%),
    linear-gradient(180deg, rgb(0 0 0 / 0.26) 0%, rgb(0 0 0 / 0.44) 55%, rgb(0 0 0 / 0.74) 100%);
}

/*
  Brand gradient surface (the image-less hero).

  The accent's OKLCH hue, with lightness pinned to a dark band and chroma
  capped (`--cs-accent-ok-*`, see careerThemeStyle), so white text sits on it
  whatever the brand colour. Over that base, in paint order from the top:

    1. a vignette that keeps the edges quiet and gives the title its contrast;
    2. three soft pools of light in analogous hues — the brand a step lighter
       (key, upper left), a warmer neighbour (small and faint, upper right)
       and a cooler one (lower right) — which is what gives a single brand
       colour depth without any second colour being chosen;
    3. a base ramp that runs a touch deeper towards the bottom;
    4. a monochrome grain (::before) so the soft ramps don't band.

  Every colour is derived in OKLCH: mixing in sRGB or HSL passes through grey
  and is what makes brand gradients look muddy. The pools have fixed rem
  sizes rather than percentages so a taller section doesn't stretch them into
  smears; the vignette is percentage-based on purpose so it hugs the edges.
*/
.cs-brand-deep {
  --_l: var(--cs-accent-ok-l);
  --_c: var(--cs-accent-ok-c);
  --_h: var(--cs-accent-ok-h);
  --_base: oklch(var(--_l) var(--_c) var(--_h));
  /* The pools get a small chroma floor so a near-grey brand (navy, charcoal)
     still picks up a hint of colour instead of reading as a slate wash. */
  --_key: oklch(calc(var(--_l) + 0.15) calc(var(--_c) * 1.15 + 0.02) calc(var(--_h) + 16));
  --_warm: oklch(calc(var(--_l) + 0.1) calc(var(--_c) * 1.2 + 0.015) calc(var(--_h) + 42));
  --_cool: oklch(calc(var(--_l) + 0.08) calc(var(--_c) * 1.05 + 0.02) calc(var(--_h) - 34));
  --_shade: oklch(calc(var(--_l) - 0.13) calc(var(--_c) * 0.7) calc(var(--_h) - 8));
  background-color: var(--_base);
  background-image:
    radial-gradient(110% 90% at 50% 45%, oklch(from var(--_shade) l c h / 0) 45%, oklch(from var(--_shade) l c h / 0.5) 100%),
    radial-gradient(64rem 44rem at 24% 22%, oklch(from var(--_key) l c h / 0.9) 0%, oklch(from var(--_key) l c h / 0) 100%),
    radial-gradient(40rem 28rem at 78% 8%, oklch(from var(--_warm) l c h / 0.45) 0%, oklch(from var(--_warm) l c h / 0) 100%),
    radial-gradient(70rem 46rem at 84% 86%, oklch(from var(--_cool) l c h / 0.7) 0%, oklch(from var(--_cool) l c h / 0) 100%),
    linear-gradient(in oklch 180deg, oklch(calc(var(--_l) + 0.02) var(--_c) var(--_h)) 0%, oklch(calc(var(--_l) - 0.07) calc(var(--_c) * 0.9) calc(var(--_h) - 4)) 100%);
}
.cs-brand-deep--hero {
  --_l: calc(var(--cs-accent-ok-l) + 0.03);
}
.cs-brand-deep::before {
  content: '';
  position: absolute;
  inset: 0;
  z-index: -1;
  pointer-events: none;
  opacity: 0.12;
  mix-blend-mode: soft-light;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='180' height='180'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix type='saturate' values='0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E");
  background-size: 180px 180px;
}

/*
  Premium form skin. `ApplicationFormBody` is the one application form
  candidates ever see, and it is styled as a white card for the app's neutral
  surface ramp. Rather than fork it, the premium page re-skins it in place:
  the card dissolves into the section, and the fields become tall hairline
  boxes on the theme's surface — the same quiet, bordered look the rest of
  the career site uses — with the accent reserved for focus and the submit
  pill that echoes the hero button.

  These rules are deliberately unlayered (Tailwind utilities live in
  `@layer utilities`), so they win regardless of utility ordering — and they
  are scoped under `.cs-apply .cs-form`, so nothing else on the site is
  touched.
*/
.cs-apply .cs-form {
  --_field-radius: max(var(--cs-radius), 0.5rem);
  /* Theme hairlines are tuned for section dividers; fields need a touch more
     edge so they read as boxes on the alt surface. */
  --_field-border: color-mix(in srgb, var(--cs-border), var(--cs-text) 18%);
  /* One red for every error affordance, readable on a light or dark theme. */
  --_danger: #ef4444;
}

/* Card → bare column: no surface, border, shadow or inner gutters. */
.cs-apply .cs-form > div {
  background: transparent;
  border: 0;
  border-radius: 0;
  box-shadow: none;
  color: var(--cs-text);
  overflow: visible;
}
.cs-apply .cs-form > div > div {
  padding-left: 0;
  padding-right: 0;
}
/* The rail already carries the title; only the required-fields hint stays. */
.cs-apply .cs-form > div > div:first-child {
  padding-top: 0;
  padding-bottom: 1.25rem;
}
.cs-apply .cs-form > div > div:first-child h2 {
  display: none;
}
.cs-apply .cs-form > div > div:first-child p {
  margin-top: 0;
  font-size: 0.875rem;
}
.cs-apply .cs-form > div > div:last-child {
  padding-top: 1.75rem;
  padding-bottom: 0;
}
.cs-apply .cs-form form {
  display: flex;
  flex-direction: column;
  gap: 1.75rem;
}
.cs-apply .cs-form form > * {
  margin-top: 0 !important;
}

/* Type. */
.cs-apply .cs-form :is(.text-surface-900, .text-surface-800, .text-surface-700) {
  color: var(--cs-text);
}
.cs-apply .cs-form :is(.text-surface-500, .text-surface-400) {
  color: var(--cs-muted);
}
.cs-apply .cs-form label.block {
  font-size: 0.9375rem;
  font-weight: 600;
  margin-bottom: 0.5rem;
}
.cs-apply .cs-form form > div.border-t > p:first-child {
  font-size: 0.6875rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.24em;
  color: var(--cs-accent);
  margin-bottom: 1.25rem;
}
.cs-apply .cs-form p.text-xs {
  font-size: 0.8125rem;
  line-height: 1.5;
}
.cs-apply .cs-form :is(.border-surface-100, .border-surface-200, .border-surface-300),
.cs-apply .cs-form :is(.divide-surface-100 > :not(:last-child)) {
  border-color: var(--cs-border);
}
.cs-apply .cs-form .border-t {
  padding-top: 1.75rem;
}
.cs-apply .cs-form :is(.text-brand-600, .text-brand-700, .text-brand-400) {
  color: var(--cs-accent);
}

/* Fields: tall hairline boxes on the theme surface. */
.cs-apply .cs-form :is(input:not([type='checkbox']):not([type='radio']):not([type='file']), textarea, select) {
  background: var(--cs-surface);
  color: var(--cs-text);
  border: 1px solid var(--_field-border);
  border-radius: var(--_field-radius);
  font-size: 1rem;
  line-height: 1.5;
  padding: 0.875rem 1.125rem;
  min-height: 3.25rem;
  box-shadow: 0 1px 2px rgba(16, 19, 15, 0.04);
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}
.cs-apply .cs-form textarea {
  min-height: 9rem;
}
.cs-apply .cs-form :is(input, textarea, select)::placeholder {
  color: var(--cs-muted);
  opacity: 0.7;
}
.cs-apply .cs-form :is(input:not([type='checkbox']):not([type='radio']), textarea, select):hover {
  border-color: color-mix(in srgb, var(--cs-border), var(--cs-text) 40%);
}
.cs-apply .cs-form :is(input:not([type='checkbox']):not([type='radio']), textarea, select):focus {
  outline: none;
  border-color: var(--cs-accent);
  box-shadow: 0 0 0 4px var(--cs-accent-ring);
}
.cs-apply .cs-form :is(input, textarea, select):is(.border-danger-300, .border-danger-700) {
  border-color: var(--_danger);
}
.cs-apply .cs-form :is(input, textarea, select):is(.border-danger-300, .border-danger-700):focus {
  box-shadow: 0 0 0 4px color-mix(in srgb, transparent, var(--_danger) 25%);
}
.cs-apply .cs-form :is(input[type='checkbox'], input[type='radio']) {
  accent-color: var(--cs-accent);
  width: 1.125rem;
  height: 1.125rem;
}

/* Upload well: a dashed hairline on the alt surface that warms to the accent. */
.cs-apply .cs-form .border-dashed {
  background: var(--cs-surface);
  border: 1.5px dashed color-mix(in srgb, var(--cs-border), var(--cs-text) 30%);
  border-radius: var(--_field-radius);
  min-height: 3.25rem;
  padding: 0.75rem 0.75rem 0.75rem 1.125rem;
  transition: border-color 0.15s ease, background-color 0.15s ease;
}
.cs-apply .cs-form .border-dashed:hover {
  border-color: var(--cs-accent);
  background: var(--cs-accent-soft);
}
.cs-apply .cs-form .border-dashed svg {
  color: var(--cs-accent);
}
.cs-apply .cs-form .border-dashed label[for] {
  background: var(--cs-surface);
  color: var(--cs-text);
  border: 1px solid color-mix(in srgb, var(--cs-border), var(--cs-text) 25%);
  border-radius: 9999px;
  padding: 0.5rem 0.875rem;
  font-size: 0.8125rem;
}
.cs-apply .cs-form .border-dashed label[for]:hover {
  border-color: var(--cs-accent);
  color: var(--cs-accent);
  background: var(--cs-surface);
}
.cs-apply .cs-form :is(.bg-surface-50, .bg-surface-100) {
  background: var(--cs-surface);
}

/*
  Error banner. The card's own fill is a fixed light rose with a `dark:`
  variant — but `dark:` tracks the app's colour mode, not the site's
  appearance, so on a dark theme the banner lands as a glaring pink slab.
  Mix the danger hue into the theme's own surface and text instead: the same
  warning, in the site's light or dark register.
*/
.cs-apply .cs-form .bg-danger-50 {
  border-radius: var(--_field-radius);
  background: color-mix(in srgb, var(--cs-surface) 88%, var(--_danger));
  border-color: color-mix(in srgb, var(--cs-border), var(--_danger) 45%);
  color: color-mix(in srgb, var(--cs-text) 62%, var(--_danger));
}
.cs-apply .cs-form .bg-danger-50 svg {
  color: var(--_danger);
}

/* Submit: the hero's pill, in the accent. */
.cs-apply .cs-form button[type='submit'] {
  background: var(--cs-accent);
  color: var(--cs-accent-fg);
  border-radius: 9999px;
  font-size: 1rem;
  padding: 1rem 2.25rem;
  min-height: 3.5rem;
  box-shadow: 0 1px 2px rgba(16, 19, 15, 0.08), 0 16px 32px -20px rgba(var(--cs-accent-rgb), 0.7);
  transition: transform 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease;
}
.cs-apply .cs-form button[type='submit']:not(:disabled):hover {
  transform: translateY(-1px);
  box-shadow: 0 1px 2px rgba(16, 19, 15, 0.08), 0 20px 36px -18px rgba(var(--cs-accent-rgb), 0.8);
  filter: none;
}
.cs-apply .cs-form button[type='submit']:focus-visible {
  outline: none;
  box-shadow: 0 0 0 4px var(--cs-accent-ring);
}
/*
  Phones. Most candidates apply from one, so the small screen is the primary
  layout, not a fallback: the upload well stacks with a full-width button, tick
  boxes grow to a comfortable tap size, and the submit pill spans the column
  with its footnote centred beneath it.
*/
@media (max-width: 639px) {
  .cs-apply .cs-form form {
    gap: 1.5rem;
  }
  .cs-apply .cs-form .border-dashed {
    flex-wrap: wrap;
    padding: 1rem;
    row-gap: 0.875rem;
  }
  .cs-apply .cs-form .border-dashed > .flex-1 {
    flex-basis: calc(100% - 2rem);
  }
  .cs-apply .cs-form .border-dashed label[for] {
    flex-basis: 100%;
    text-align: center;
    padding: 0.75rem 1rem;
    font-size: 0.9375rem;
  }
  .cs-apply .cs-form :is(input[type='checkbox'], input[type='radio']) {
    width: 1.25rem;
    height: 1.25rem;
  }
  .cs-apply .cs-form button[type='submit'] {
    width: 100%;
  }
  .cs-apply .cs-form button[type='submit'] + p {
    text-align: center;
  }
}
</style>
