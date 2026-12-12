<script setup lang="ts">
import { ArrowLeft, ArrowRight, Briefcase, Building2 } from 'lucide-vue-next'
import type { CareerTheme, CareerLogoStyle, CareerLogoBackdropStyle } from '~~/shared/career-site'
import { memberInitials, type PublicTeamMember, type PublicTeamProfile } from '~~/shared/member-profile'
import { careerThemeStyle } from '~/utils/careerTheme'

/**
 * CareerSiteProfile — a colleague's page under the org's career site.
 *
 * Drawn from the same theme variables as CareerSiteRenderer so the top bar,
 * type and colours match the page the visitor came from, and stacked as full
 * width bands like that page: a centred hero, the person's own story, the rest
 * of the team, and the roles. A profile carries as little as a name and a
 * portrait, so nothing is laid out beside anything else — a sparse profile
 * reads as a short page rather than a lopsided one.
 */
const props = withDefaults(defineProps<{
  name?: string | null
  logo?: string | null
  logoStyle?: CareerLogoStyle | null
  logoScale?: number | null
  logoBackdrop?: boolean | null
  logoBackdropStyle?: CareerLogoBackdropStyle | null
  theme?: Partial<CareerTheme> | null
  profile?: PublicTeamProfile | null
  colleagues?: PublicTeamMember[] | null
  openRoles?: number
  /** `/career/:slug` — where the brand, the back link and the roles button go. */
  careerPath: string
  state?: 'loading' | 'ready' | 'offline' | 'notfound'
  poweredByUrl?: string | null
  /** Same plan entitlement as the career site this page belongs to — see
   *  CareerSiteRenderer. Defaults to showing the badge. */
  showPoweredBy?: boolean
}>(), {
  name: '',
  logo: null,
  logoStyle: null,
  logoScale: null,
  logoBackdrop: null,
  logoBackdropStyle: null,
  theme: null,
  profile: null,
  colleagues: null,
  openRoles: 0,
  state: 'ready',
  poweredByUrl: null,
  showPoweredBy: true,
})

const style = computed(() => careerThemeStyle(props.theme))
const resolvedName = computed(() => props.name?.trim() || 'Your company')
const initials = computed(() => memberInitials(props.profile?.name ?? ''))
const firstName = computed(() => props.profile?.name.trim().split(/\s+/)[0] ?? '')
const teamPath = computed(() => `${props.careerPath}/team`)
/**
 * A one-line bio left-aligned under a centred heading reads as a mistake, so
 * short single-paragraph bios follow the heading and centre; anything long
 * enough to need a measure stays left-aligned where it is readable.
 */
const shortAbout = computed(() => {
  const about = props.profile?.about?.trim() ?? ''
  return !!about && about.length <= 180 && !/\n/.test(about)
})
/** Four fills the widest row exactly; the rest live behind "meet the whole team". */
const others = computed(() => (props.colleagues ?? []).slice(0, 4))
/** Narrow the grid with the count so one or two colleagues stay centred, not stranded. */
const othersGridClass = computed(() => {
  const n = others.value.length
  if (n === 1) return 'mx-auto max-w-sm'
  if (n === 2) return 'mx-auto max-w-2xl @sm:grid-cols-2'
  if (n === 3) return 'mx-auto max-w-4xl @sm:grid-cols-2 @lg:grid-cols-3'
  return '@sm:grid-cols-2 @lg:grid-cols-4'
})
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
      <h1 class="mb-1 text-lg font-semibold">{{ $t('career.team.notFoundTitle') }}</h1>
      <p class="text-sm text-[var(--cs-muted)]">{{ $t('career.team.notFoundBody') }}</p>
      <NuxtLink :to="careerPath" class="mt-6 inline-flex items-center gap-1.5 text-sm font-medium text-[var(--cs-accent)] no-underline hover:underline">
        <ArrowLeft class="size-4" /> {{ $t('career.team.backToCareers', { name: resolvedName }) }}
      </NuxtLink>
    </div>

    <!-- ── Offline / disabled ─────────────────────────────── -->
    <div v-else-if="state === 'offline'" class="mx-auto max-w-xl px-6 py-32 text-center">
      <Building2 class="mx-auto mb-4 size-10 text-[var(--cs-muted)]" />
      <h1 class="mb-1 text-lg font-semibold">{{ $t('career.offlineTitle', { name: resolvedName }) }}</h1>
      <p class="text-sm text-[var(--cs-muted)]">{{ $t('career.offlineBody') }}</p>
    </div>

    <template v-else>
      <CareerSiteNav :cta-label="$t('career.openRoles')" :cta-to="`${careerPath}#jobs`">
        <template #brand>
          <NuxtLink :to="careerPath" class="flex min-w-0 items-center no-underline">
            <CareerSiteBrand
              :name="resolvedName"
              :logo="logo"
              :logo-style="logoStyle"
              :logo-scale="logoScale"
              :logo-backdrop="logoBackdrop"
              :logo-backdrop-style="logoBackdropStyle"
              size="sm"
              surface="nav"
            />
          </NuxtLink>
        </template>
        <template #end>
          <slot name="nav-end" />
        </template>
      </CareerSiteNav>

      <!-- ── Hero ──────────────────────────────────────────── -->
      <section class="relative overflow-hidden">
        <div
          class="pointer-events-none absolute inset-0"
          aria-hidden="true"
          style="background: radial-gradient(85% 75% at 50% 0%, var(--cs-accent-soft) 0%, transparent 65%), linear-gradient(180deg, var(--cs-bg-alt) 0%, var(--cs-bg) 100%)"
        />
        <div class="relative mx-auto max-w-4xl px-6 pb-16 pt-4 @md:px-10 @md:pb-20 @md:pt-8">
          <NuxtLink
            :to="careerPath"
            class="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--cs-muted)] no-underline transition hover:text-[var(--cs-accent)]"
          >
            <ArrowLeft class="size-4" />
            {{ $t('career.team.backToCareers', { name: resolvedName }) }}
          </NuxtLink>

          <div v-if="state === 'loading' || !profile" class="mt-10 flex flex-col items-center gap-8">
            <div class="size-36 animate-pulse rounded-[calc(var(--cs-radius)*1.5)] bg-[var(--cs-bg-alt)] @md:size-44" />
            <div class="flex w-full flex-col items-center gap-4">
              <div class="h-4 w-40 animate-pulse rounded bg-[var(--cs-bg-alt)]" />
              <div class="h-11 w-80 max-w-full animate-pulse rounded bg-[var(--cs-bg-alt)]" />
              <div class="h-5 w-48 animate-pulse rounded bg-[var(--cs-bg-alt)]" />
            </div>
          </div>

          <div v-else class="mt-10 flex flex-col items-center text-center">
            <div class="size-36 shrink-0 overflow-hidden rounded-[calc(var(--cs-radius)*1.5)] shadow-2xl ring-4 ring-[var(--cs-surface)] @md:size-44">
              <img v-if="profile.avatar" :src="profile.avatar" :alt="profile.name" class="size-full object-cover">
              <div
                v-else
                class="flex size-full items-center justify-center text-5xl font-semibold tracking-tight"
                :style="{ background: 'linear-gradient(135deg, var(--cs-accent-soft) 0%, var(--cs-bg-alt) 100%)', color: 'var(--cs-accent)', fontFamily: 'var(--cs-font-heading)' }"
              >
                {{ initials }}
              </div>
            </div>
            <p class="mt-8 text-xs font-semibold uppercase tracking-[0.18em] text-[var(--cs-accent)]">
              {{ $t('career.team.eyebrow', { name: resolvedName }) }}
            </p>
            <h1
              class="mt-3 max-w-3xl text-4xl leading-[1.05] text-[var(--cs-text)] @md:text-5xl"
              :style="{ fontFamily: 'var(--cs-font-heading)', fontWeight: 'var(--cs-heading-weight)', letterSpacing: 'var(--cs-heading-tracking)' }"
            >
              {{ profile.name }}
            </h1>
            <p v-if="profile.title" class="mt-3 max-w-2xl text-xl text-[var(--cs-muted)] @md:text-2xl">{{ profile.title }}</p>
            <CareerSiteSocialLinks v-if="profile.links.length" class="mt-6 justify-center" :links="profile.links" variant="pill" />
          </div>
        </div>
      </section>

      <!-- ── Their own story ───────────────────────────────── -->
      <section v-if="profile" class="border-t border-[var(--cs-border)] py-14 @md:py-20">
        <div class="mx-auto max-w-3xl px-6 @md:px-10">
          <template v-if="profile.about">
            <h2
              class="text-center text-2xl leading-tight text-[var(--cs-text)] @md:text-3xl"
              :style="{ fontFamily: 'var(--cs-font-heading)', fontWeight: 'var(--cs-heading-weight)', letterSpacing: 'var(--cs-heading-tracking)' }"
            >
              {{ $t('career.team.aboutTitle', { name: firstName }) }}
            </h2>
            <div class="cs-prose mx-auto mt-8 max-w-2xl text-lg" :class="shortAbout && 'text-center'">
              <MarkdownDescription :value="profile.about" />
            </div>
          </template>
          <p v-else class="text-center text-sm text-[var(--cs-muted)]">
            {{ $t('career.team.noAbout', { name: firstName }) }}
          </p>
        </div>
      </section>

      <!-- ── Onwards: the rest of the team ─────────────────── -->
      <section v-if="profile && others.length" class="border-t border-[var(--cs-border)] bg-[var(--cs-bg-alt)] py-14 @md:py-20">
        <div class="mx-auto max-w-6xl px-6 @md:px-10">
          <h2 class="mb-8 text-center text-xs font-semibold uppercase tracking-[0.18em] text-[var(--cs-muted)]">
            {{ $t('career.team.alsoAt', { name: resolvedName }) }}
          </h2>
          <div class="grid gap-5 @md:gap-6" :class="othersGridClass">
            <CareerSiteTeamMemberCard
              v-for="member in others"
              :key="member.handle"
              :member="member"
              :to="`${teamPath}/${member.handle}`"
            />
          </div>
          <p v-if="(colleagues?.length ?? 0) > others.length" class="mt-8 text-center">
            <NuxtLink
              :to="careerPath"
              class="inline-flex items-center gap-1 text-sm font-medium text-[var(--cs-accent)] no-underline hover:underline"
            >
              {{ $t('career.team.meetEveryone') }}
              <ArrowRight class="size-3.5" />
            </NuxtLink>
          </p>
        </div>
      </section>

      <!-- ── Onwards: the roles ────────────────────────────── -->
      <section v-if="profile" class="border-t border-[var(--cs-border)] py-14 @md:py-20">
        <div class="mx-auto max-w-4xl px-6 @md:px-10">
          <div
            class="relative overflow-hidden rounded-[calc(var(--cs-radius)*1.5)] px-8 py-12 text-center text-white @md:px-16 @md:py-16"
            style="background: linear-gradient(135deg, var(--cs-accent) 0%, color-mix(in srgb, var(--cs-accent) 65%, #000) 100%)"
          >
            <div class="absolute inset-0 opacity-[0.12]" style="background-image: radial-gradient(circle at 15% 30%, #fff 0, transparent 40%), radial-gradient(circle at 85% 80%, #fff 0, transparent 35%)" />
            <div class="relative">
              <span class="mx-auto mb-6 flex size-11 items-center justify-center rounded-full bg-white/15">
                <Briefcase class="size-5" />
              </span>
              <h2
                class="mx-auto max-w-2xl text-2xl leading-snug @md:text-3xl"
                :style="{ fontFamily: 'var(--cs-font-heading)', fontWeight: 'var(--cs-heading-weight)', letterSpacing: 'var(--cs-heading-tracking)' }"
              >
                {{ $t('career.team.workWith', { name: firstName }) }}
              </h2>
              <p class="mx-auto mt-4 max-w-xl text-base text-white/85">
                {{ openRoles > 0
                  ? $t('career.team.openRolesAt', { count: openRoles, name: resolvedName }, openRoles)
                  : $t('career.team.noOpenRoles', { name: resolvedName }) }}
              </p>
              <NuxtLink
                :to="`${careerPath}#jobs`"
                class="mt-8 inline-flex items-center gap-2 rounded-[var(--cs-radius)] bg-white px-6 py-3 text-sm font-semibold text-neutral-900 no-underline shadow-lg transition hover:-translate-y-0.5 hover:shadow-xl"
              >
                {{ $t('career.viewOpenRoles') }}
                <ArrowRight class="size-4" />
              </NuxtLink>
            </div>
          </div>
        </div>
      </section>

      <!-- ── Footer ────────────────────────────────────────── -->
      <footer class="border-t border-[var(--cs-border)] bg-[var(--cs-bg)]">
        <div class="mx-auto flex max-w-6xl flex-col gap-3 px-6 py-8 text-xs text-[var(--cs-muted)] @md:flex-row @md:items-center @md:justify-between @md:px-10">
          <p>© {{ year }} {{ resolvedName }}</p>
          <p class="flex flex-wrap items-center gap-x-2">
            <span v-if="showPoweredBy">
              {{ $t('career.poweredBy') }}
              <a :href="poweredByUrl ?? 'https://reqcore.com'" class="font-medium underline underline-offset-2 hover:text-[var(--cs-text)]">Reqcore</a>
            </span>
            <slot name="footer-end" />
          </p>
        </div>
      </footer>
    </template>
  </div>
</template>
