<script setup lang="ts">
import { Building2 } from 'lucide-vue-next'
import type { CareerSection, CareerTheme, CareerLogoStyle, CareerLogoBackdropStyle } from '~~/shared/career-site'
import type { CareerSiteJob } from '~/components/CareerSiteJobs.vue'
import type { PublicTeamMember } from '~~/shared/member-profile'
import { careerThemeStyle } from '~/utils/careerTheme'

/**
 * CareerSiteRenderer — the single source of truth for how a career site
 * renders. The public page (app/pages/career/[slug]/index.vue) and the
 * builder's live preview both mount this component, so the editor is truly
 * WYSIWYG. Layout is container-query driven (`@md:` etc.) so the builder can
 * show tablet and phone widths without an iframe.
 */

export interface CareerSiteAsset {
  url: string
  alt: string
  width: number | null
  height: number | null
}

const props = withDefaults(defineProps<{
  name?: string | null
  logo?: string | null
  /** How the logo is shown next to the name — see CAREER_LOGO_STYLES. */
  logoStyle?: CareerLogoStyle | null
  /** Logo size as a percent of each slot's default (50-200). */
  logoScale?: number | null
  /** Draw the light plate behind the logo. */
  logoBackdrop?: boolean | null
  logoBackdropStyle?: CareerLogoBackdropStyle | null
  banner?: string | null
  bannerPosition?: number | null
  theme?: Partial<CareerTheme> | null
  sections?: CareerSection[] | null
  assets?: Record<string, CareerSiteAsset> | null
  jobs?: CareerSiteJob[] | null
  state?: 'loading' | 'empty' | 'ready' | 'offline' | 'notfound'
  /** Editor mode: disables navigation, shows sample data, enables section selection. */
  preview?: boolean
  /** Builder: the currently selected section id (outlined in the preview). */
  selectedId?: string | null
  /**
   * Apply URL of the org's open application, when it has one. The
   * `open_application` section renders nothing without it, so a page carrying
   * the block before the org has set one up simply shows no dead button.
   */
  openApplicationHref?: string | null
  /**
   * Colleagues with a visible profile, for the `team` section. Like the
   * open-application block, the section renders nothing without them.
   */
  team?: PublicTeamMember[] | null
  /** `/career/:slug/team` — where a team card's profile link goes. */
  teamBasePath?: string | null
  /** Forwarded onto job links on the public page. */
  sourceQuery?: Record<string, string>
  poweredByUrl?: string | null
  /**
   * Whether the footer carries the "Powered by Reqcore" badge — a plan
   * entitlement (`whiteLabel`, Team and up) resolved server-side. Defaults to
   * showing it: a caller that forgets must not white-label a page for free.
   */
  showPoweredBy?: boolean
}>(), {
  name: '',
  logo: null,
  logoStyle: null,
  logoScale: null,
  logoBackdrop: null,
  logoBackdropStyle: null,
  banner: null,
  bannerPosition: 50,
  theme: null,
  sections: null,
  assets: null,
  jobs: null,
  openApplicationHref: null,
  team: null,
  teamBasePath: null,
  state: 'ready',
  preview: false,
  selectedId: null,
  sourceQuery: () => ({}),
  poweredByUrl: null,
  showPoweredBy: true,
})

/** `brand` fires in preview mode when the top-bar logo is clicked, so the builder can open the logo controls. */
const emit = defineEmits<{ select: [id: string]; brand: [] }>()

const style = computed(() => careerThemeStyle(props.theme))
const resolvedName = computed(() => props.name?.trim() || 'Your company')
/**
 * What to render. Off the builder, a hidden section is gone — and so is a
 * block with nothing to show: the open-application block without a form to
 * point at, the team block while nobody has a visible profile, the departments
 * block while no open role names a department. Dropping them
 * here rather than inside the block keeps their section padding and the
 * alternating backgrounds from leaving a blank band on the page.
 */
const visibleSections = computed(() => (props.sections ?? []).filter((s) => {
  if (props.preview) return true
  if (!s.visible) return false
  if (s.type === 'open_application') return !!props.openApplicationHref
  if (s.type === 'team') return !!props.team?.length
  if (s.type === 'departments') return hiringDepartments.value
  return true
}))

/**
 * The top bar floats over the first section only when that section is a cover
 * hero — the one layout that fills the width with a photo or the deepened
 * accent, so white controls on a scrim read. The split and centered heroes sit
 * on the site's light surface, where the bar keeps the theme's own colours and
 * its place in the flow.
 */
const navOverImage = computed(() => {
  const first = visibleSections.value[0]
  return first?.type === 'hero' && first.data.layout === 'cover'
})
const assetMap = computed(() => props.assets ?? {})
const jobList = computed(() => props.jobs ?? [])
const jobsState = computed<'loading' | 'empty' | 'ready'>(() =>
  props.state === 'loading' ? 'loading' : jobList.value.length ? 'ready' : 'empty')

/** Whether any open role names a department — what the departments block needs. */
const hiringDepartments = computed(() =>
  jobList.value.some((j) => (j.departmentId?.trim() || j.department?.trim())))

/**
 * Whether the roles list is grouped by department, so the departments block
 * knows whether its cards have a group of their own to land on. Read off the
 * roles section rather than passed in: both blocks are on the same page and
 * the recruiter sets it in one place.
 */
const rolesGroupedByDepartment = computed(() =>
  (props.sections ?? []).some((s) => s.type === 'jobs' && s.visible && s.data.groupBy === 'department'))

/** Alternate section backgrounds so consecutive blocks read as distinct. */
function sectionBg(index: number, section: CareerSection) {
  if (section.type === 'hero') return ''
  const alt = index % 2 === 0
  return alt ? 'bg-[var(--cs-bg-alt)]' : 'bg-[var(--cs-bg)]'
}

function onSelect(section: CareerSection) {
  if (props.preview) emit('select', section.id)
}

const year = new Date().getFullYear()
</script>

<template>
  <div
    class="cs @container relative min-h-full bg-[var(--cs-bg)] text-[var(--cs-text)] antialiased"
    :style="[style, { fontFamily: 'var(--cs-font-body)' }]"
  >
    <!-- ── Not found ─────────────────────────────────────── -->
    <div v-if="state === 'notfound'" class="mx-auto max-w-xl px-6 py-32 text-center">
      <Building2 class="mx-auto mb-4 size-10 text-[var(--cs-muted)]" />
      <h1 class="mb-1 text-lg font-semibold">{{ $t('career.notFoundTitle') }}</h1>
      <p class="text-sm text-[var(--cs-muted)]">{{ $t('career.notFoundBody') }}</p>
    </div>

    <!-- ── Offline / disabled ─────────────────────────────── -->
    <div v-else-if="state === 'offline'" class="mx-auto max-w-xl px-6 py-32 text-center">
      <Building2 class="mx-auto mb-4 size-10 text-[var(--cs-muted)]" />
      <h1 class="mb-1 text-lg font-semibold">{{ $t('career.offlineTitle', { name: resolvedName }) }}</h1>
      <p class="text-sm text-[var(--cs-muted)]">{{ $t('career.offlineBody') }}</p>
    </div>

    <template v-else>
      <!-- ── Top bar ───────────────────────────────────────── -->
      <CareerSiteNav
        :over-image="navOverImage"
        :cta-label="$t('career.openRoles')"
        cta-to="#jobs"
        :cta-inert="preview"
      >
        <template #brand>
          <a
            href="#"
            class="flex min-w-0 items-center no-underline"
            :class="preview && 'rounded-[var(--cs-radius)] outline-offset-4 hover:outline hover:outline-2 hover:outline-brand-500/70'"
            :title="preview ? 'Change the logo' : undefined"
            @click.prevent="preview && emit('brand')"
          >
            <CareerSiteBrand
              :name="resolvedName"
              :logo="logo"
              :logo-style="logoStyle"
              :logo-scale="logoScale"
              :logo-backdrop="logoBackdrop"
              :logo-backdrop-style="logoBackdropStyle"
              size="sm"
              :surface="navOverImage ? 'image' : 'nav'"
            />
          </a>
        </template>
        <template #end>
          <slot name="nav-end" />
        </template>
      </CareerSiteNav>

      <!-- ── Sections ──────────────────────────────────────── -->
      <section
        v-for="(section, index) in visibleSections"
        :id="section.type === 'jobs' ? 'jobs' : `cs-${section.id}`"
        :key="section.id"
        class="relative"
        :class="[
          sectionBg(index, section),
          section.type !== 'hero' && 'py-16 @md:py-24',
          preview && 'cursor-pointer transition-shadow',
          preview && selectedId === section.id && 'ring-2 ring-inset ring-brand-500 z-10',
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

        <CareerSiteHero
          v-if="section.type === 'hero'"
          :data="section.data"
          :name="resolvedName"
          :logo="logo"
          :logo-style="logoStyle"
          :logo-scale="logoScale"
          :logo-backdrop="logoBackdrop"
          :logo-backdrop-style="logoBackdropStyle"
          :banner="banner"
          :banner-position="bannerPosition ?? 50"
          :job-count="jobList.length"
          :preview="preview"
        />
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
        <CareerSiteJobs
          v-else-if="section.type === 'jobs'"
          :data="section.data"
          :jobs="jobList"
          :state="jobsState"
          :preview="preview"
          :source-query="sourceQuery"
        />
        <CareerSiteDepartments
          v-else-if="section.type === 'departments'"
          :data="section.data"
          :jobs="jobList"
          :grouped="rolesGroupedByDepartment"
          :preview="preview"
        />
        <CareerSiteOpenApplication
          v-else-if="section.type === 'open_application'"
          :data="section.data"
          :apply-href="openApplicationHref"
          :preview="preview"
        />
        <CareerSiteTeam
          v-else-if="section.type === 'team'"
          :data="section.data"
          :members="team"
          :base-path="teamBasePath"
          :preview="preview"
        />
        <CareerSiteCta v-else-if="section.type === 'cta'" :data="section.data" :preview="preview" />
      </section>

      <!-- ── Footer ────────────────────────────────────────── -->
      <footer class="border-t border-[var(--cs-border)] bg-[var(--cs-bg)]">
        <div class="mx-auto flex max-w-6xl flex-col gap-3 px-6 py-8 text-xs text-[var(--cs-muted)] @md:flex-row @md:items-center @md:justify-between @md:px-10">
          <p>© {{ year }} {{ resolvedName }}</p>
          <p class="flex flex-wrap items-center gap-x-2">
            <span v-if="showPoweredBy">
              {{ $t('career.poweredBy') }}
              <a
                :href="poweredByUrl ?? 'https://reqcore.com'"
                class="font-medium underline underline-offset-2 hover:text-[var(--cs-text)]"
                @click="preview && $event.preventDefault()"
              >Reqcore</a>
            </span>
            <slot name="footer-end" />
          </p>
        </div>
      </footer>
    </template>
  </div>
</template>
