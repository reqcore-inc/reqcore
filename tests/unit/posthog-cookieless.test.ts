/**
 * Verifies the PostHog consent + identity model.
 *
 * Default state (no choice yet, or declined):
 *   - capturing is OFF (`opt_out_capturing_by_default`) — nothing is sent and
 *     nothing is written to the visitor's device
 *   - declining calls opt_out_capturing() explicitly
 *   - person_profiles: 'identified_only'
 *   - $ip / $initial_ip denylisted
 *
 * Accepted state:
 *   - opt_in_capturing() starts collection
 *   - persistence upgraded to 'localStorage+cookie'
 *   - identify() re-fired with email + name → aliases anon distinct id
 *   - org group enriched with org name
 *   - UTM + first-touch attribution captured
 *
 * The gate exists because the privacy policy promises analytics are collected
 * only after consent. PostHog previously ran in cookieless sessionStorage mode
 * for undecided *and* declining visitors, which contradicted it — sessionStorage
 * is still storage on the device.
 */
import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const ROOT = resolve(__dirname, '../..')
const read = (rel: string) => readFileSync(resolve(ROOT, rel), 'utf8')

describe('PostHog default consent-gated config', () => {
  const nuxtConfig = read('nuxt.config.ts')

  it('captures nothing until the visitor opts in', () => {
    expect(nuxtConfig).toMatch(/opt_out_capturing_by_default:\s*true/)
    // Without this, the opt-out flag itself is written to device storage for a
    // visitor who never answered the banner.
    expect(nuxtConfig).toMatch(/opt_out_persistence_by_default:\s*true/)
  })

  it('uses sessionStorage persistence (no cookies, wiped when the tab closes)', () => {
    expect(nuxtConfig).toMatch(/persistence:\s*["']sessionStorage["']/)
  })

  it('creates person profiles only for identified users', () => {
    expect(nuxtConfig).toMatch(/person_profiles:\s*["']identified_only["']/)
  })

  it('denylists IP address properties for GDPR data minimisation', () => {
    expect(nuxtConfig).toMatch(/property_denylist:\s*\[\s*["']\$ip["']\s*,\s*["']\$initial_ip["']\s*\]/)
  })

  it('keeps invasive features disabled', () => {
    expect(nuxtConfig).toMatch(/autocapture:\s*false/)
    expect(nuxtConfig).toMatch(/disable_session_recording:\s*true/)
    expect(nuxtConfig).toMatch(/disable_surveys:\s*true/)
  })
})

describe('Consent surface (banner + composable)', () => {
  it('exposes separate analytics and marketing choices shared across subdomains', () => {
    const consent = read('app/composables/useAnalyticsConsent.ts')
    expect(consent).toMatch(/ANALYTICS_CONSENT_COOKIE_NAME = ['"]reqcore-consent-analytics['"]/)
    expect(consent).toMatch(/MARKETING_CONSENT_COOKIE_NAME = ['"]reqcore-consent-marketing['"]/)
  })

  it('writes the consent cookie with a cross-subdomain domain option', () => {
    const consent = read('app/composables/useAnalyticsConsent.ts')
    expect(consent).toMatch(/domain:\s*applicableCookieDomain\(cookieDomain/)
    expect(consent).toMatch(/sameSite:\s*['"]lax['"]/)
  })

  it('opts in and upgrades persistence to localStorage+cookie for analytics consent', () => {
    const consent = read('app/composables/useAnalyticsConsent.ts')
    expect(consent).toMatch(/function updatePostHog\(granted: boolean\)/)
    expect(consent).toMatch(/ph\.opt_in_capturing\(\)/)
    expect(consent).toMatch(/set_config\(\s*\{[^}]*persistence:\s*['"]localStorage\+cookie['"]/s)
    expect(consent).toMatch(/cross_subdomain_cookie:\s*true/)
    expect(consent).toMatch(/acceptAll:\s*\(\)\s*=>\s*saveConsent\(true, true\)/)
  })

  it('opts OUT of capturing when optional purposes are rejected', () => {
    const consent = read('app/composables/useAnalyticsConsent.ts')
    expect(consent).toMatch(/if \(!granted\)\s*\{[\s\S]*?opt_out_capturing\(\)/)
    expect(consent).toMatch(/rejectOptional:\s*\(\)\s*=>\s*saveConsent\(false, false\)/)
  })

  it('re-applies stored consent at boot instead of capturing by default', () => {
    const plugin = read('app/plugins/posthog-identity.client.ts')
    expect(plugin).toMatch(/consentCookie\.value === 'granted'[\s\S]{0,180}opt_in_capturing\(\)/)
    expect(plugin).toMatch(/consentCookie\.value === 'denied'[\s\S]{0,180}opt_out_capturing\(\)/)
  })

  it('only stitches the cross-domain distinct id for consenting visitors', () => {
    const plugin = read('app/plugins/posthog-identity.client.ts')
    expect(plugin).toMatch(/consentCookie\.value === 'granted'\s*\n?\s*\?\s*url\.searchParams\.get\('ph_did'\)/)
  })

  it('captures UTM + first-touch attribution after consent', () => {
    const consent = read('app/composables/useAnalyticsConsent.ts')
    expect(consent).toMatch(/utm_source/)
    expect(consent).toMatch(/initial_referrer/)
    expect(consent).toMatch(/consent_preferences_saved/)
  })

  it('renders granular choices and keeps settings available after a decision', () => {
    expect(existsSync(resolve(ROOT, 'app/components/ConsentBanner.vue'))).toBe(true)
    const banner = read('app/components/ConsentBanner.vue')
    expect(banner).toMatch(/v-if="needsConsent \|\| settingsOpen"/)
    // Both purposes are separate, named choices — in every locale. The banner
    // shows on Norwegian candidate pages, so its copy comes from the locale
    // files rather than being written into the component.
    expect(banner).toMatch(/t\('consent\.analyticsTitle'\)/)
    expect(banner).toMatch(/t\('consent\.marketingTitle'\)/)
    expect(read('i18n/locales/en.json')).toMatch(/"analyticsTitle": "Product analytics"/)
    expect(read('i18n/locales/en.json')).toMatch(/"marketingTitle": "Advertising measurement"/)
    expect(read('i18n/locales/nb.json')).toMatch(/"analyticsTitle": "Produktanalyse"/)
    expect(read('i18n/locales/nb.json')).toMatch(/"marketingTitle": "Annonsemåling"/)
    expect(banner).toMatch(/rejectOptional/)
    expect(banner).toMatch(/acceptAll/)
    // The floating reopen button is gone; the panel must still be openable
    // after a decision (GDPR Art. 7(3) withdrawal) via the footers and sidebar.
    expect(read('app/layouts/public.vue')).toMatch(/openCookieSettings/)
    // The career site owns its own footer, so the reopen lives in the page.
    expect(read('app/pages/career/[slug]/index.vue')).toMatch(/openCookieSettings/)
    expect(read('app/components/SettingsSidebar.vue')).toMatch(/openCookieSettings/)

    const appVue = read('app/app.vue')
    expect(appVue).toMatch(/<ConsentBanner\s*\/>/)
  })
})

describe('PostHog identity (PII gated on consent)', () => {
  const identityComposable = read('app/composables/usePostHogIdentity.ts')
  const identityPlugin = read('app/plugins/posthog-identity.client.ts')

  it('attempts opaque user identification before consent, which the opted-out SDK drops', () => {
    expect(identityComposable).toMatch(/identify\(user\.id\)/)
  })

  it('forwards email + name ONLY when consent has been granted', () => {
    expect(identityComposable).toMatch(/if\s*\(\s*consented\s*\)/)
    expect(identityComposable).toMatch(/email:\s*user\.email/)
    expect(identityComposable).toMatch(/name:\s*user\.name/)
  })

  it('plugin identify helper accepts an optional properties bag', () => {
    expect(identityPlugin).toMatch(/posthogIdentifyUser:\s*\(\s*userId:\s*string\s*,\s*properties\?:/)
    // When properties are absent, identify is called with id only (no PII).
    expect(identityPlugin).toMatch(/posthog\.identify\(userId\)/)
    // When properties are present, identify forwards them — this is the call
    // that aliases the anon distinct id to the user id with PII attached.
    expect(identityPlugin).toMatch(/posthog\.identify\(userId,\s*properties\)/)
  })

  it('groups by org id always; org name only when consented', () => {
    expect(identityPlugin).toMatch(/posthog\.group\(\s*['"]organization['"]\s*,\s*org\.id\s*\)/)
    expect(identityPlugin).toMatch(/posthog\.group\(\s*['"]organization['"]\s*,\s*org\.id\s*,\s*\{\s*name:\s*org\.name\s*\}/)
  })

  it('resets PostHog on log-out regardless of consent', () => {
    expect(identityComposable).toMatch(/posthogReset/)
  })

  it('upgrades persistence on boot for already-consented returning visitors', () => {
    expect(identityPlugin).toMatch(/consentCookie\.value === ['"]granted['"]/)
    expect(identityPlugin).toMatch(/persistence:\s*['"]localStorage\+cookie['"]/)
  })
})

describe('PostHog URL-property sanitisation', () => {
  const identityPlugin = read('app/plugins/posthog-identity.client.ts')

  it('strips query strings and hashes from referrer/current_url props', () => {
    expect(identityPlugin).toMatch(/\$current_url/)
    expect(identityPlugin).toMatch(/\$referrer/)
    expect(identityPlugin).toMatch(/u\.search = ''/)
    expect(identityPlugin).toMatch(/u\.hash = ''/)
  })
})

describe('useTrack composable', () => {
  const useTrack = read('app/composables/useTrack.ts')

  it('captures events directly (no consent gating, no opt-in check)', () => {
    expect(useTrack).not.toMatch(/has_opted_in_capturing/)
    expect(useTrack).not.toMatch(/useAnalyticsConsent/)
    expect(useTrack).toMatch(/ph\.capture\(\s*eventName/)
  })
})

describe('Server-side trackEvent (stable distinct id)', () => {
  const trackEvent = read('server/utils/trackEvent.ts')

  it('uses the auth user id as the PostHog distinct id (stable across sessions)', () => {
    expect(trackEvent).toMatch(/distinctId:\s*userId/)
    expect(trackEvent).toMatch(/session\?\.user\?\.id/)
  })

  it('groups events by organization id for per-org analytics', () => {
    expect(trackEvent).toMatch(/groups:\s*orgId\s*\?\s*\{\s*organization:\s*orgId\s*\}/)
  })
})

describe('Cross-domain consent forwarding (marketing → app)', () => {
  const identityPlugin = read('app/plugins/posthog-identity.client.ts')

  it('only honours ?ph_consent=granted from a trusted reqcore.com referrer', () => {
    expect(identityPlugin).toMatch(/ref\.hostname === ['"]reqcore\.com['"]/)
    expect(identityPlugin).toMatch(/ref\.hostname\.endsWith\(['"]\.reqcore\.com['"]/)
  })

  it('aliases the marketing distinct id only after analytics consent', () => {
    expect(identityPlugin).toMatch(/if\s*\(\s*isValidDistinctId\s*\)\s*\{[\s\S]*?posthog\.alias\(marketingDistinctId\)/)
    expect(identityPlugin).toMatch(/marketingDistinctId = consentCookie\.value === ['"]granted['"]/)
  })

  it('validates the marketing distinct id format before passing to alias()', () => {
    expect(identityPlugin).toMatch(/\/\^\[\\w-\]\{10,100\}\$\//)
  })
})

describe('Demo account isolation (is_demo super property)', () => {
  // Marketing & internal demo behaviour must never skew real-user funnels.
  // We tag the demo session with `is_demo: true` so dashboards can filter
  // it out — server-side via event property, client-side via super property
  // + person property.

  it('client identity composable references both demo signals (email + slug)', () => {
    const identity = read('app/composables/usePostHogIdentity.ts')
    expect(identity).toMatch(/liveDemoEmail/)
    expect(identity).toMatch(/demoOrgSlug/)
  })

  it('client identity calls the demo flag setter from both watchers', () => {
    const identity = read('app/composables/usePostHogIdentity.ts')
    // user-watcher: tag based on email
    expect(identity).toMatch(/setDemoFlag\(user\.email === liveDemoEmail\)/)
    // org-watcher: tag based on slug
    expect(identity).toMatch(/org\.slug === demoOrgSlug/)
  })

  it('plugin exposes posthogSetDemoFlag as a super-property toggle', () => {
    const plugin = read('app/plugins/posthog-identity.client.ts')
    expect(plugin).toMatch(/posthogSetDemoFlag:/)
    // Super property → automatically attached to every event.
    expect(plugin).toMatch(/posthog\.register\(\s*\{\s*is_demo:\s*true\s*\}/)
    // Cleared on demand so a real user signing in after demo isn't tagged.
    expect(plugin).toMatch(/posthog\.unregister\(['"]is_demo['"]\)/)
    // Person-level tag survives across sessions for the demo profile.
    expect(plugin).toMatch(/setPersonProperties\(\s*\{\s*is_demo:\s*true\s*\}/)
  })

  it('server trackEvent looks up the demo org id and tags every event', () => {
    const trackEvent = read('server/utils/trackEvent.ts')
    expect(trackEvent).toMatch(/from ['"]\.\/demoOrg['"]/)
    expect(trackEvent).toMatch(/isDemoOrgId\(orgId\)/)
    expect(trackEvent).toMatch(/is_demo:\s*isDemo/)
  })

  it('shared demoOrg helper exports the cached demo-org lookup', () => {
    const demoOrg = read('server/utils/demoOrg.ts')
    expect(demoOrg).toMatch(/export async function isDemoOrgId/)
    expect(demoOrg).toMatch(/export async function getDemoOrgIds/)
    expect(demoOrg).toMatch(/export function getConfiguredDemoSlugs/)
  })
})
