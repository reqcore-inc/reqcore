<script setup lang="ts">
definePageMeta({
  layout: 'career-public',
})

/**
 * A colleague's profile page under the org's career site — see
 * shared/member-profile.ts. Fetched from
 * /api/public/career-page/:slug/team/:handle and drawn by CareerSiteProfile
 * in the same theme as the career page it hangs off.
 */
const route = useRoute()
const config = useRuntimeConfig()
const { openCookieSettings } = useAnalyticsConsent()
const { t, locale, defaultLocale } = useI18n()
const localePath = useLocalePath()
const requestURL = useRequestURL()
const { domain: careerDomain, careerHomePath, careerTeamBasePath } = useCareerDomain()

// On the org's own domain this page sits at `/team/:handle` with no slug param.
const slug = computed(() => (route.params.slug as string | undefined) || careerDomain.value?.slug || '')
const handle = computed(() => route.params.handle as string)

const { data, status, error } = await useFetch(
  () => `/api/public/career-page/${slug.value}/team/${handle.value}`,
  { key: 'career-page-team-profile' },
)

const notFound = computed(() => !!error.value || (status.value !== 'pending' && !data.value))
const offline = computed(() => data.value?.offline === true)
const state = computed<'loading' | 'ready' | 'offline' | 'notfound'>(() => {
  if (notFound.value) return 'notfound'
  if (offline.value) return 'offline'
  if (status.value === 'pending' && !data.value) return 'loading'
  return 'ready'
})

/** Every link on the page goes back through the canonical career path. */
const careerPath = computed(() => careerHomePath(data.value?.canonicalSlug ?? slug.value))

// ─────────────────────────────────────────────
// SEO — canonical, share card, Person JSON-LD.
// ─────────────────────────────────────────────
const origin = computed(() => requestURL.origin)
function absUrl(path?: string | null): string | null {
  if (!path) return null
  if (/^https?:\/\//.test(path)) return path
  return `${origin.value}${path.startsWith('/') ? '' : '/'}${path}`
}

const profile = computed(() => data.value?.profile ?? null)
const canonicalUrl = computed(() =>
  absUrl(`${careerTeamBasePath(data.value?.canonicalSlug ?? slug.value)}/${profile.value?.handle ?? handle.value}`))
const shareImage = computed(() =>
  absUrl(profile.value?.avatar) ?? absUrl(data.value?.logo) ?? absUrl('/reqcore-banner-github.jpeg'))

const pageTitle = computed(() => {
  if (profile.value && data.value?.name) return t('career.team.metaTitle', { person: profile.value.name, name: data.value.name })
  return data.value?.name ? t('career.metaTitle', { name: data.value.name }) : t('career.eyebrow')
})
const pageDescription = computed(() => {
  if (!profile.value) return data.value?.name ? t('career.headlineWithName', { name: data.value.name }) : t('career.openRoles')
  const role = profile.value.title ? `${profile.value.title} · ` : ''
  return `${role}${t('career.team.metaDescription', { person: profile.value.name, name: data.value?.name ?? '' })}`
})

// Same indexing rule as the career page: only live, default-locale pages.
const robots = computed(() =>
  (state.value !== 'ready' || locale.value !== defaultLocale) ? 'noindex, nofollow' : 'index, follow')

useSeoMeta({
  title: () => pageTitle.value,
  description: () => pageDescription.value,
  robots: () => robots.value,
  ogTitle: () => pageTitle.value,
  ogDescription: () => pageDescription.value,
  ogType: 'profile',
  ogUrl: () => canonicalUrl.value,
  ogImage: () => shareImage.value,
  twitterCard: 'summary',
  twitterTitle: () => pageTitle.value,
  twitterDescription: () => pageDescription.value,
  twitterImage: () => shareImage.value,
})

const jsonLd = computed(() => {
  if (state.value !== 'ready' || !profile.value || !data.value?.name) return null
  return JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'Person',
    'name': profile.value.name,
    'url': canonicalUrl.value,
    ...(profile.value.title ? { jobTitle: profile.value.title } : {}),
    ...(profile.value.avatar ? { image: absUrl(profile.value.avatar) } : {}),
    ...(profile.value.links.length ? { sameAs: profile.value.links.map((l) => l.url) } : {}),
    'worksFor': {
      '@type': 'Organization',
      'name': data.value.name,
      'url': absUrl(careerPath.value),
      ...(data.value.logo ? { logo: absUrl(data.value.logo) } : {}),
    },
  })
})

useHead({
  link: () => (canonicalUrl.value ? [{ rel: 'canonical', href: canonicalUrl.value }] : []),
  script: () => (jsonLd.value ? [{ type: 'application/ld+json', innerHTML: jsonLd.value }] : []),
})

useContentLanguage(() => data.value?.contentLanguage)
</script>

<template>
  <CareerSiteProfile
    class="flex-1"
    :name="data?.name"
    :logo="data?.logo"
    :logo-style="data?.logoStyle"
    :logo-scale="data?.logoScale"
    :logo-backdrop="data?.logoBackdrop"
    :logo-backdrop-style="data?.logoBackdropStyle"
    :theme="data?.theme"
    :profile="profile"
    :colleagues="data?.colleagues"
    :open-roles="data?.openRoles ?? 0"
    :career-path="careerPath"
    :state="state"
    :powered-by-url="config.public.marketingUrl"
    :show-powered-by="data?.poweredBy !== false"
  >
    <template #nav-end>
      <LanguageSwitcher show-name align="right" />
    </template>
    <template #footer-end>
      <!-- Separator, not decoration — see the career page's footer. -->
      <span v-if="data?.poweredBy !== false" aria-hidden="true">·</span>
      <button type="button" class="underline underline-offset-2 hover:text-[var(--cs-text)]" @click="openCookieSettings">
        {{ $t('career.cookieSettings') }}
      </button>
    </template>
  </CareerSiteProfile>
</template>
