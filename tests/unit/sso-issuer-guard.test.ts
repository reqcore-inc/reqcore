import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import {
  assertSsoUrlResolvesPublic,
  discoverOidcEndpointOrigins,
  isBlockedSsoIssuerUrl,
  normalizeUrlHostname,
  SsoIssuerBlockedError,
} from '../../server/utils/sso-issuer-guard'
import { hasEnterpriseLayer } from '../edition'

/**
 * SSRF guard for SSO issuer URLs (CWE-918).
 *
 * Regression tests for the report "SSO issuer SSRF blocklist misses bracketed
 * IPv6 ([::1], [::ffff:127.0.0.1])" plus the related bypasses found while
 * fixing it: DNS names pointing at private space, redirects, and private
 * endpoints inside a public issuer's discovery document.
 */

type Addr = { address: string, family: number }
const resolvesTo = (...addresses: string[]) =>
  vi.fn(async (): Promise<Addr[]> =>
    addresses.map(address => ({ address, family: address.includes(':') ? 6 : 4 })))
const PUBLIC = resolvesTo('93.184.215.14')

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
    ...init,
  })
}

const googleLikeDoc = {
  issuer: 'https://accounts.example.com',
  authorization_endpoint: 'https://accounts.example.com/o/oauth2/v2/auth',
  token_endpoint: 'https://oauth2.example-apis.com/token',
  userinfo_endpoint: 'https://openidconnect.example-apis.com/v1/userinfo',
  jwks_uri: 'https://www.example-apis.com/oauth2/v3/certs',
}

describe('isBlockedSsoIssuerUrl — the reported bypass', () => {
  it.each([
    'http://[::1]:8080',
    'http://[::1]/',
    'http://[::ffff:127.0.0.1]:8080',
    'http://[::ffff:7f00:1]',
    'http://[0:0:0:0:0:0:0:1]',
    'http://[::]',
  ])('blocks %s', (url) => {
    expect(isBlockedSsoIssuerUrl(url)).toBe(true)
  })

  it('normalises the bracketed hostnames new URL() produces', () => {
    expect(new URL('http://[::1]').hostname).toBe('[::1]')
    expect(normalizeUrlHostname(new URL('http://[::1]').hostname)).toBe('::1')
    expect(new URL('http://[::ffff:127.0.0.1]').hostname).toBe('[::ffff:7f00:1]')
  })
})

describe('isBlockedSsoIssuerUrl — other internal targets', () => {
  it.each([
    // IPv4 loopback / private / metadata, in every spelling URL canonicalises
    'http://127.0.0.1',
    'http://127.1',
    'http://2130706433',
    'http://0x7f000001',
    'http://0177.0.0.1',
    'http://0.0.0.0',
    'http://10.0.0.5',
    'http://172.16.0.1',
    'http://192.168.1.1',
    'http://100.64.0.1',
    'http://169.254.169.254/latest/meta-data',
    // IPv6 private ranges and mapped forms of the above
    'http://[::ffff:169.254.169.254]',
    'http://[::ffff:10.0.0.1]',
    'http://[fe80::1]',
    'http://[fc00::1]',
    'http://[fd12:3456::1]',
    'http://[64:ff9b::7f00:1]', // NAT64 → 127.0.0.1
    'http://[2002:7f00:1::]', // 6to4 → 127.0.0.1
    // Names
    'http://localhost:3000',
    'http://LOCALHOST',
    'http://localhost.',
    'http://app.localhost',
    'http://metadata.google.internal',
    'http://metadata.google.internal.',
    'http://instance-data',
    // Shape
    'ftp://idp.example.com',
    'file:///etc/passwd',
    'https://user:pass@idp.example.com',
    'not a url',
    '',
  ])('blocks %s', (url) => {
    expect(isBlockedSsoIssuerUrl(url)).toBe(true)
  })

  it.each([
    'https://accounts.google.com',
    'https://login.microsoftonline.com/0000-tenant/v2.0',
    'https://acme.okta.com/oauth2/default',
    'https://auth.example.com:8443/realms/acme',
    'https://8.8.8.8',
    'https://[2606:4700:4700::1111]',
  ])('allows public issuer %s', (url) => {
    expect(isBlockedSsoIssuerUrl(url)).toBe(false)
  })
})

describe('assertSsoUrlResolvesPublic — DNS', () => {
  it('rejects a public-looking name that resolves to loopback', async () => {
    await expect(
      assertSsoUrlResolvesPublic('http://localtest.me', { lookup: resolvesTo('127.0.0.1') }),
    ).rejects.toBeInstanceOf(SsoIssuerBlockedError)
  })

  it('rejects when any one of several records is private', async () => {
    await expect(
      assertSsoUrlResolvesPublic('https://idp.example.com', {
        lookup: resolvesTo('93.184.215.14', '::ffff:169.254.169.254'),
      }),
    ).rejects.toBeInstanceOf(SsoIssuerBlockedError)
  })

  it('rejects when the name does not resolve', async () => {
    const lookup = vi.fn(async () => { throw new Error('ENOTFOUND') })
    await expect(
      assertSsoUrlResolvesPublic('https://nope.example.com', { lookup }),
    ).rejects.toBeInstanceOf(SsoIssuerBlockedError)
  })

  it('accepts a name that resolves only to public addresses', async () => {
    await expect(
      assertSsoUrlResolvesPublic('https://idp.example.com', { lookup: PUBLIC }),
    ).resolves.toBeUndefined()
  })

  it('does not resolve IP literals (already classified)', async () => {
    const lookup = resolvesTo('127.0.0.1')
    await expect(assertSsoUrlResolvesPublic('https://8.8.8.8', { lookup })).resolves.toBeUndefined()
    expect(lookup).not.toHaveBeenCalled()
  })
})

describe('discoverOidcEndpointOrigins', () => {
  it('never sends a request for the reported payloads', async () => {
    const fetch = vi.fn()
    for (const issuer of ['http://[::1]:8080', 'http://[::ffff:127.0.0.1]:8080']) {
      await expect(
        discoverOidcEndpointOrigins(issuer, { fetch, lookup: PUBLIC }),
      ).rejects.toBeInstanceOf(SsoIssuerBlockedError)
    }
    expect(fetch).not.toHaveBeenCalled()
  })

  it('never sends a request when the issuer name resolves privately', async () => {
    const fetch = vi.fn()
    await expect(
      discoverOidcEndpointOrigins('https://idp.example.com', { fetch, lookup: resolvesTo('10.0.0.8') }),
    ).rejects.toBeInstanceOf(SsoIssuerBlockedError)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('collects issuer and endpoint origins for a normal IdP', async () => {
    const fetch = vi.fn(async () => jsonResponse(googleLikeDoc))
    const origins = await discoverOidcEndpointOrigins('https://accounts.example.com/', {
      fetch: fetch as unknown as typeof globalThis.fetch,
      lookup: PUBLIC,
    })
    expect([...origins].sort()).toEqual([
      'https://accounts.example.com',
      'https://oauth2.example-apis.com',
      'https://openidconnect.example-apis.com',
      'https://www.example-apis.com',
    ])
    expect(fetch).toHaveBeenCalledWith(
      'https://accounts.example.com/.well-known/openid-configuration',
      expect.objectContaining({ redirect: 'manual' }),
    )
  })

  it('refuses redirects instead of following them', async () => {
    const fetch = vi.fn(async () =>
      new Response(null, { status: 302, headers: { location: 'http://127.0.0.1:8080/' } }))
    await expect(
      discoverOidcEndpointOrigins('https://idp.example.com', {
        fetch: fetch as unknown as typeof globalThis.fetch,
        lookup: PUBLIC,
      }),
    ).rejects.toThrow(/redirect/i)
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['token_endpoint', 'http://127.0.0.1:8080/token'],
    ['jwks_uri', 'http://[::1]/jwks'],
    ['userinfo_endpoint', 'http://169.254.169.254/latest/meta-data'],
    ['introspection_endpoint', 'http://localhost/introspect'],
    ['revocation_endpoint', 'http://[::ffff:10.0.0.1]/revoke'],
  ])('rejects a discovery document whose %s is internal', async (key, value) => {
    const fetch = vi.fn(async () => jsonResponse({ ...googleLikeDoc, [key]: value }))
    await expect(
      discoverOidcEndpointOrigins('https://accounts.example.com', {
        fetch: fetch as unknown as typeof globalThis.fetch,
        lookup: PUBLIC,
      }),
    ).rejects.toThrow(new RegExp(key))
  })

  it('rejects an endpoint hostname that resolves privately', async () => {
    const lookup = vi.fn(async (host: string): Promise<Addr[]> =>
      host === 'evil-token.example.com'
        ? [{ address: '192.168.0.10', family: 4 }]
        : [{ address: '93.184.215.14', family: 4 }])
    const fetch = vi.fn(async () =>
      jsonResponse({ ...googleLikeDoc, token_endpoint: 'https://evil-token.example.com/token' }))
    await expect(
      discoverOidcEndpointOrigins('https://accounts.example.com', {
        fetch: fetch as unknown as typeof globalThis.fetch,
        lookup,
      }),
    ).rejects.toBeInstanceOf(SsoIssuerBlockedError)
  })

  it('rejects a non-string endpoint value', async () => {
    const fetch = vi.fn(async () => jsonResponse({ ...googleLikeDoc, token_endpoint: ['http://127.0.0.1'] }))
    await expect(
      discoverOidcEndpointOrigins('https://accounts.example.com', {
        fetch: fetch as unknown as typeof globalThis.fetch,
        lookup: PUBLIC,
      }),
    ).rejects.toBeInstanceOf(SsoIssuerBlockedError)
  })

  it('rejects an oversized discovery document', async () => {
    const fetch = vi.fn(async () => jsonResponse({ ...googleLikeDoc, pad: 'x'.repeat(600 * 1024) }))
    await expect(
      discoverOidcEndpointOrigins('https://accounts.example.com', {
        fetch: fetch as unknown as typeof globalThis.fetch,
        lookup: PUBLIC,
      }),
    ).rejects.toThrow(/too large/)
  })

  it('surfaces a non-2xx discovery response', async () => {
    const fetch = vi.fn(async () => new Response('nope', { status: 404 }))
    await expect(
      discoverOidcEndpointOrigins('https://accounts.example.com', {
        fetch: fetch as unknown as typeof globalThis.fetch,
        lookup: PUBLIC,
      }),
    ).rejects.toThrow(/404/)
  })
})

describe('single implementation', () => {
  // The bug existed because the blocklist was hand-written twice, comparing
  // raw hostnames. Keep both call sites on the shared guard.
  const authSrc = readFileSync('server/utils/auth.ts', 'utf8')
  // The providers route is Enterprise Edition; absent from a Community checkout.
  const routeSrc = hasEnterpriseLayer ? readFileSync('ee/server/api/sso/providers.post.ts', 'utf8') : ''

  it('auth.ts uses the shared guard and has no hand-rolled hostname checks', () => {
    expect(authSrc).toContain('discoverOidcEndpointOrigins(issuerUrl)')
    expect(authSrc).not.toMatch(/hostname === ["']::1["']/)
    expect(authSrc).not.toMatch(/function isBlockedHost/)
  })

  it.skipIf(!hasEnterpriseLayer)('the providers route validates with the shared guard', () => {
    expect(routeSrc).toContain('isBlockedSsoIssuerUrl(url)')
    expect(routeSrc).not.toMatch(/hostname === ["']::1["']/)
    expect(routeSrc).not.toMatch(/BLOCKED_ISSUER_HOSTNAMES/)
  })
})
