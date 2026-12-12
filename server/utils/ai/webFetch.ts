/**
 * Safe outbound page fetching for the assistant's general mode.
 *
 * The URL here comes from a language model acting on user text, so it is
 * attacker-influenced in the ordinary case, not just the adversarial one. Every
 * request therefore goes through the same guard the custom-AI-endpoint path
 * uses (`isPrivateOrReservedIp` in ./safeEndpoint.ts), with three additions
 * that matter for a *model-supplied* URL:
 *
 *   1. **Redirects are followed manually**, one hop at a time, and every hop is
 *      re-validated. `redirect: 'follow'` would let a public host bounce us to
 *      169.254.169.254 with no second check.
 *   2. **The body is read with a hard byte ceiling** rather than buffered whole,
 *      so a multi-gigabyte response cannot exhaust the server.
 *   3. **Only HTML, text, JSON and XML are read.** A PDF or a binary would be
 *      mojibake to the model and pointless to spend tokens on.
 *
 * There is deliberately no allowlist: general mode exists so a user can ask
 * about anything, and an allowlist would make it useless. The guard is about
 * where we may *not* go (our own network), not about what the user may read.
 */
import { assertSafeAiEndpoint } from './safeEndpoint'

/** Hard ceiling on bytes read off the wire, before any text extraction. */
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024

/** A page that has not answered in this long is not worth a user's wait. */
const FETCH_TIMEOUT_MS = 15_000

/** Redirect hops followed before giving up. */
const MAX_REDIRECTS = 5

const READABLE_CONTENT_TYPES = [
  'text/html',
  'text/plain',
  'text/markdown',
  'application/xhtml+xml',
  'application/json',
  'application/ld+json',
  'application/xml',
  'text/xml',
]

export interface FetchedPage {
  /** The URL actually read, after redirects. */
  url: string
  title: string | null
  contentType: string
  text: string
  /** True when `text` was cut at the caller's character budget. */
  truncated: boolean
}

export class WebFetchError extends Error {}

/**
 * Parse and pre-validate a model-supplied URL.
 *
 * `assertSafeAiEndpoint` already rejects non-HTTPS, embedded credentials, the
 * cloud metadata hostnames and any host resolving into a private or reserved
 * range. HTTP is rejected on top of that: a plaintext hop is trivially
 * redirected by anything on the path, and there is no public page worth reading
 * that is unreachable over TLS.
 */
async function assertFetchableUrl(raw: string): Promise<URL> {
  let url: URL
  try {
    url = new URL(raw)
  }
  catch {
    throw new WebFetchError(`"${raw}" is not a valid absolute URL. Include the https:// prefix.`)
  }
  if (url.protocol !== 'https:') {
    throw new WebFetchError('Only https:// URLs can be read.')
  }
  try {
    await assertSafeAiEndpoint(url.toString())
  }
  catch {
    // The underlying messages name AI endpoints and leak whether a host
    // resolved at all; neither is useful or safe to hand back to the model.
    throw new WebFetchError('That address is not a publicly reachable web page.')
  }
  return url
}

/** Read at most `MAX_RESPONSE_BYTES` from the body, then drop the connection. */
async function readCapped(response: Response): Promise<{ bytes: Uint8Array, truncated: boolean }> {
  const reader = response.body?.getReader()
  if (!reader) return { bytes: new Uint8Array(0), truncated: false }

  const chunks: Uint8Array[] = []
  let total = 0
  let truncated = false
  try {
    while (total < MAX_RESPONSE_BYTES) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue
      chunks.push(value)
      total += value.byteLength
    }
    truncated = total >= MAX_RESPONSE_BYTES
  }
  finally {
    await reader.cancel().catch(() => {})
  }

  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk.subarray(0, Math.min(chunk.byteLength, total - offset)), offset)
    offset += chunk.byteLength
    if (offset >= total) break
  }
  return { bytes, truncated }
}

/**
 * Strip markup down to the readable prose.
 *
 * Deliberately regex-based rather than a DOM parse: we want the visible text of
 * arbitrary, often malformed pages, and a real parser buys accuracy we do not
 * need at a dependency and CPU cost we would rather not take on a request
 * that already spent a network round trip.
 */
export function htmlToText(html: string): { title: string | null, text: string } {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)
  const title = titleMatch?.[1] ? decodeEntities(titleMatch[1]).trim().slice(0, 200) : null

  const text = html
    // Elements whose *content* is code or styling, not prose.
    .replace(/<(script|style|noscript|template|svg|canvas|iframe)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    // Keep block boundaries as line breaks so lists and headings stay legible.
    .replace(/<\/(p|div|section|article|h[1-6]|li|tr|blockquote|pre)\s*>/gi, '\n')
    .replace(/<(br|hr)\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')

  return { title, text: collapseWhitespace(decodeEntities(text)) }
}

function collapseWhitespace(value: string): string {
  return value
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  mdash: '—', ndash: '–', hellip: '…', laquo: '«', raquo: '»',
}

function decodeEntities(value: string): string {
  return value.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, body: string) => {
    if (body.startsWith('#')) {
      const code = body[1]?.toLowerCase() === 'x'
        ? Number.parseInt(body.slice(2), 16)
        : Number.parseInt(body.slice(1), 10)
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : match
    }
    return NAMED_ENTITIES[body.toLowerCase()] ?? match
  })
}

/**
 * Fetch one public page and return its readable text.
 *
 * @param rawUrl    URL as the model supplied it.
 * @param maxChars  Character budget for the returned text.
 */
export async function fetchPublicPage(rawUrl: string, maxChars: number): Promise<FetchedPage> {
  let url = await assertFetchableUrl(rawUrl)

  let response: Response | null = null
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const signal = AbortSignal.timeout(FETCH_TIMEOUT_MS)
    let hopResponse: Response
    try {
      hopResponse = await fetch(url, {
        signal,
        // Every hop is validated by hand below; letting fetch follow would skip
        // the private-range check on the destination.
        redirect: 'manual',
        headers: {
          // Identifying ourselves is both good manners and what lets a site
          // block us deliberately rather than by fingerprint.
          'User-Agent': 'ReqcoreAssistant/1.0 (+https://reqcore.com)',
          'Accept': 'text/html,application/xhtml+xml,text/plain;q=0.9,application/json;q=0.8,*/*;q=0.1',
          'Accept-Language': 'en,*;q=0.5',
        },
      })
    }
    catch (err) {
      if (err instanceof Error && err.name === 'TimeoutError') {
        throw new WebFetchError(`${url.origin} did not respond within 15 seconds.`)
      }
      throw new WebFetchError(`Could not reach ${url.origin}.`)
    }

    if (hopResponse.status >= 300 && hopResponse.status < 400) {
      const location = hopResponse.headers.get('location')
      hopResponse.body?.cancel().catch(() => {})
      if (!location) throw new WebFetchError(`${url.href} redirected without a destination.`)
      url = await assertFetchableUrl(new URL(location, url).toString())
      continue
    }

    response = hopResponse
    break
  }

  if (!response) throw new WebFetchError('Too many redirects.')

  if (!response.ok) {
    response.body?.cancel().catch(() => {})
    throw new WebFetchError(`${url.href} returned HTTP ${response.status}.`)
  }

  const contentType = (response.headers.get('content-type') ?? '').toLowerCase()
  const mime = contentType.split(';')[0]?.trim() ?? ''
  if (mime && !READABLE_CONTENT_TYPES.includes(mime)) {
    response.body?.cancel().catch(() => {})
    throw new WebFetchError(
      `${url.href} is ${mime}, which cannot be read as text. Only web pages, plain text, JSON and XML are supported.`,
    )
  }

  const { bytes, truncated: bytesTruncated } = await readCapped(response)
  const raw = new TextDecoder('utf-8', { fatal: false }).decode(bytes)

  const isMarkup = mime === 'text/html' || mime === 'application/xhtml+xml' || (!mime && /<html/i.test(raw))
  const { title, text } = isMarkup ? htmlToText(raw) : { title: null, text: collapseWhitespace(raw) }

  if (!text) {
    throw new WebFetchError(`${url.href} returned no readable text.`)
  }

  return {
    url: url.toString(),
    title,
    contentType: mime || 'text/plain',
    text: text.length > maxChars ? text.slice(0, maxChars) : text,
    truncated: bytesTruncated || text.length > maxChars,
  }
}
