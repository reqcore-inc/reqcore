/**
 * FINN.no job-ad links.
 *
 * FINN is where Norwegian employers already write their job ads, so for most of
 * our market the fastest way to get a role into Reqcore is not to write it a
 * second time — it is to point at the ad that already exists. This module owns
 * the link half of that: whether a pasted string names a FINN job ad, and which
 * ad it names.
 *
 * It is shared rather than server-only so the wizard can tell a recruiter that
 * what they pasted is not a job ad without spending a round trip and a fetch on
 * finding out.
 */

/**
 * A FINN ad id — what FINN itself calls the "finnkode".
 *
 * Floored at six digits so a year, a postcode or a price pasted by mistake is
 * rejected rather than turned into a 404 from FINN. Current ids are nine.
 */
const AD_ID = /^[0-9]{6,12}$/

/** What the wizard shows when a paste is not a FINN job ad. */
export const FINN_URL_EXAMPLE = 'https://www.finn.no/job/ad/475531414'

/**
 * Whether a hostname belongs to FINN.
 *
 * Exact match or a real subdomain — `endsWith('.finn.no')` rather than
 * `includes`, so `finn.no.example.com` and `notfinn.no` are not FINN.
 */
export function isFinnHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '')
  return host === 'finn.no' || host.endsWith('.finn.no')
}

/**
 * Whether a hostname serves FINN's images.
 *
 * Ad pages point at `images.finncdn.no` (and maps at `maptiles.finncdn.no`),
 * which is a different registrable domain from `finn.no` and so has to be
 * allowed separately. Same exact-or-real-subdomain rule as `isFinnHostname`,
 * for the same reason: this is the allowlist that decides which hosts the
 * server will fetch an image from.
 */
export function isFinnImageHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '')
  return isFinnHostname(host) || host === 'finncdn.no' || host.endsWith('.finncdn.no')
}

/**
 * Parse a URL the way a paste arrives: often without a scheme, occasionally
 * with one we want nothing to do with.
 */
function parsePastedUrl(value: string): URL | null {
  // "www.finn.no/job/ad/123" is what copying from the address bar gives on some
  // browsers, and it is not a URL until it has a scheme.
  const candidate = /^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value}`

  try {
    const url = new URL(candidate)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url : null
  }
  catch {
    return null
  }
}

/**
 * The ad id in a pasted FINN link, or `null` when there is not one.
 *
 * Accepts every shape FINN hands out, because a recruiter pastes whatever their
 * browser or FINN's own share menu gave them:
 *
 *   https://www.finn.no/job/ad/475531414          — canonical
 *   https://www.finn.no/job/fulltime/ad.html?finnkode=475531414 — legacy
 *   https://www.finn.no/475531414                 — share-menu short link
 *   https://m.finn.no/job/ad/475531414?taid=…     — mobile, with tracking
 *   475531414                                     — the bare finnkode
 *
 * Only the id is taken. Everything downstream rebuilds the canonical URL from
 * it (`finnAdUrl`), so tracking parameters, fragments and whichever host the
 * link happened to use never reach the fetch.
 */
export function parseFinnAdId(input: string | null | undefined): string | null {
  const raw = input?.trim()
  if (!raw) return null

  // The bare finnkode, which is what FINN's own "Annonse-ID" field shows.
  if (AD_ID.test(raw)) return raw

  const url = parsePastedUrl(raw)
  if (!url || !isFinnHostname(url.hostname)) return null

  const canonical = url.pathname.match(/^\/job\/ad\/([0-9]{6,12})\/?$/)
  if (canonical?.[1]) return canonical[1]

  const finnkode = url.searchParams.get('finnkode')?.trim()
  if (finnkode && AD_ID.test(finnkode)) return finnkode

  const short = url.pathname.match(/^\/([0-9]{6,12})\/?$/)
  if (short?.[1]) return short[1]

  return null
}

/** The canonical ad URL for an id. The only FINN URL this app ever fetches. */
export function finnAdUrl(adId: string): string {
  return `https://www.finn.no/job/ad/${adId}`
}
