/**
 * Paths whose next segment is a credential: a signed link that grants access
 * on its own (an applicant's manage link, a talent-bank link, a referral or
 * invite link). Whoever sees the URL can use it, so it must never reach logs
 * or analytics. Shared by the server log redactor and the PostHog sanitizer.
 *
 * Pages may carry a locale prefix (/nb/application/…), so page prefixes match
 * after an optional two-to-five-letter locale segment.
 */
const CREDENTIAL_PAGE_SEGMENTS = ['application', 'talent-bank', 'refer', 'join'] as const
const CREDENTIAL_API_PREFIXES = [
  '/api/invite-links/info/',
  '/api/public/applications/',
  '/api/public/talent-bank/',
] as const

const PAGE_PATTERN = new RegExp(
  `^(/[a-z]{2}(?:-[a-zA-Z]{2})?)?/(${CREDENTIAL_PAGE_SEGMENTS.join('|')})/[^/?#]+`,
)

/** Replace the credential segment with `[redacted]`, keeping the route's shape. */
export function redactCredentialPath(path: string): string {
  for (const prefix of CREDENTIAL_API_PREFIXES) {
    if (path.startsWith(prefix)) return `${prefix}[redacted]`
  }
  return path.replace(PAGE_PATTERN, (_m, locale: string | undefined, segment: string) =>
    `${locale ?? ''}/${segment}/[redacted]`)
}

/** Same, for a full URL string. Returns the input unchanged if it does not parse. */
export function redactCredentialUrl(url: string): string {
  try {
    const u = new URL(url)
    u.pathname = redactCredentialPath(u.pathname)
    return u.toString()
  }
  catch {
    return url
  }
}
