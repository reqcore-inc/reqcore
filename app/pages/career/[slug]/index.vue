<script setup lang="ts">
definePageMeta({
  layout: 'career-public',
})

const route = useRoute()
const config = useRuntimeConfig()
// Reopening the consent panel from here keeps consent withdrawable after a
// decision (GDPR Art. 7(3)) without a floating button on every page.
const { openCookieSettings } = useAnalyticsConsent()
const { t, locale, defaultLocale } = useI18n()
const localePath = useLocalePath()
const requestURL = useRequestURL()
const { domain: careerDomain, careerHomePath, careerTeamBasePath } = useCareerDomain()

// On the org's own domain the page sits at `/` and carries no slug param;
// the domain context says whose site this is.
const slug = computed(() => (route.params.slug as string | undefined) || careerDomain.value?.slug || '')

/** Forward source-tracking query params (?ref=, utm_*) through to the job page. */
const sourceQuery = computed(() => {
  const q: Record<string, string> = {}
  if (route.query.ref) q.ref = route.query.ref as string
  if (route.query.utm_source) q.utm_source = route.query.utm_source as string
  if (route.query.utm_medium) q.utm_medium = route.query.utm_medium as string
  if (route.query.utm_campaign) q.utm_campaign = route.query.utm_campaign as string
  if (route.query.utm_term) q.utm_term = route.query.utm_term as string
  if (route.query.utm_content) q.utm_content = route.query.utm_content as string
  return q
})

// Await the initial payload so client-side navigation does not mount the
// renderer with its indigo fallback theme before the organization's theme is
// available. The reactive URL still refreshes the data if the slug changes.
const { data, status, error } = await useFetch(() => `/api/public/career-page/${slug.value}`, {
  key: 'career-page-public',
})

const jobs = computed(() => data.value?.jobs ?? [])

/**
 * Where the open-application block's button goes. Null when the org has none
 * or has paused it, which leaves the block unrendered rather than showing a
 * button to a closed form.
 *
 * Carries the same source-tracking params as the job links: an open
 * application that arrived through a campaign should be attributable to it,
 * even though the channel it is finally recorded under is `open_application`.
 */
const openApplicationHref = computed(() => {
  const openSlug = data.value?.openApplication?.slug
  if (!openSlug) return null
  const query = new URLSearchParams(sourceQuery.value).toString()
  return `/jobs/${openSlug}/apply${query ? `?${query}` : ''}`
})

/** Where a team card's "view profile" goes; keyed by the canonical slug so both URLs land on one page. */
const teamBasePath = computed(() => careerTeamBasePath(data.value?.canonicalSlug ?? slug.value))

const notFound = computed(() => !!error.value || (status.value !== 'pending' && !data.value))
const offline = computed(() => data.value?.offline === true)

const state = computed<'loading' | 'empty' | 'ready' | 'offline' | 'notfound'>(() => {
  if (notFound.value) return 'notfound'
  if (offline.value) return 'offline'
  if (status.value === 'pending' && !data.value) return 'loading'
  if (jobs.value.length === 0) return 'empty'
  return 'ready'
})

// ─────────────────────────────────────────────
// Absolute URLs — needed for canonical, og:image and JSON-LD.
// ─────────────────────────────────────────────
const origin = computed(() => requestURL.origin)
function absUrl(path?: string | null): string | null {
  if (!path) return null
  if (/^https?:\/\//.test(path)) return path
  return `${origin.value}${path.startsWith('/') ? '' : '/'}${path}`
}

/** Canonical URL uses the resolved (custom-or-org) slug so both URLs dedupe. */
const canonicalPath = computed(() => careerHomePath(data.value?.canonicalSlug ?? slug.value))
const canonicalUrl = computed(() => absUrl(canonicalPath.value))

// Share image: hero banner first, then logo, then the Reqcore default.
const shareImage = computed(() =>
  absUrl(data.value?.banner) ?? absUrl(data.value?.logo) ?? absUrl('/reqcore-banner-github.jpeg'))

const pageTitle = computed(() =>
  (data.value?.name ? t('career.metaTitle', { name: data.value.name }) : t('career.eyebrow')))
const pageDescription = computed(() =>
  data.value?.description
  || (data.value?.name ? t('career.headlineWithName', { name: data.value.name }) : t('career.openRoles')))

// Opt out of indexing when the page is not a live, default-locale page:
//  - offline/notfound still return 200 (rendering an "unavailable"/"not found"
//    body), so exclude them to avoid a soft 404 — the /career/** route rule
//    otherwise marks the namespace indexable.
//  - localized variants (`/es/career/x`, …) serve the same single-language,
//    recruiter-authored content under a locale prefix; the nuxt.config
//    routeRules already send them `X-Robots-Tag: noindex`, so mirror that here
//    instead of letting the meta assert `index` against the header.
// Live default-locale pages (ready/empty) stay indexable.
const robots = computed(() =>
  (state.value === 'offline' || state.value === 'notfound' || locale.value !== defaultLocale)
    ? 'noindex, nofollow'
    : 'index, follow')

useSeoMeta({
  title: () => pageTitle.value,
  description: () => pageDescription.value,
  robots: () => robots.value,
  ogTitle: () => pageTitle.value,
  ogDescription: () => pageDescription.value,
  ogType: 'website',
  ogUrl: () => canonicalUrl.value,
  ogImage: () => shareImage.value,
  twitterCard: 'summary_large_image',
  twitterTitle: () => pageTitle.value,
  twitterDescription: () => pageDescription.value,
  twitterImage: () => shareImage.value,
})

// ─────────────────────────────────────────────
// SEO — JSON-LD structured data (server-rendered).
// Organization identity + an ItemList of the open roles. Each role links to its
// own /jobs/:slug page, which carries the full JobPosting markup Google indexes
// for Google for Jobs — so this page reinforces discovery without emitting
// incomplete JobPosting objects here.
// ─────────────────────────────────────────────
const jsonLd = computed(() => {
  if (!data.value?.name || (state.value !== 'ready' && state.value !== 'empty')) return null

  const graph: Record<string, unknown>[] = [
    {
      '@type': 'Organization',
      'name': data.value.name,
      'url': canonicalUrl.value,
      ...(data.value.logo ? { logo: absUrl(data.value.logo) } : {}),
    },
  ]

  if (jobs.value.length) {
    graph.push({
      '@type': 'ItemList',
      'itemListElement': jobs.value.map((j, i) => ({
        '@type': 'ListItem',
        'position': i + 1,
        'name': j.title,
        'url': absUrl(localePath(`/jobs/${j.slug}`)),
      })),
    })
  }

  return JSON.stringify({ '@context': 'https://schema.org', '@graph': graph })
})

useHead({
  link: () => (canonicalUrl.value ? [{ rel: 'canonical', href: canonicalUrl.value }] : []),
  script: () =>
    jsonLd.value ? [{ type: 'application/ld+json', innerHTML: jsonLd.value }] : [],
})

// `<html lang>` has to describe the recruiter's text, not the locale prefix the
// visitor arrived under — see the noindex note above, which is the same
// single-language-content fact seen from the SEO side.
useContentLanguage(() => data.value?.contentLanguage)
</script>

<template>
  <CareerSiteRenderer
    class="flex-1"
    :name="data?.name"
    :logo="data?.logo"
    :logo-style="data?.logoStyle"
    :logo-scale="data?.logoScale"
    :logo-backdrop="data?.logoBackdrop"
    :logo-backdrop-style="data?.logoBackdropStyle"
    :banner="data?.banner"
    :banner-position="data?.bannerPosition"
    :theme="data?.theme"
    :sections="data?.sections"
    :assets="data?.assets"
    :jobs="jobs"
    :open-application-href="openApplicationHref"
    :team="data?.team"
    :team-base-path="teamBasePath"
    :state="state"
    :source-query="sourceQuery"
    :powered-by-url="config.public.marketingUrl"
    :show-powered-by="data?.poweredBy !== false"
  >
    <template #nav-end>
      <LanguageSwitcher show-name align="right" />
    </template>
    <template #footer-end>
      <!-- Separator, not decoration: without the badge in front of it, "Cookie
           settings" would open with a dangling middot. -->
      <span v-if="data?.poweredBy !== false" aria-hidden="true">·</span>
      <button type="button" class="underline underline-offset-2 hover:text-[var(--cs-text)]" @click="openCookieSettings">
        {{ $t('career.cookieSettings') }}
      </button>
    </template>
  </CareerSiteRenderer>
</template>
