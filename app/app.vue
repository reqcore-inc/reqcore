<script setup lang="ts">
import { CANDIDATE_ROUTE_RE, isCandidateRoute } from '~/utils/candidateRoutes'

const i18nHead = useLocaleHead({
  seo: true,
})

// @nuxtjs/i18n exposes these as Record<string, string> even though it only
// emits alternate and canonical links. Keep that runtime shape explicit for
// Unhead 3's stricter discriminated link types.
type LocaleHeadLink =
  | { rel: 'alternate', href: string, hreflang: string }
  | { rel: 'canonical', href: string }
type LocaleHeadMeta = { property: string, content: string }
type LocaleHtmlAttrs = { dir?: 'auto' | 'ltr' | 'rtl', lang?: string }

// Job listings/detail and branded career pages serve recruiter-authored,
// single-language content under every locale prefix, so their localized
// variants are noindex (see nuxt.config routeRules + the pages' robots meta).
// Strip the auto-generated hreflang alternates on those routes: advertising
// alternates that point at noindex URLs claims translations that don't exist,
// and Google drops hreflang clusters whose members aren't indexable. Every
// other route (marketing, /pricing) keeps its alternates; the canonical link
// and og:locale meta are left untouched.
const route = useRoute()
// On an org's own career domain every route is the career site.
const { isCareerDomain } = useCareerDomain()
const isSingleLocaleUgc = computed(() => isCandidateRoute(route.path) || isCareerDomain.value)
const i18nLinks = computed(() =>
  isSingleLocaleUgc.value
    ? i18nHead.value.link.filter((l) => !('hreflang' in l))
    : i18nHead.value.link)

useHead(() => ({
  // `data-career-domain` lets the pre-paint script below force light mode on
  // a customer's domain, where the path alone does not say it is a career site.
  htmlAttrs: {
    ...(i18nHead.value.htmlAttrs as LocaleHtmlAttrs),
    ...(isCareerDomain.value ? { 'data-career-domain': '' } : {}),
  } as LocaleHtmlAttrs,
  link: i18nLinks.value as LocaleHeadLink[],
  meta: i18nHead.value.meta as LocaleHeadMeta[],
}))

// Blocking inline script to apply dark mode before first paint (prevents white
// flash). The nonce attribute is required by the nonce-based CSP set in
// server/middleware/csp.ts — without it the script would be blocked by the
// Content Security Policy (CSP).
// Candidate-facing routes are forced to light here as well as in useColorMode,
// so a visitor whose OS prefers dark never sees a dark flash of the career
// site or the application form before hydration.
const _nonce = import.meta.server ? (useRequestEvent()?.context?.nonce ?? '') : ''
const _darkModeInit = `(function(){try{`
  + `var s=localStorage.getItem("reqcore-color-mode");`
  + `var m=s||(window.matchMedia("(prefers-color-scheme:dark)").matches?"dark":"light");`
  + `if(${CANDIDATE_ROUTE_RE.toString()}.test(location.pathname)||document.documentElement.hasAttribute("data-career-domain"))m="light";`
  + `document.documentElement.classList.toggle("dark",m==="dark");`
  + `document.documentElement.style.colorScheme=m`
  + `}catch(e){}})()`
useHead({
  script: [
    {
      key: 'dark-mode-init',
      innerHTML: _darkModeInit,
      tagPosition: 'head',
      ...(_nonce ? { nonce: _nonce } : {}),
    },
  ],
})

// Own the `.dark` class on <html> at the root, for the whole app lifetime.
// useColorMode() registers it as a Unhead htmlAttrs entry, and Unhead drops
// that entry when the component that registered it unmounts. Registering it
// only in the theme toggles (AppTopBar, PublicNavBar, auth layout) meant that
// navigating client-side to a page without a top bar — e.g. the `focused`
// career page builder — stripped `dark` and left that page stuck in light mode.
useColorMode()

// Sync Better Auth session → PostHog identity & org group
await usePostHogIdentity()
</script>

<template>
  <div>
    <NuxtRouteAnnouncer />
    <NuxtLayout>
      <NuxtPage />
    </NuxtLayout>
    <ClientOnly>
      <ConsentBanner />
    </ClientOnly>
  </div>
</template>
