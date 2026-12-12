/**
 * SSRF guard for organization SSO (OIDC) provider registration.
 *
 * An org admin chooses the issuer URL, and the server fetches
 * `<issuer>/.well-known/openid-configuration` from it. Every check here exists
 * because that URL — and the discovery document it returns — is
 * tenant-controlled input that steers a server-side request.
 *
 * Why this cannot rely on Better Auth's own private-host check: the SSO plugin
 * skips that check for any origin in `trustedOrigins`, and registration has to
 * put the issuer and the discovery document's endpoint origins there for the
 * duration of the call (see `withOidcEndpointOriginsTrusted` in auth.ts). So
 * anything this guard lets through is fetched with the plugin's own protection
 * switched off. In particular this guard must cover:
 *
 *   1. IP literals in every spelling the WHATWG URL parser produces, including
 *      bracketed IPv6 (`[::1]`) and IPv4-mapped IPv6 (`[::ffff:7f00:1]`).
 *      (Comparing `new URL().hostname` to the bare string "::1" never matches,
 *      because the parser keeps the brackets.)
 *   2. Hostnames whose DNS records point into private space (`localtest.me`,
 *      `127.0.0.1.nip.io`, or the tenant's own record).
 *   3. Redirects: a public issuer answering 302 → http://127.0.0.1/.
 *   4. The discovery document itself: a public issuer listing
 *      `token_endpoint: http://127.0.0.1:8080/` would otherwise get that origin
 *      trusted and later fetched.
 *
 * The address classification is shared with the custom-AI-endpoint guard
 * (`isPrivateOrReservedIp` in ./ai/safeEndpoint.ts) so there is one list of
 * forbidden ranges, not several drifting copies.
 *
 * Known residual: DNS is checked and then resolved again by the HTTP client, so
 * a record that changes between the two (DNS rebinding) is not caught here. The
 * Better Auth plugin has the same property. Network-level egress rules are the
 * control for that.
 */
import { lookup as dnsLookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { isPrivateOrReservedIp } from './ai/safeEndpoint'

/** Hostnames that name internal or metadata services without being IP literals. */
const BLOCKED_ISSUER_HOSTNAMES = new Set([
  'localhost',
  'metadata.google.internal', // GCP IMDS
  'metadata.internal',
  'metadata',
  'instance-data', // older cloud-init
])

/** Discovery-document fields whose URLs Better Auth fetches or trusts. */
export const OIDC_DISCOVERY_ENDPOINT_KEYS = [
  'authorization_endpoint',
  'token_endpoint',
  'userinfo_endpoint',
  'revocation_endpoint',
  'introspection_endpoint',
  'end_session_endpoint',
  'jwks_uri',
] as const

const DISCOVERY_TIMEOUT_MS = 10_000
/** Discovery documents are a few KB; anything far larger is not one. */
const MAX_DISCOVERY_BYTES = 512 * 1024

export class SsoIssuerBlockedError extends Error {
  constructor(message = 'Issuer URL must not target internal or private network addresses.') {
    super(message)
    this.name = 'SsoIssuerBlockedError'
  }
}

/**
 * The hostname as a comparable string: brackets stripped from IPv6 literals,
 * trailing root dot removed, lower-cased. `new URL()` has already canonicalised
 * IPv4 spellings (`2130706433`, `0x7f.1`, `0177.0.0.1` all become `127.0.0.1`)
 * and IPv4-mapped IPv6 (`[::ffff:127.0.0.1]` becomes `[::ffff:7f00:1]`).
 */
export function normalizeUrlHostname(hostname: string): string {
  return hostname.replace(/^\[|\]$/g, '').replace(/\.+$/, '').toLowerCase()
}

/**
 * Synchronous check on the URL as written. Returns true when it must not be
 * contacted: malformed, not http(s), carrying credentials, a blocked hostname,
 * or an IP literal in a private / loopback / link-local / reserved range.
 *
 * This does not resolve DNS; `assertSsoUrlResolvesPublic` does.
 */
export function isBlockedSsoIssuerUrl(urlString: string): boolean {
  let url: URL
  try {
    url = new URL(urlString)
  } catch {
    return true // malformed URL → block
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return true
  if (url.username || url.password) return true

  const hostname = normalizeUrlHostname(url.hostname)
  if (!hostname) return true
  if (BLOCKED_ISSUER_HOSTNAMES.has(hostname)) return true
  if (hostname.endsWith('.localhost')) return true // RFC 6761: always loopback

  if (isIP(hostname)) return isPrivateOrReservedIp(hostname)
  return false
}

type LookupFn = (
  hostname: string,
  options: { all: true, verbatim: true },
) => Promise<Array<{ address: string, family: number }>>

export interface SsoGuardDeps {
  /** DNS resolver; injectable for tests. */
  lookup?: LookupFn
  /** HTTP client; injectable for tests. */
  fetch?: typeof fetch
}

/**
 * Full check for a URL the server is about to contact: the synchronous URL
 * check, then every address the hostname resolves to must be public.
 * Throws `SsoIssuerBlockedError` otherwise (including when DNS fails, so an
 * unresolvable name cannot be used to skip the check).
 */
export async function assertSsoUrlResolvesPublic(
  urlString: string,
  deps: SsoGuardDeps = {},
): Promise<void> {
  if (isBlockedSsoIssuerUrl(urlString)) throw new SsoIssuerBlockedError()

  const hostname = normalizeUrlHostname(new URL(urlString).hostname)
  if (isIP(hostname)) return // literal already classified above

  const lookup = deps.lookup ?? (dnsLookup as unknown as LookupFn)
  let addresses: Array<{ address: string, family: number }>
  try {
    addresses = await lookup(hostname, { all: true, verbatim: true })
  } catch {
    throw new SsoIssuerBlockedError('Issuer hostname could not be resolved.')
  }
  if (addresses.length === 0 || addresses.some(entry => isPrivateOrReservedIp(entry.address))) {
    throw new SsoIssuerBlockedError()
  }
}

/** The discovery URL Better Auth derives from an issuer. */
export function oidcDiscoveryUrl(issuerUrl: string): string {
  return issuerUrl.replace(/\/+$/, '') + '/.well-known/openid-configuration'
}

async function readJsonWithLimit(response: Response): Promise<Record<string, unknown>> {
  const declared = Number(response.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > MAX_DISCOVERY_BYTES) {
    response.body?.cancel().catch(() => {})
    throw new Error('OIDC discovery document is too large.')
  }
  const reader = response.body?.getReader()
  if (!reader) throw new Error('OIDC discovery returned an empty response.')

  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > MAX_DISCOVERY_BYTES) {
      reader.cancel().catch(() => {})
      throw new Error('OIDC discovery document is too large.')
    }
    chunks.push(value)
  }
  const text = new TextDecoder().decode(Buffer.concat(chunks))
  const parsed: unknown = JSON.parse(text)
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('OIDC discovery document is not a JSON object.')
  }
  return parsed as Record<string, unknown>
}

/**
 * Fetch an issuer's discovery document safely and return the set of origins
 * (issuer + every listed endpoint) that registration needs to trust.
 *
 * - The issuer is checked, DNS included, before any request.
 * - Redirects are refused, not followed (a 3xx could point anywhere).
 * - Every endpoint URL in the document gets the same check. One private
 *   endpoint rejects the whole registration: trusting its origin would turn off
 *   Better Auth's own check for exactly that host.
 */
export async function discoverOidcEndpointOrigins(
  issuerUrl: string,
  deps: SsoGuardDeps = {},
): Promise<Set<string>> {
  await assertSsoUrlResolvesPublic(issuerUrl, deps)

  const doFetch = deps.fetch ?? fetch
  // Native fetch, not Nitro's typed $fetch: that one matches every call
  // against the whole internal route table, which tips into "type
  // instantiation is excessively deep" as the API grows.
  const response = await doFetch(oidcDiscoveryUrl(issuerUrl), {
    signal: AbortSignal.timeout(DISCOVERY_TIMEOUT_MS),
    headers: { Accept: 'application/json' },
    redirect: 'manual',
  })
  if ((response.status >= 300 && response.status < 400) || response.type === 'opaqueredirect') {
    response.body?.cancel().catch(() => {})
    throw new SsoIssuerBlockedError(
      'The OIDC discovery endpoint redirected. Use the final issuer URL instead of a redirecting one.',
    )
  }
  if (!response.ok) {
    response.body?.cancel().catch(() => {})
    throw new Error(`OIDC discovery failed (${response.status})`)
  }
  const doc = await readJsonWithLimit(response)

  const origins = new Set<string>([new URL(issuerUrl).origin])
  for (const key of OIDC_DISCOVERY_ENDPOINT_KEYS) {
    const value = doc[key]
    if (value === undefined || value === null || value === '') continue
    if (typeof value !== 'string') {
      throw new SsoIssuerBlockedError(`The discovery document's ${key} is not a URL.`)
    }
    try {
      await assertSsoUrlResolvesPublic(value, deps)
    } catch (err) {
      if (err instanceof SsoIssuerBlockedError) {
        throw new SsoIssuerBlockedError(
          `The discovery document's ${key} points to an internal or private network address.`,
        )
      }
      throw err
    }
    origins.add(new URL(value).origin)
  }
  return origins
}
