/**
 * Custom domains for the career site — the parts that are pure logic and run
 * on both sides: hostname normalisation and validation, the shape of the DNS
 * instructions shown to the org, and the request/route classification the
 * server middleware and the client router both need.
 *
 * The lifecycle lives in server/utils/careerDomain/; the management endpoints
 * and settings UI in ee/. Everything here is side-effect free and unit tested
 * (tests/unit/career-domain.test.ts).
 *
 * URL model. On a connected domain the org's career site *is* the site:
 *
 *   https://jobs.example.com/               → the career page
 *   https://jobs.example.com/team/:handle   → a colleague's profile
 *   https://jobs.example.com/jobs/:slug     → a job page (and /apply, /privacy…)
 *
 * Job paths are unchanged from the app host on purpose: every apply link,
 * feed entry and confirmation page keeps working unmodified, and only the
 * career-page links (/career/:slug → /) need to know where they are.
 */

// ─────────────────────────────────────────────
// Status model
// ─────────────────────────────────────────────

/**
 * `pending`  — registered, waiting for the org's DNS (and, on the hosted
 *              product, the TLS certificate). Served if a request arrives,
 *              but the app host does not redirect to it yet.
 * `active`   — verified end to end: DNS points here, TLS works, and this
 *              instance answered on the domain. The app host redirects the
 *              org's career and job pages here.
 * `error`    — was active and has now failed several consecutive checks
 *              (DNS removed, certificate expired, proxy down). Still served
 *              if reachable, but the app host stops redirecting so the org's
 *              links never lead to a dead domain. Recovers to `active` by
 *              itself on the next successful check.
 */
export type CareerDomainStatus = 'pending' | 'active' | 'error'

export const CAREER_DOMAIN_STATUSES: readonly CareerDomainStatus[] = ['pending', 'active', 'error']

/** Consecutive failed checks before an active domain is marked `error`. */
export const CAREER_DOMAIN_FAILURES_BEFORE_ERROR = 3

/** Minimum gap between two checks of the same domain triggered by the UI. */
export const CAREER_DOMAIN_MIN_CHECK_INTERVAL_MS = 10_000

/** Host label of the ownership TXT record the manual provider asks for. */
export const CAREER_DOMAIN_TXT_LABEL = '_reqcore-verify'

/** Public path this instance answers on when the domain check probes it. */
export const CAREER_DOMAIN_PING_PATH = '/api/public/career-domain/ping'

export type CareerDomainProviderKind = 'railway' | 'manual'

export type DnsRecordType = 'CNAME' | 'TXT' | 'A'

/** One DNS record the org has to create, with what we last saw for it. */
export interface CareerDnsRecord {
  type: DnsRecordType
  /** Fully qualified name, e.g. `jobs.example.com` or `_reqcore-verify.jobs.example.com`. */
  name: string
  /** What the record must contain. */
  value: string
  /** What the last check found — `unknown` before the first check. */
  status: 'ok' | 'missing' | 'unknown'
}

/** How far along TLS is, in provider-neutral terms. */
export type CareerDomainTlsState = 'valid' | 'issuing' | 'failed' | 'unknown'

/**
 * Why the last check did not verify. A code the UI translates, plus an
 * optional provider/system detail shown verbatim underneath.
 */
export type CareerDomainIssueCode =
  | 'dns_pending' // one or more DNS records not found yet
  | 'tls_issuing' // DNS is right; the certificate is on its way
  | 'tls_failed' // the provider could not issue a certificate
  | 'unreachable' // https://host did not answer (DNS/TLS/proxy)
  | 'wrong_instance' // https://host answered, but it was not us
  | 'provider_error' // the provider API failed or refused

export interface CareerDomainIssue {
  code: CareerDomainIssueCode
  detail?: string
}

/** What the org sees. */
export interface CareerDomainState {
  hostname: string
  status: CareerDomainStatus
  provider: CareerDomainProviderKind
  records: CareerDnsRecord[]
  tls: CareerDomainTlsState
  /** True once DNS is right; TLS/probe may still be outstanding. */
  dnsOk: boolean
  /** Why the last check did not verify, if it did not. */
  lastError: CareerDomainIssue | null
  lastCheckedAt: string | null
  verifiedAt: string | null
  createdAt: string
  /** Where the site is served once active. */
  url: string
}

// ─────────────────────────────────────────────
// Hostname handling
// ─────────────────────────────────────────────

export type HostnameProblem =
  | 'empty'
  | 'invalid'
  | 'ip_address'
  | 'too_long'
  | 'needs_subdomain'
  | 'reserved'

/**
 * Turn whatever was pasted into a bare, lowercase, ASCII hostname:
 * `https://Jobs.Example.com/careers?x` → `jobs.example.com`. Internationalised
 * names come out as punycode, which is what DNS and the provider want. Returns
 * an empty string when nothing hostname-like is left.
 */
export function normalizeHostname(input: string): string {
  let value = (input ?? '').trim().toLowerCase()
  if (!value) return ''
  value = value.replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
  value = value.split(/[/?#]/)[0] ?? ''
  value = value.replace(/^[^@]*@/, '')
  value = value.replace(/:\d+$/, '')
  value = value.replace(/\.+$/, '')
  if (!value) return ''
  try {
    // `URL` applies IDNA/punycode and rejects the worst garbage for us.
    return new URL(`http://${value}`).hostname.replace(/\.+$/, '')
  }
  catch {
    return value
  }
}

const HOSTNAME_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/
const IPV4_RE = /^\d{1,3}(?:\.\d{1,3}){3}$/

/**
 * Whether `hostname` is something we can serve a career site on.
 *
 * `reservedHosts` are hostnames the org must not take over: this instance's
 * own host and, on the hosted product, the reqcore.com and railway.app
 * families. Anything equal to or under one of them is refused.
 */
export function validateHostname(
  hostname: string,
  options: { reservedHosts?: readonly string[] } = {},
): { ok: true } | { ok: false, problem: HostnameProblem } {
  if (!hostname) return { ok: false, problem: 'empty' }
  if (hostname.length > 253) return { ok: false, problem: 'too_long' }
  if (IPV4_RE.test(hostname) || hostname.includes(':') || hostname.startsWith('[')) {
    return { ok: false, problem: 'ip_address' }
  }

  const labels = hostname.split('.')
  if (labels.some((label) => !HOSTNAME_LABEL_RE.test(label))) return { ok: false, problem: 'invalid' }
  if (labels.length < 2) return { ok: false, problem: 'needs_subdomain' }
  const tld = labels[labels.length - 1]!
  // Punycode TLDs (`xn--…`) are letters plus digits; everything else is letters only.
  if (!/^(?:xn--[a-z0-9-]+|[a-z]{2,})$/.test(tld)) return { ok: false, problem: 'invalid' }

  for (const reserved of options.reservedHosts ?? []) {
    const r = normalizeHostname(reserved)
    if (!r) continue
    if (hostname === r || hostname.endsWith(`.${r}`)) return { ok: false, problem: 'reserved' }
  }

  return { ok: true }
}

/**
 * An apex domain (`example.com`) cannot carry a CNAME at most DNS hosts, so
 * the recommended shape is a subdomain. Informational: apexes are allowed
 * because some hosts flatten CNAMEs, and the check tells the truth either way.
 */
export function isApexDomain(hostname: string): boolean {
  const labels = hostname.split('.').filter(Boolean)
  if (labels.length !== 2) return false
  return true
}

// ─────────────────────────────────────────────
// Request classification on a connected domain
// ─────────────────────────────────────────────

/** Two-letter locale prefix, as @nuxtjs/i18n's `prefix_except_default` emits. */
const LOCALE_PREFIX_RE = /^\/([a-z]{2})(?=\/|$)/

/** Split `/nb/jobs/x` into `{ prefix: '/nb', rest: '/jobs/x' }`. */
export function splitLocalePrefix(pathname: string): { prefix: string, rest: string } {
  const m = LOCALE_PREFIX_RE.exec(pathname)
  if (!m) return { prefix: '', rest: pathname }
  const rest = pathname.slice(m[0].length)
  return { prefix: m[0], rest: rest || '/' }
}

const STATIC_PATH_RE = /^\/(?:_nuxt|__nuxt|_ipx|ingest)(?:\/|$)/
const STATIC_FILE_RE = /\.(?:js|mjs|css|map|png|jpe?g|gif|svg|ico|webp|avif|woff2?|ttf|eot|json|xml|txt|webmanifest|pdf)$/i

/** API prefixes a candidate-facing page legitimately calls. */
const PUBLIC_API_PREFIXES = ['/api/public/', '/api/auth/', '/api/health', '/api/ready', '/api/_']

export type CareerHostDecision =
  /** Let the request through untouched (assets, allowed API, i18n redirects…). */
  | { kind: 'pass' }
  /** A career-site page this domain owns. `indexable` = default locale. */
  | { kind: 'page', page: 'home' | 'team', indexable: boolean }
  /** A job page; the caller confirms the job belongs to this org. */
  | { kind: 'job', slug: string }
  /** Redirect within the domain (e.g. the app-host career URL → `/`). */
  | { kind: 'redirect', to: string }
  /** Not part of the career site: send to the app host, same path. */
  | { kind: 'app' }
  /** An API route the career site never calls. */
  | { kind: 'forbidden' }

/**
 * What to do with `pathname` on a connected domain. `careerSlugs` are the
 * slugs that resolve this org's career page on the app host (custom slug and
 * org slug), so an app-host style URL pasted onto the domain lands on `/`.
 */
export function classifyCareerHostPath(
  pathname: string,
  ctx: { careerSlugs: readonly string[] },
): CareerHostDecision {
  if (STATIC_PATH_RE.test(pathname) || STATIC_FILE_RE.test(pathname)) return { kind: 'pass' }

  if (pathname.startsWith('/api/')) {
    if (PUBLIC_API_PREFIXES.some((p) => pathname.startsWith(p))) return { kind: 'pass' }
    return { kind: 'forbidden' }
  }

  const { prefix, rest } = splitLocalePrefix(pathname)
  const indexable = prefix === ''

  if (rest === '/') return { kind: 'page', page: 'home', indexable }
  if (/^\/team\/[^/]+\/?$/.test(rest)) return { kind: 'page', page: 'team', indexable }

  if (rest === '/jobs' || rest === '/jobs/') return { kind: 'redirect', to: `${prefix}/` }
  const job = /^\/jobs\/([^/]+)(?:\/|$)/.exec(rest)
  if (job) return { kind: 'job', slug: decodeURIComponent(job[1]!) }

  const career = /^\/career\/([^/]+)(\/.*)?$/.exec(rest)
  if (career) {
    const slug = decodeURIComponent(career[1]!)
    if (ctx.careerSlugs.includes(slug)) {
      const remainder = career[2] && career[2] !== '/' ? career[2] : '/'
      return { kind: 'redirect', to: `${prefix}${remainder}` }
    }
    return { kind: 'app' }
  }

  return { kind: 'app' }
}

// ─────────────────────────────────────────────
// Request classification on the app host
// ─────────────────────────────────────────────

export type AppHostCareerTarget =
  | { kind: 'career', slug: string, path: string }
  | { kind: 'job', slug: string, path: string }

/**
 * If `pathname` on the app host is one of an org's career-site pages, say
 * which org-scoped thing it is and where the same page lives on a connected
 * domain (`/career/:slug/team/x` → `/team/x`; job paths stay put). Null for
 * everything else — including the jobs board at `/jobs`.
 */
export function appHostCareerTarget(pathname: string): AppHostCareerTarget | null {
  const { prefix, rest } = splitLocalePrefix(pathname)

  const career = /^\/career\/([^/]+)(\/.*)?$/.exec(rest)
  if (career) {
    const remainder = career[2] && career[2] !== '/' ? career[2] : '/'
    // Only the pages: the media and asset endpoints live under /api.
    if (remainder !== '/' && !/^\/team\/[^/]+\/?$/.test(remainder)) return null
    return { kind: 'career', slug: decodeURIComponent(career[1]!), path: `${prefix}${remainder}` }
  }

  const job = /^\/jobs\/([^/]+)(?:\/.*)?$/.exec(rest)
  if (job) return { kind: 'job', slug: decodeURIComponent(job[1]!), path: pathname }

  return null
}

// ─────────────────────────────────────────────
// Client route table on a connected domain
// ─────────────────────────────────────────────

/** The subset of a vue-router record this transform touches. */
export interface RouteLike {
  path: string
  name?: unknown
  children?: RouteLike[]
}

const CAREER_ROUTE_RE = /^(\/[a-z]{2})?\/career\/:slug(?:\(\))?(\/.*)?$/
const JOBS_ROUTE_RE = /^(\/[a-z]{2})?\/jobs(?:\/|$)/

/**
 * The route table for a connected domain: the career routes moved to the
 * root (`/career/:slug` → `/`, `/career/:slug/team/:handle` → `/team/:handle`,
 * per locale) plus the job routes untouched. Route *names* are preserved, so
 * `localePath` and `switchLocalePath` keep resolving through them; the
 * `slug` param simply no longer exists and the pages fall back to the
 * domain's slug (see useCareerDomain).
 *
 * Every other route is dropped. The dashboard and marketing pages are not
 * this site, and the server already sends those paths back to the app host;
 * leaving them out of the client router means a stray in-app link cannot
 * render the dashboard shell under a customer's domain either.
 */
export function buildCareerDomainRoutes<T extends RouteLike>(routes: readonly T[]): T[] {
  const out: T[] = []
  for (const route of routes) {
    const career = CAREER_ROUTE_RE.exec(route.path)
    if (career) {
      const prefix = career[1] ?? ''
      const remainder = career[2] ?? ''
      const path = `${prefix}${remainder}` || '/'
      out.push({ ...route, path })
      continue
    }
    if (JOBS_ROUTE_RE.test(route.path)) out.push(route)
  }
  return out
}
