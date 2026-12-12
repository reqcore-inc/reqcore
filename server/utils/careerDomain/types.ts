import type { CareerDnsRecord, CareerDomainIssue, CareerDomainProviderKind, CareerDomainTlsState } from '../../../shared/career-domain'

/** What a provider found when asked about a domain. */
export interface ProviderCheckResult {
  records: CareerDnsRecord[]
  /** Every DNS record the provider needs is in place. */
  dnsOk: boolean
  tls: CareerDomainTlsState
  /** Why it is not done yet, if it is not. */
  message: CareerDomainIssue | null
}

export interface ProviderRegistration {
  providerDomainId: string | null
  records: CareerDnsRecord[]
}

/** The minimum a provider needs to know about a stored domain. */
export interface ProviderDomainRef {
  hostname: string
  providerDomainId: string | null
  verificationToken: string
}

/**
 * Who routes a custom hostname to this instance and terminates its TLS.
 *
 * `railway`: the hosted product. The app registers the domain on its own
 * Railway service through the public API; Railway's edge then routes the
 * host and issues a Let's Encrypt certificate once DNS is in place.
 *
 * `manual`: a self-hosted instance whose operator runs the proxy. The app
 * hands out a CNAME target and an ownership token, verifies DNS itself, and
 * proves the route works by calling itself on the domain.
 */
export interface CareerDomainProvider {
  kind: CareerDomainProviderKind
  /** Tell the provider about the hostname and get the records the org must create. */
  register(hostname: string, verificationToken: string): Promise<ProviderRegistration>
  /** Ask the provider (and DNS) how far along the domain is. */
  check(domain: ProviderDomainRef): Promise<ProviderCheckResult>
  /** Forget the hostname at the provider. Must tolerate "already gone". */
  remove(domain: ProviderDomainRef): Promise<void>
}

/** Thrown when the provider refuses a registration for a reason the org can act on. */
export class CareerDomainProviderError extends Error {
  constructor(message: string, readonly retryable = false) {
    super(message)
    this.name = 'CareerDomainProviderError'
  }
}
