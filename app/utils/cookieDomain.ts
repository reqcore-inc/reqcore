/**
 * The `domain` attribute to set a cookie with, or undefined for a host-only
 * cookie.
 *
 * `NUXT_PUBLIC_COOKIE_DOMAIN` (`.reqcore.com`) shares the consent cookies
 * between the marketing site and the app. A browser refuses a cookie whose
 * domain does not cover the current host, so on an org's own career domain
 * (`jobs.example.com`) that attribute must be dropped — otherwise consent
 * is never stored and the banner returns on every visit.
 */
export function applicableCookieDomain(configured: string | undefined, hostname: string): string | undefined {
  const domain = (configured ?? '').trim().toLowerCase().replace(/^\./, '')
  if (!domain) return undefined
  const host = hostname.trim().toLowerCase()
  return host === domain || host.endsWith(`.${domain}`) ? configured : undefined
}
