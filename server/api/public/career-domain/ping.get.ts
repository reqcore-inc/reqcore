import { instanceFingerprint } from '../../../utils/careerDomain/probe'

/**
 * GET /api/public/career-domain/ping
 * Public, no auth. The end-to-end domain check calls this on the org's own
 * hostname: an answer carrying this instance's fingerprint proves DNS, TLS
 * and routing all work for a real visitor. Nothing here is secret — the
 * fingerprint is a one-way hash — and nothing is stored.
 */
export default defineEventHandler((event) => {
  setResponseHeader(event, 'Cache-Control', 'no-store')
  return {
    ok: true,
    host: getRequestHeader(event, 'host') ?? null,
    instance: instanceFingerprint(),
  }
})
