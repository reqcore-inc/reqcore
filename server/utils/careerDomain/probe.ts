import { createHash } from 'node:crypto'
import { CAREER_DOMAIN_PING_PATH } from '../../../shared/career-domain'
import type { CareerDomainIssue } from '../../../shared/career-domain'

const PROBE_TIMEOUT_MS = 8_000

/**
 * A stable, non-secret id for this instance, so a probe can tell "this
 * domain reaches us" from "this domain reaches some other Reqcore". Derived
 * from the auth secret through a one-way hash; it reveals nothing about it.
 */
export function instanceFingerprint(): string {
  return createHash('sha256').update(`reqcore-career-domain|${env.BETTER_AUTH_SECRET}`).digest('hex').slice(0, 24)
}

export type ProbeResult = { ok: true } | { ok: false, issue: CareerDomainIssue }

/**
 * The end-to-end test: fetch our own ping endpoint over HTTPS on the org's
 * domain. Passing means DNS resolves, the certificate is trusted, and the
 * request was routed to *this* instance — which is exactly what a candidate's
 * browser needs. DNS alone proves none of that.
 *
 * Only the ping path is ever requested and only a tiny JSON body is read, so
 * a hostname the org controls cannot turn this into a request to anything
 * else.
 */
export async function probeCareerDomain(hostname: string): Promise<ProbeResult> {
  const url = `https://${hostname}${CAREER_DOMAIN_PING_PATH}`
  let response: Response
  try {
    response = await fetch(url, {
      method: 'GET',
      redirect: 'manual',
      headers: { accept: 'application/json', 'user-agent': 'Reqcore-DomainCheck/1.0' },
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    })
  }
  catch (err) {
    const cause = (err as { cause?: { code?: string, message?: string } }).cause
    const detail = cause?.code ?? cause?.message ?? (err instanceof Error ? err.message : String(err))
    return { ok: false, issue: { code: 'unreachable', detail } }
  }

  if (!response.ok) {
    return { ok: false, issue: { code: 'unreachable', detail: `HTTP ${response.status}` } }
  }

  const body = await response.json().catch(() => null) as { ok?: boolean, instance?: string } | null
  if (!body?.ok || body.instance !== instanceFingerprint()) {
    return { ok: false, issue: { code: 'wrong_instance' } }
  }
  return { ok: true }
}
