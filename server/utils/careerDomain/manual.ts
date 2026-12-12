import { hostPointsAt, txtContains } from './dns'
import type { CareerDomainProvider, ProviderCheckResult, ProviderDomainRef, ProviderRegistration } from './types'
import { CAREER_DOMAIN_TXT_LABEL } from '../../../shared/career-domain'
import type { CareerDnsRecord } from '../../../shared/career-domain'

/**
 * The operator's own proxy as the custom-domain provider — self-hosting.
 *
 * Nothing to register anywhere: the org creates a CNAME to the operator's
 * proxy (`CUSTOM_DOMAIN_CNAME_TARGET`) and a TXT record proving they control
 * the name. The app verifies both itself. TLS is the proxy's business, so it
 * reports `unknown` here and the end-to-end probe (probe.ts) is what finally
 * proves the domain works.
 */
export function createManualProvider(cnameTarget: string): CareerDomainProvider {
  const target = cnameTarget.trim().toLowerCase().replace(/\.+$/, '')

  function records(hostname: string, token: string): CareerDnsRecord[] {
    return [
      { type: 'CNAME', name: hostname, value: target, status: 'unknown' },
      { type: 'TXT', name: `${CAREER_DOMAIN_TXT_LABEL}.${hostname}`, value: token, status: 'unknown' },
    ]
  }

  return {
    kind: 'manual',

    async register(hostname, verificationToken): Promise<ProviderRegistration> {
      return { providerDomainId: null, records: records(hostname, verificationToken) }
    },

    async check(domain: ProviderDomainRef): Promise<ProviderCheckResult> {
      const [cname, txt] = await Promise.all([
        hostPointsAt(domain.hostname, target),
        txtContains(`${CAREER_DOMAIN_TXT_LABEL}.${domain.hostname}`, domain.verificationToken),
      ])
      const out = records(domain.hostname, domain.verificationToken)
      out[0]!.status = cname ? 'ok' : 'missing'
      out[1]!.status = txt ? 'ok' : 'missing'
      const dnsOk = cname && txt
      return { records: out, dnsOk, tls: 'unknown', message: dnsOk ? null : { code: 'dns_pending' } }
    },

    async remove(): Promise<void> {
      // Nothing was registered anywhere.
    },
  }
}
