import { randomBytes } from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import { careerDomain, careerPage, job, organization } from '../../database/schema'
import { appBaseUrl } from '../appUrl'
import { careerDomainProviderAvailability, careerDomainProviderOfKind } from './provider'
import type { CareerDomainUnavailableReason } from './provider'
import { probeCareerDomain } from './probe'
import { CareerDomainProviderError } from './types'
import type { ProviderCheckResult } from './types'
import {
  normalizeHostname,
  validateHostname,
  CAREER_DOMAIN_FAILURES_BEFORE_ERROR,
  CAREER_DOMAIN_MIN_CHECK_INTERVAL_MS,
} from '../../../shared/career-domain'
import type { CareerDomainIssue, CareerDomainState, CareerDomainStatus } from '../../../shared/career-domain'

export type { CareerDomainUnavailableReason }

/**
 * The lifecycle of an org's career-site domain: connect, check, disconnect,
 * plus the cached host lookups the request middleware runs on every hit.
 * The URL model and status semantics are documented in shared/career-domain.ts.
 */

type CareerDomainRow = typeof careerDomain.$inferSelect

/** What the request middleware attaches to a request on a connected domain. */
export interface CareerDomainRequestContext {
  hostname: string
  organizationId: string
  /** Canonical career-page slug: the custom slug if set, else the org slug. */
  slug: string
}

declare module 'h3' {
  interface H3EventContext {
    careerDomain?: CareerDomainRequestContext
  }
}

/** Everything the middleware needs to route a request on a connected domain. */
export interface CareerHostContext extends CareerDomainRequestContext {
  status: CareerDomainStatus
  /** Every slug that resolves this org's career page on the app host. */
  careerSlugs: string[]
}

// ─────────────────────────────────────────────
// Instance identity
// ─────────────────────────────────────────────

/** This instance's own hostname (`app.reqcore.com`, `localhost`, …), or null if unknown. */
export function appHostname(): string | null {
  try {
    return new URL(appBaseUrl()).hostname.toLowerCase()
  }
  catch {
    return null
  }
}

/** Whether `host` (no port) is this instance's own address rather than a customer domain. */
export function isAppHost(host: string): boolean {
  if (host === 'localhost' || host === '127.0.0.1' || host === '[::1]') return true
  const own = appHostname()
  if (own && host === own) return true
  const railway = env.RAILWAY_PUBLIC_DOMAIN?.trim().toLowerCase().replace(/^https?:\/\//, '')
  return !!railway && host === railway
}

/** Hostnames an org may not connect: ours, and the families ours live in. */
export function reservedCareerHosts(): string[] {
  return [
    appHostname(),
    env.RAILWAY_PUBLIC_DOMAIN,
    'reqcore.com',
    'railway.app',
    'localhost',
  ].filter((h): h is string => !!h)
}

// ─────────────────────────────────────────────
// Small in-process cache for the request path
// ─────────────────────────────────────────────

const CACHE_TTL_MS = 60_000
const cache = new Map<string, { value: unknown, expires: number }>()

async function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key)
  if (hit && hit.expires > Date.now()) return hit.value as T
  const value = await load()
  cache.set(key, { value, expires: Date.now() + CACHE_TTL_MS })
  return value
}

/** Drop every cached lookup. Called after any write; other instances catch up within the TTL. */
export function invalidateCareerDomainCache(): void {
  cache.clear()
}

// ─────────────────────────────────────────────
// State
// ─────────────────────────────────────────────

function parseIssue(text: string | null): CareerDomainIssue | null {
  if (!text) return null
  try {
    const parsed = JSON.parse(text) as CareerDomainIssue
    return parsed && typeof parsed.code === 'string' ? parsed : null
  }
  catch {
    return null
  }
}

export function toCareerDomainState(row: CareerDomainRow): CareerDomainState {
  return {
    hostname: row.hostname,
    status: row.status,
    provider: row.provider,
    records: row.dnsRecords,
    tls: row.tlsState,
    dnsOk: row.dnsOk,
    lastError: parseIssue(row.lastError),
    lastCheckedAt: row.lastCheckedAt?.toISOString() ?? null,
    verifiedAt: row.verifiedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    url: `https://${row.hostname}`,
  }
}

export async function getCareerDomainForOrg(orgId: string): Promise<CareerDomainState | null> {
  const row = await db.query.careerDomain.findFirst({ where: eq(careerDomain.organizationId, orgId) })
  return row ? toCareerDomainState(row) : null
}

// ─────────────────────────────────────────────
// Connect / disconnect
// ─────────────────────────────────────────────

/**
 * Register `rawHostname` for the org: validate, register with the provider,
 * store as `pending` with the records the org has to create. Throws H3
 * errors with a `data.code` the settings UI turns into copy.
 */
export async function connectCareerDomain(orgId: string, rawHostname: string): Promise<CareerDomainState> {
  const availability = careerDomainProviderAvailability()
  if (!availability.provider) {
    throw createError({
      statusCode: 503,
      statusMessage: 'Custom domains are not available on this instance.',
      data: { code: 'CAREER_DOMAIN_UNAVAILABLE', reason: availability.reason },
    })
  }
  const provider = availability.provider

  const hostname = normalizeHostname(rawHostname)
  const validity = validateHostname(hostname, { reservedHosts: reservedCareerHosts() })
  if (!validity.ok) {
    throw createError({
      statusCode: 400,
      statusMessage: 'That is not a hostname we can use.',
      data: { code: 'INVALID_HOSTNAME', problem: validity.problem },
    })
  }

  const [existingForOrg, takenBy] = await Promise.all([
    db.query.careerDomain.findFirst({ where: eq(careerDomain.organizationId, orgId), columns: { id: true } }),
    db.query.careerDomain.findFirst({ where: eq(careerDomain.hostname, hostname), columns: { organizationId: true } }),
  ])
  if (existingForOrg) {
    throw createError({ statusCode: 409, statusMessage: 'Disconnect the current domain before connecting another.', data: { code: 'ALREADY_CONNECTED' } })
  }
  if (takenBy) {
    throw createError({ statusCode: 409, statusMessage: 'That domain is connected to another workspace.', data: { code: 'HOSTNAME_TAKEN' } })
  }

  const verificationToken = randomBytes(16).toString('hex')

  let registration
  try {
    registration = await provider.register(hostname, verificationToken)
  }
  catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    logError('career_domain.register_failed', { organization_id: orgId, hostname, provider: provider.kind, error_message: message })
    throw createError({
      statusCode: err instanceof CareerDomainProviderError && !err.retryable ? 422 : 502,
      statusMessage: message,
      data: { code: 'PROVIDER_REJECTED' },
    })
  }

  let row: CareerDomainRow | undefined
  try {
    ;[row] = await db
      .insert(careerDomain)
      .values({
        organizationId: orgId,
        hostname,
        status: 'pending',
        provider: provider.kind,
        providerDomainId: registration.providerDomainId,
        verificationToken,
        dnsRecords: registration.records,
      })
      .returning()
  }
  catch (err) {
    // Lost a race on one of the unique indexes: don't leave the hostname
    // registered on the service for nobody.
    await provider.remove({ hostname, providerDomainId: registration.providerDomainId, verificationToken }).catch(() => {})
    throw err
  }
  if (!row) throw createError({ statusCode: 500, statusMessage: 'Could not save the domain.' })

  invalidateCareerDomainCache()
  logInfo('career_domain.connected', { organization_id: orgId, hostname, provider: provider.kind })
  return toCareerDomainState(row)
}

/** Remove the org's domain at the provider and here. No-op without one. */
export async function disconnectCareerDomain(orgId: string): Promise<boolean> {
  const row = await db.query.careerDomain.findFirst({ where: eq(careerDomain.organizationId, orgId) })
  if (!row) return false

  const provider = careerDomainProviderOfKind(row.provider)
  if (provider) {
    await provider.remove(row)
  }
  else {
    // The instance no longer runs the provider this domain was registered
    // with (e.g. the Railway token was removed). The row can still go; the
    // operator is told so they can clean up on the provider side.
    logWarn('career_domain.provider_missing_on_disconnect', { organization_id: orgId, hostname: row.hostname, provider: row.provider })
  }

  await db.delete(careerDomain).where(eq(careerDomain.id, row.id))
  invalidateCareerDomainCache()
  logInfo('career_domain.disconnected', { organization_id: orgId, hostname: row.hostname })
  return true
}

// ─────────────────────────────────────────────
// Checks
// ─────────────────────────────────────────────

export interface CheckOutcome {
  state: CareerDomainState
  /** `pending`/`error` → `active` on this check. */
  activated: boolean
  /** `active` → `error` on this check. */
  degraded: boolean
}

/**
 * One verification pass: ask the provider (and DNS) where the records stand,
 * then — if DNS is right and TLS is not known to have failed — prove the
 * route by calling ourselves on the domain. Persists the result and moves
 * the status per the lifecycle in shared/career-domain.ts.
 */
export async function performCareerDomainCheck(row: CareerDomainRow): Promise<CheckOutcome> {
  const provider = careerDomainProviderOfKind(row.provider)

  let result: ProviderCheckResult
  if (!provider) {
    result = {
      records: row.dnsRecords,
      dnsOk: false,
      tls: row.tlsState,
      message: { code: 'provider_error', detail: `This instance no longer has the "${row.provider}" domain provider configured.` },
    }
  }
  else {
    try {
      result = await provider.check(row)
    }
    catch (err) {
      const detail = err instanceof Error ? err.message : String(err)
      logWarn('career_domain.check_provider_failed', { organization_id: row.organizationId, hostname: row.hostname, error_message: detail })
      result = { records: row.dnsRecords, dnsOk: row.dnsOk, tls: row.tlsState, message: { code: 'provider_error', detail } }
    }
  }

  let verified = false
  let issue: CareerDomainIssue | null = result.message
  if (result.dnsOk && result.tls !== 'failed') {
    if (env.OFFLINE_MODE) {
      // No outbound connections, not even to ourselves through the customer's
      // proxy. DNS is the best evidence available.
      verified = true
      issue = null
    }
    else {
      const probe = await probeCareerDomain(row.hostname)
      if (probe.ok) {
        verified = true
        issue = null
      }
      else if (result.tls === 'issuing') {
        // Expected to fail until the certificate lands; say that, not "unreachable".
        issue = { code: 'tls_issuing' }
      }
      else {
        issue = probe.issue
      }
    }
  }

  const now = new Date()
  let status: CareerDomainStatus = row.status
  let consecutiveFailures = row.consecutiveFailures
  if (verified) {
    status = 'active'
    consecutiveFailures = 0
  }
  else if (row.status === 'active') {
    consecutiveFailures += 1
    if (consecutiveFailures >= CAREER_DOMAIN_FAILURES_BEFORE_ERROR) status = 'error'
  }

  const [updated] = await db
    .update(careerDomain)
    .set({
      status,
      dnsRecords: result.records.length ? result.records : row.dnsRecords,
      dnsOk: result.dnsOk,
      tlsState: verified && result.tls === 'unknown' ? 'valid' : result.tls,
      lastError: issue ? JSON.stringify(issue) : null,
      lastCheckedAt: now,
      verifiedAt: verified ? (row.verifiedAt ?? now) : row.verifiedAt,
      consecutiveFailures,
      updatedAt: now,
    })
    .where(eq(careerDomain.id, row.id))
    .returning()

  const activated = status === 'active' && row.status !== 'active'
  const degraded = status === 'error' && row.status === 'active'
  if (activated) {
    logInfo('career_domain.activated', { organization_id: row.organizationId, hostname: row.hostname })
  }
  if (degraded) {
    logWarn('career_domain.degraded', { organization_id: row.organizationId, hostname: row.hostname, issue: issue?.code })
  }
  if (activated || degraded) invalidateCareerDomainCache()

  return { state: toCareerDomainState(updated ?? row), activated, degraded }
}

/**
 * Check the org's domain now. Without `force`, a check younger than
 * CAREER_DOMAIN_MIN_CHECK_INTERVAL_MS is returned as is, so a button held
 * down cannot hammer the provider.
 */
export async function checkCareerDomainForOrg(orgId: string, options: { force?: boolean } = {}): Promise<CareerDomainState | null> {
  const row = await db.query.careerDomain.findFirst({ where: eq(careerDomain.organizationId, orgId) })
  if (!row) return null
  const recent = row.lastCheckedAt && Date.now() - row.lastCheckedAt.getTime() < CAREER_DOMAIN_MIN_CHECK_INTERVAL_MS
  if (recent && !options.force) return toCareerDomainState(row)
  return (await performCareerDomainCheck(row)).state
}

/** The scheduled sweep: every domain, a few at a time. */
export async function runCareerDomainChecks(): Promise<{ checked: number, activated: number, degraded: number }> {
  const rows = await db.query.careerDomain.findMany()
  const summary = { checked: 0, activated: 0, degraded: 0 }
  const CONCURRENCY = 4
  for (let i = 0; i < rows.length; i += CONCURRENCY) {
    const outcomes = await Promise.all(rows.slice(i, i + CONCURRENCY).map(async (row) => {
      try {
        return await performCareerDomainCheck(row)
      }
      catch (err) {
        logError('career_domain.check_failed', {
          organization_id: row.organizationId,
          hostname: row.hostname,
          error_message: err instanceof Error ? err.message : String(err),
        })
        return null
      }
    }))
    for (const outcome of outcomes) {
      if (!outcome) continue
      summary.checked += 1
      if (outcome.activated) summary.activated += 1
      if (outcome.degraded) summary.degraded += 1
    }
  }
  return summary
}

// ─────────────────────────────────────────────
// Request-path lookups (cached)
// ─────────────────────────────────────────────

/** The org behind a connected hostname, or null when it is not one. */
export async function lookupCareerDomainByHost(host: string): Promise<CareerHostContext | null> {
  return cached(`host:${host}`, async () => {
    const row = await db.query.careerDomain.findFirst({
      where: eq(careerDomain.hostname, host),
      columns: { hostname: true, organizationId: true, status: true },
    })
    if (!row) return null
    const [org, page] = await Promise.all([
      db.query.organization.findFirst({ where: eq(organization.id, row.organizationId), columns: { slug: true } }),
      db.query.careerPage.findFirst({ where: eq(careerPage.organizationId, row.organizationId), columns: { slug: true } }),
    ])
    if (!org) return null
    const careerSlugs = [page?.slug, org.slug].filter((s): s is string => !!s)
    return {
      hostname: row.hostname,
      organizationId: row.organizationId,
      status: row.status,
      slug: page?.slug ?? org.slug,
      careerSlugs,
    }
  })
}

async function activeHostnameForOrg(orgId: string): Promise<string | null> {
  const row = await db.query.careerDomain.findFirst({
    where: and(eq(careerDomain.organizationId, orgId), eq(careerDomain.status, 'active')),
    columns: { hostname: true },
  })
  return row?.hostname ?? null
}

/** The active domain serving the career page that `/career/:slug` resolves to, or null. */
export async function activeCareerDomainForCareerSlug(slug: string): Promise<string | null> {
  return cached(`career:${slug}`, async () => {
    const page = await db.query.careerPage.findFirst({ where: eq(careerPage.slug, slug), columns: { organizationId: true } })
    let orgId = page?.organizationId
    if (!orgId) {
      const org = await db.query.organization.findFirst({ where: eq(organization.slug, slug), columns: { id: true } })
      orgId = org?.id
    }
    return orgId ? activeHostnameForOrg(orgId) : null
  })
}

/** The organization a public job slug belongs to, or null. */
export async function jobOrganizationIdBySlug(slug: string): Promise<string | null> {
  return cached(`joborg:${slug}`, async () => {
    const row = await db.query.job.findFirst({ where: eq(job.slug, slug), columns: { organizationId: true } })
    return row?.organizationId ?? null
  })
}

/** The active domain of the org that owns job `slug`, or null. */
export async function activeCareerDomainForJobSlug(slug: string): Promise<string | null> {
  return cached(`job:${slug}`, async () => {
    const orgId = await jobOrganizationIdBySlug(slug)
    return orgId ? activeHostnameForOrg(orgId) : null
  })
}

/** Active hostnames by organization id — for the sitemap, which must not list pages that redirect away. */
export async function activeCareerDomainsByOrg(): Promise<Map<string, string>> {
  const rows = await db.query.careerDomain.findMany({
    where: eq(careerDomain.status, 'active'),
    columns: { organizationId: true, hostname: true },
  })
  return new Map(rows.map((r) => [r.organizationId, r.hostname]))
}
