import { lookupTxt } from './dns'
import { CareerDomainProviderError } from './types'
import type { CareerDomainProvider, ProviderCheckResult, ProviderDomainRef, ProviderRegistration } from './types'
import type { CareerDnsRecord, CareerDomainTlsState } from '../../../shared/career-domain'

/**
 * Railway as the custom-domain provider — the hosted product.
 *
 * The app runs on a Railway service whose edge routes requests by `Host`
 * and only knows the domains registered on the service. So connecting an
 * org's domain means registering it on our own service through Railway's
 * public GraphQL API; Railway then hands back the DNS records the org has to
 * create (a CNAME for traffic and a TXT for ownership — both are required),
 * watches DNS, and issues a Let's Encrypt certificate once it propagates.
 *
 * Schema confirmed by introspection against backboard.railway.com. Enum
 * values are matched loosely (`includes`) so a renamed constant degrades to
 * `unknown` instead of breaking verification.
 */
const RAILWAY_GRAPHQL_ENDPOINT = 'https://backboard.railway.com/graphql/v2'
const RAILWAY_TIMEOUT_MS = 15_000

export interface RailwayCredentials {
  token: string
  projectId: string
  environmentId: string
  serviceId: string
}

/** Fields we select on `CustomDomain`; kept small and stable. */
const CUSTOM_DOMAIN_FIELDS = `
  id
  domain
  status {
    verified
    verificationDnsHost
    verificationToken
    certificateStatus
    certificateErrorMessage
    dnsRecords { fqdn hostlabel zone recordType requiredValue currentValue status purpose }
  }
`

export interface RailwayDnsRecord {
  fqdn: string
  hostlabel: string
  zone: string
  recordType: string
  requiredValue: string
  currentValue: string
  status: string
  purpose: string
}

export interface RailwayDomainStatus {
  verified: boolean
  verificationDnsHost?: string | null
  verificationToken?: string | null
  certificateStatus: string
  certificateErrorMessage?: string | null
  dnsRecords: RailwayDnsRecord[]
}

interface RailwayCustomDomain {
  id: string
  domain: string
  status: RailwayDomainStatus
}

function recordType(raw: string): CareerDnsRecord['type'] | null {
  if (raw.includes('CNAME')) return 'CNAME'
  if (raw.includes('TXT')) return 'TXT'
  if (raw.endsWith('_A')) return 'A'
  return null
}

function recordStatus(raw: string): CareerDnsRecord['status'] {
  if (raw.includes('PROPAGATED')) return 'ok'
  if (raw.includes('REQUIRES_UPDATE')) return 'missing'
  return 'unknown'
}

export function railwayTlsState(certificateStatus: string): CareerDomainTlsState {
  if (certificateStatus.includes('VALID')) return 'valid'
  if (certificateStatus.includes('ISSUING') || certificateStatus.includes('VALIDATING')) return 'issuing'
  if (certificateStatus.includes('FAILED')) return 'failed'
  return 'unknown'
}

/**
 * Railway's view of a domain in our terms. Pure; exported for tests.
 *
 * Railway lists the traffic records under `dnsRecords` but describes the
 * ownership TXT record separately (`verificationDnsHost` + `verificationToken`),
 * so when it is not already in the list we add it, with the status of our own
 * TXT lookup (`ownershipTxtFound`; null = not looked up).
 */
export function mapRailwayStatus(
  status: RailwayDomainStatus,
  ownershipTxtFound: boolean | null,
): ProviderCheckResult {
  const records: CareerDnsRecord[] = []
  for (const r of status.dnsRecords ?? []) {
    const type = recordType(r.recordType)
    if (!type) continue
    records.push({ type, name: r.fqdn.toLowerCase(), value: r.requiredValue, status: recordStatus(r.status) })
  }

  if (status.verificationDnsHost && status.verificationToken && !records.some((r) => r.type === 'TXT')) {
    records.push({
      type: 'TXT',
      name: status.verificationDnsHost.toLowerCase(),
      value: status.verificationToken,
      status: status.verified ? 'ok' : ownershipTxtFound === null ? 'unknown' : ownershipTxtFound ? 'ok' : 'missing',
    })
  }

  const dnsOk = records.length > 0 && records.every((r) => r.status === 'ok')
  const tls = railwayTlsState(status.certificateStatus ?? '')

  let message: ProviderCheckResult['message'] = null
  if (!dnsOk) message = { code: 'dns_pending' }
  else if (tls === 'failed') message = { code: 'tls_failed', detail: status.certificateErrorMessage ?? undefined }
  else if (tls !== 'valid') message = { code: 'tls_issuing' }

  return { records, dnsOk, tls, message }
}

/** Minimal GraphQL client. Account/workspace tokens use `Authorization`; project tokens their own header — we try both. */
async function railwayGraphql<T>(
  creds: RailwayCredentials,
  query: string,
  variables: Record<string, unknown>,
): Promise<T> {
  const headerVariants: Record<string, string>[] = [
    { Authorization: `Bearer ${creds.token}` },
    { 'Project-Access-Token': creds.token },
  ]

  let lastError: string | null = null
  for (const authHeaders of headerVariants) {
    let response: Response
    try {
      response = await fetch(RAILWAY_GRAPHQL_ENDPOINT, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...authHeaders },
        body: JSON.stringify({ query, variables }),
        signal: AbortSignal.timeout(RAILWAY_TIMEOUT_MS),
      })
    }
    catch (err) {
      throw new CareerDomainProviderError(
        `Could not reach the hosting provider (${err instanceof Error ? err.message : String(err)})`,
        true,
      )
    }

    const body = await response.json().catch(() => null) as { data?: T, errors?: { message: string }[] } | null
    const errors = body?.errors ?? []
    const unauthorized = response.status === 401 || response.status === 403
      || errors.some((e) => /not authorized|unauthorized|authentication/i.test(e.message))
    if (unauthorized) {
      lastError = errors[0]?.message ?? `HTTP ${response.status}`
      continue
    }
    if (!response.ok) {
      throw new CareerDomainProviderError(`Hosting provider returned HTTP ${response.status}`, response.status >= 500)
    }
    if (errors.length) throw new CareerDomainProviderError(errors.map((e) => e.message).join('; '))
    if (!body?.data) throw new CareerDomainProviderError('Hosting provider returned no data', true)
    return body.data
  }

  throw new CareerDomainProviderError(
    `The hosting provider rejected RAILWAY_API_TOKEN (${lastError ?? 'unauthorized'}). Check the token in the instance settings.`,
  )
}

export function createRailwayProvider(creds: RailwayCredentials): CareerDomainProvider {
  async function ownershipTxtFound(status: RailwayDomainStatus): Promise<boolean | null> {
    if (status.verified || !status.verificationDnsHost || !status.verificationToken) return null
    const rows = await lookupTxt(status.verificationDnsHost)
    return rows.includes(status.verificationToken)
  }

  return {
    kind: 'railway',

    async register(hostname): Promise<ProviderRegistration> {
      const data = await railwayGraphql<{ customDomainCreate: RailwayCustomDomain }>(
        creds,
        `mutation ConnectCareerDomain($input: CustomDomainCreateInput!) {
          customDomainCreate(input: $input) { ${CUSTOM_DOMAIN_FIELDS} }
        }`,
        {
          input: {
            domain: hostname,
            projectId: creds.projectId,
            environmentId: creds.environmentId,
            serviceId: creds.serviceId,
          },
        },
      )
      const created = data.customDomainCreate
      const mapped = mapRailwayStatus(created.status, await ownershipTxtFound(created.status))
      return { providerDomainId: created.id, records: mapped.records }
    },

    async check(domain: ProviderDomainRef): Promise<ProviderCheckResult> {
      if (!domain.providerDomainId) {
        return { records: [], dnsOk: false, tls: 'unknown', message: { code: 'provider_error', detail: 'The domain is not registered with the hosting provider.' } }
      }
      const data = await railwayGraphql<{ customDomain: RailwayCustomDomain }>(
        creds,
        `query CareerDomainStatus($id: String!, $projectId: String!) {
          customDomain(id: $id, projectId: $projectId) { ${CUSTOM_DOMAIN_FIELDS} }
        }`,
        { id: domain.providerDomainId, projectId: creds.projectId },
      )
      return mapRailwayStatus(data.customDomain.status, await ownershipTxtFound(data.customDomain.status))
    },

    async remove(domain: ProviderDomainRef): Promise<void> {
      if (!domain.providerDomainId) return
      try {
        await railwayGraphql<{ customDomainDelete: boolean }>(
          creds,
          `mutation DisconnectCareerDomain($id: String!) { customDomainDelete(id: $id) }`,
          { id: domain.providerDomainId },
        )
      }
      catch (err) {
        // Already gone is fine; anything else is not, because a domain left
        // behind on the service keeps routing to us for whoever holds it next.
        if (err instanceof CareerDomainProviderError && /not found|does not exist/i.test(err.message)) return
        throw err
      }
    },
  }
}
