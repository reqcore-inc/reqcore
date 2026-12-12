import { describe, expect, it } from 'vitest'
import {
  appHostCareerTarget,
  buildCareerDomainRoutes,
  classifyCareerHostPath,
  isApexDomain,
  normalizeHostname,
  splitLocalePrefix,
  validateHostname,
} from '~~/shared/career-domain'
import { mapRailwayStatus, railwayTlsState } from '~~/server/utils/careerDomain/railway'
import { applicableCookieDomain } from '~/utils/cookieDomain'

describe('normalizeHostname', () => {
  it('strips scheme, path, query, port and trailing dots, and lowercases', () => {
    expect(normalizeHostname('  HTTPS://Jobs.Example.com:443/careers?x=1#top ')).toBe('jobs.example.com')
    expect(normalizeHostname('jobs.example.com.')).toBe('jobs.example.com')
    expect(normalizeHostname('user@jobs.example.com')).toBe('jobs.example.com')
  })

  it('converts internationalised names to punycode', () => {
    expect(normalizeHostname('jobb.blåbær.no')).toBe('jobb.xn--blbr-roah.no')
  })

  it('returns an empty string for nothing', () => {
    expect(normalizeHostname('')).toBe('')
    expect(normalizeHostname('https://')).toBe('')
  })
})

describe('validateHostname', () => {
  it('accepts an ordinary subdomain', () => {
    expect(validateHostname('jobs.example.com')).toEqual({ ok: true })
    expect(validateHostname('jobb.xn--blbr-roah.no')).toEqual({ ok: true })
  })

  it('refuses IPs, single labels, bad labels and numeric TLDs', () => {
    expect(validateHostname('10.0.0.1')).toEqual({ ok: false, problem: 'ip_address' })
    expect(validateHostname('localhost')).toEqual({ ok: false, problem: 'needs_subdomain' })
    expect(validateHostname('-jobs.example.com')).toEqual({ ok: false, problem: 'invalid' })
    expect(validateHostname('jobs.example.123')).toEqual({ ok: false, problem: 'invalid' })
    expect(validateHostname('jobs_x.example.com')).toEqual({ ok: false, problem: 'invalid' })
    expect(validateHostname('')).toEqual({ ok: false, problem: 'empty' })
    expect(validateHostname(`${'a'.repeat(60)}.${'b'.repeat(60)}.${'c'.repeat(60)}.${'d'.repeat(60)}.example.com`))
      .toEqual({ ok: false, problem: 'too_long' })
  })

  it('refuses our own hosts and anything under them', () => {
    const reservedHosts = ['app.reqcore.com', 'reqcore.com', 'railway.app']
    expect(validateHostname('app.reqcore.com', { reservedHosts })).toEqual({ ok: false, problem: 'reserved' })
    expect(validateHostname('careers.reqcore.com', { reservedHosts })).toEqual({ ok: false, problem: 'reserved' })
    expect(validateHostname('foo.up.railway.app', { reservedHosts })).toEqual({ ok: false, problem: 'reserved' })
    expect(validateHostname('reqcore.company.com', { reservedHosts })).toEqual({ ok: true })
  })

  it('knows an apex from a subdomain', () => {
    expect(isApexDomain('example.com')).toBe(true)
    expect(isApexDomain('jobs.example.com')).toBe(false)
  })
})

describe('splitLocalePrefix', () => {
  it('separates a two-letter locale prefix', () => {
    expect(splitLocalePrefix('/nb/jobs/x')).toEqual({ prefix: '/nb', rest: '/jobs/x' })
    expect(splitLocalePrefix('/nb')).toEqual({ prefix: '/nb', rest: '/' })
    expect(splitLocalePrefix('/jobs/x')).toEqual({ prefix: '', rest: '/jobs/x' })
    expect(splitLocalePrefix('/')).toEqual({ prefix: '', rest: '/' })
  })
})

describe('classifyCareerHostPath', () => {
  const ctx = { careerSlugs: ['acme-careers', 'acme'] }

  it('serves the career pages and marks the default locale indexable', () => {
    expect(classifyCareerHostPath('/', ctx)).toEqual({ kind: 'page', page: 'home', indexable: true })
    expect(classifyCareerHostPath('/nb', ctx)).toEqual({ kind: 'page', page: 'home', indexable: false })
    expect(classifyCareerHostPath('/team/kari', ctx)).toEqual({ kind: 'page', page: 'team', indexable: true })
    expect(classifyCareerHostPath('/nb/team/kari/', ctx)).toEqual({ kind: 'page', page: 'team', indexable: false })
  })

  it('hands job pages to the caller for an ownership check', () => {
    expect(classifyCareerHostPath('/jobs/senior-dev', ctx)).toEqual({ kind: 'job', slug: 'senior-dev' })
    expect(classifyCareerHostPath('/nb/jobs/senior-dev/apply', ctx)).toEqual({ kind: 'job', slug: 'senior-dev' })
  })

  it('sends the jobs board to the career page', () => {
    expect(classifyCareerHostPath('/jobs', ctx)).toEqual({ kind: 'redirect', to: '/' })
    expect(classifyCareerHostPath('/nb/jobs/', ctx)).toEqual({ kind: 'redirect', to: '/nb/' })
  })

  it('collapses the app-host career URL of this org to the root', () => {
    expect(classifyCareerHostPath('/career/acme', ctx)).toEqual({ kind: 'redirect', to: '/' })
    expect(classifyCareerHostPath('/career/acme-careers/team/kari', ctx)).toEqual({ kind: 'redirect', to: '/team/kari' })
    expect(classifyCareerHostPath('/nb/career/acme/', ctx)).toEqual({ kind: 'redirect', to: '/nb/' })
  })

  it('sends another org career page and the app itself to the app host', () => {
    expect(classifyCareerHostPath('/career/other-org', ctx)).toEqual({ kind: 'app' })
    expect(classifyCareerHostPath('/dashboard', ctx)).toEqual({ kind: 'app' })
    expect(classifyCareerHostPath('/auth/login', ctx)).toEqual({ kind: 'app' })
    expect(classifyCareerHostPath('/pricing', ctx)).toEqual({ kind: 'app' })
  })

  it('lets assets and the public API through and blocks the rest of the API', () => {
    expect(classifyCareerHostPath('/_nuxt/entry.js', ctx)).toEqual({ kind: 'pass' })
    expect(classifyCareerHostPath('/favicon.svg', ctx)).toEqual({ kind: 'pass' })
    expect(classifyCareerHostPath('/ingest/e', ctx)).toEqual({ kind: 'pass' })
    expect(classifyCareerHostPath('/api/public/career-page/acme', ctx)).toEqual({ kind: 'pass' })
    expect(classifyCareerHostPath('/api/public/career-domain/ping', ctx)).toEqual({ kind: 'pass' })
    expect(classifyCareerHostPath('/api/auth/get-session', ctx)).toEqual({ kind: 'pass' })
    expect(classifyCareerHostPath('/api/jobs', ctx)).toEqual({ kind: 'forbidden' })
    expect(classifyCareerHostPath('/api/career-domain', ctx)).toEqual({ kind: 'forbidden' })
  })
})

describe('appHostCareerTarget', () => {
  it('maps career pages to their domain paths', () => {
    expect(appHostCareerTarget('/career/acme')).toEqual({ kind: 'career', slug: 'acme', path: '/' })
    expect(appHostCareerTarget('/nb/career/acme/')).toEqual({ kind: 'career', slug: 'acme', path: '/nb/' })
    expect(appHostCareerTarget('/career/acme/team/kari')).toEqual({ kind: 'career', slug: 'acme', path: '/team/kari' })
  })

  it('keeps job paths as they are', () => {
    expect(appHostCareerTarget('/jobs/senior-dev')).toEqual({ kind: 'job', slug: 'senior-dev', path: '/jobs/senior-dev' })
    expect(appHostCareerTarget('/nb/jobs/senior-dev/apply?x=1'.split('?')[0]!))
      .toEqual({ kind: 'job', slug: 'senior-dev', path: '/nb/jobs/senior-dev/apply' })
  })

  it('ignores the jobs board, the API and everything else', () => {
    expect(appHostCareerTarget('/jobs')).toBeNull()
    expect(appHostCareerTarget('/api/public/career-page/acme')).toBeNull()
    expect(appHostCareerTarget('/career/acme/unknown')).toBeNull()
    expect(appHostCareerTarget('/dashboard/jobs/1')).toBeNull()
  })
})

describe('buildCareerDomainRoutes', () => {
  const routes = [
    { path: '/', name: 'index___en' },
    { path: '/nb', name: 'index___nb' },
    { path: '/career/:slug()', name: 'career-slug___en' },
    { path: '/nb/career/:slug()', name: 'career-slug___nb' },
    { path: '/career/:slug()/team/:handle()', name: 'career-slug-team-handle___en' },
    { path: '/nb/career/:slug()/team/:handle()', name: 'career-slug-team-handle___nb' },
    { path: '/jobs', name: 'jobs___en' },
    { path: '/jobs/:slug()', name: 'jobs-slug___en' },
    { path: '/nb/jobs/:slug()/apply', name: 'jobs-slug-apply___nb' },
    { path: '/dashboard', name: 'dashboard___en' },
    { path: '/auth/login', name: 'auth-login___en' },
  ]

  it('moves the career routes to the root, keeps job routes, drops the rest', () => {
    expect(buildCareerDomainRoutes(routes)).toEqual([
      { path: '/', name: 'career-slug___en' },
      { path: '/nb', name: 'career-slug___nb' },
      { path: '/team/:handle()', name: 'career-slug-team-handle___en' },
      { path: '/nb/team/:handle()', name: 'career-slug-team-handle___nb' },
      { path: '/jobs', name: 'jobs___en' },
      { path: '/jobs/:slug()', name: 'jobs-slug___en' },
      { path: '/nb/jobs/:slug()/apply', name: 'jobs-slug-apply___nb' },
    ])
  })
})

describe('mapRailwayStatus', () => {
  const base = {
    verified: false,
    verificationDnsHost: '_railway-verify.jobs.example.com',
    verificationToken: 'railway-token',
    certificateStatus: 'CERTIFICATE_STATUS_TYPE_UNSPECIFIED',
    dnsRecords: [
      {
        fqdn: 'jobs.example.com', hostlabel: 'jobs', zone: 'example.com', purpose: 'DNS_RECORD_PURPOSE_TRAFFIC_ROUTE',
        recordType: 'DNS_RECORD_TYPE_CNAME', requiredValue: 'abc123.up.railway.app', currentValue: '', status: 'DNS_RECORD_STATUS_REQUIRES_UPDATE',
      },
    ],
  }

  it('lists the CNAME and adds the ownership TXT record, waiting for DNS', () => {
    const result = mapRailwayStatus(base, false)
    expect(result.records).toEqual([
      { type: 'CNAME', name: 'jobs.example.com', value: 'abc123.up.railway.app', status: 'missing' },
      { type: 'TXT', name: '_railway-verify.jobs.example.com', value: 'railway-token', status: 'missing' },
    ])
    expect(result.dnsOk).toBe(false)
    expect(result.tls).toBe('unknown')
    expect(result.message).toEqual({ code: 'dns_pending' })
  })

  it('reports the certificate as issuing once DNS is in place', () => {
    const result = mapRailwayStatus({
      ...base,
      verified: true,
      certificateStatus: 'CERTIFICATE_STATUS_TYPE_ISSUING',
      dnsRecords: [{ ...base.dnsRecords[0]!, status: 'DNS_RECORD_STATUS_PROPAGATED', currentValue: 'abc123.up.railway.app' }],
    }, null)
    expect(result.dnsOk).toBe(true)
    expect(result.tls).toBe('issuing')
    expect(result.message).toEqual({ code: 'tls_issuing' })
  })

  it('surfaces a failed certificate with the provider detail', () => {
    const result = mapRailwayStatus({
      ...base,
      verified: true,
      certificateStatus: 'CERTIFICATE_STATUS_TYPE_ISSUE_FAILED',
      certificateErrorMessage: 'CAA record forbids issuance',
      dnsRecords: [{ ...base.dnsRecords[0]!, status: 'DNS_RECORD_STATUS_PROPAGATED' }],
    }, null)
    expect(result.tls).toBe('failed')
    expect(result.message).toEqual({ code: 'tls_failed', detail: 'CAA record forbids issuance' })
  })

  it('is done when every record is in and the certificate is valid', () => {
    const result = mapRailwayStatus({
      ...base,
      verified: true,
      certificateStatus: 'CERTIFICATE_STATUS_TYPE_VALID',
      dnsRecords: [{ ...base.dnsRecords[0]!, status: 'DNS_RECORD_STATUS_PROPAGATED' }],
    }, null)
    expect(result.dnsOk).toBe(true)
    expect(result.tls).toBe('valid')
    expect(result.message).toBeNull()
  })

  it('maps unknown enum values to unknown instead of throwing', () => {
    expect(railwayTlsState('UNRECOGNIZED')).toBe('unknown')
    expect(mapRailwayStatus({ ...base, dnsRecords: [{ ...base.dnsRecords[0]!, recordType: 'UNRECOGNIZED' }] }, null).records)
      .toEqual([{ type: 'TXT', name: '_railway-verify.jobs.example.com', value: 'railway-token', status: 'unknown' }])
  })
})

describe('applicableCookieDomain', () => {
  it('keeps the shared domain on our own hosts and drops it on a customer domain', () => {
    expect(applicableCookieDomain('.reqcore.com', 'app.reqcore.com')).toBe('.reqcore.com')
    expect(applicableCookieDomain('.reqcore.com', 'reqcore.com')).toBe('.reqcore.com')
    expect(applicableCookieDomain('.reqcore.com', 'jobs.example.com')).toBeUndefined()
    expect(applicableCookieDomain('', 'jobs.example.com')).toBeUndefined()
    expect(applicableCookieDomain(undefined, 'app.reqcore.com')).toBeUndefined()
  })
})
