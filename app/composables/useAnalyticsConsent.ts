import { applicableCookieDomain } from '~/utils/cookieDomain'
/**
 * Consent is recorded separately for product analytics and marketing.
 * Norwegian ekomloven § 3-15 requires a specific choice for each optional
 * purpose.
 */
export const ANALYTICS_CONSENT_COOKIE_NAME = 'reqcore-consent-analytics'
export const MARKETING_CONSENT_COOKIE_NAME = 'reqcore-consent-marketing'
export const LEGACY_CONSENT_COOKIE_NAME = 'reqcore-consent'

type ConsentState = 'granted' | 'denied' | null

export function useAnalyticsConsent() {
  // usePostHog() is auto-imported by @posthog/nuxt, but the module is
  // conditionally loaded.  Replicate the safe accessor so this composable
  // works even when PostHog is not configured (CI, self-hosted without key).
  const posthog = (useNuxtApp() as Record<string, unknown>).$posthog as (() => import('posthog-js').PostHog) | undefined
  const ph = posthog?.()

  const cookieDomain = (useRuntimeConfig().public as Record<string, string>).cookieDomain

  // Cross-subdomain cookie: domain=.reqcore.com makes this visible on both
  // reqcore.com (marketing) and app.reqcore.com (app).
  // …but only on those hosts: on an org's own career domain the attribute
  // would make the browser drop the cookie (see applicableCookieDomain).
  const cookieOptions = {
    domain: applicableCookieDomain(cookieDomain, useRequestURL().hostname),
    maxAge: 365 * 24 * 60 * 60,
    path: '/',
    sameSite: 'lax' as const,
  }
  const analyticsConsent = useCookie<ConsentState>(ANALYTICS_CONSENT_COOKIE_NAME, cookieOptions)
  const marketingConsent = useCookie<ConsentState>(MARKETING_CONSENT_COOKIE_NAME, cookieOptions)
  const legacyConsent = useCookie<ConsentState>(LEGACY_CONSENT_COOKIE_NAME, cookieOptions)
  const settingsOpen = useState('cookie-settings-open', () => false)

  // Preserve a previous refusal. A legacy bundled grant was not sufficiently
  // granular, so it is not silently converted into two new permissions.
  if (legacyConsent.value === 'denied') {
    if (!analyticsConsent.value) analyticsConsent.value = 'denied'
    if (!marketingConsent.value) marketingConsent.value = 'denied'
  }

  const hasAnalyticsConsent = computed(() => analyticsConsent.value === 'granted')
  const hasMarketingConsent = computed(() => marketingConsent.value === 'granted')
  const hasStoredChoice = computed(() => Boolean(analyticsConsent.value && marketingConsent.value))
  const needsConsent = computed(() => !hasStoredChoice.value)

  function updatePostHog(granted: boolean) {
    if (!ph) return
    if (!granted) {
      ph.opt_out_capturing()
      return
    }
    ph.opt_in_capturing()
    ph.set_config({ persistence: 'localStorage+cookie', cross_subdomain_cookie: true })
  }

  function saveConsent(analytics: boolean, marketing: boolean) {
    const revokedMarketing = marketingConsent.value === 'granted' && !marketing
    analyticsConsent.value = analytics ? 'granted' : 'denied'
    marketingConsent.value = marketing ? 'granted' : 'denied'
    legacyConsent.value = null
    updatePostHog(analytics)

    if (analytics && import.meta.client) {
      const params = new URLSearchParams(window.location.search)
      const utmKeys = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'] as const
      const utmProps: Record<string, string> = {}
      for (const key of utmKeys) {
        const val = params.get(key)
        if (val) utmProps[key] = val
      }
      if (Object.keys(utmProps).length > 0) {
        ph?.register(utmProps)
        const firstTouch: Record<string, string> = {}
        for (const [key, value] of Object.entries(utmProps)) {
          firstTouch[`initial_${key}`] = value
        }
        ph?.register_once(firstTouch)
      }
      ph?.register_once({
        initial_referrer: document.referrer || '$direct',
        initial_landing_page: window.location.pathname,
      })
      ph?.capture('consent_preferences_saved', { analytics, marketing })
    }
    settingsOpen.value = false
    if (revokedMarketing && import.meta.client) window.location.reload()
  }

  return {
    analyticsConsent,
    marketingConsent,
    hasAnalyticsConsent,
    hasMarketingConsent,
    hasStoredChoice,
    needsConsent,
    settingsOpen,
    openCookieSettings: () => { settingsOpen.value = true },
    closeCookieSettings: () => { settingsOpen.value = false },
    acceptAll: () => saveConsent(true, true),
    rejectOptional: () => saveConsent(false, false),
    saveConsent,
  }
}
