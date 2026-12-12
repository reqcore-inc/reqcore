/**
 * GET /api/ready — readiness.
 *
 * Unauthenticated, because the things that need it cannot authenticate: the
 * container healthcheck, CI's post-deploy gate, and an operator on the phone.
 * It is the machine-readable answer to "is it up?" that `reqcorectl` and
 * release verification both gate on — previously CI had to grep container logs
 * for a startup message, which only worked while the wording never changed.
 *
 * Returns 503 until the database, object storage and the migration ledger all
 * check out, so it can safely gate a deploy or an update rollback.
 *
 * The body carries per-check state (with URL-shaped text stripped from error
 * reasons) but no host, uptime or memory detail — that lives behind auth on
 * /api/updates/system.
 */
export default defineEventHandler(async (event) => {
  const report = await getReadiness()

  if (report.status !== 'ok') {
    setResponseStatus(event, 503)
  }

  // Readiness must never be answered from a cache — not the browser's, not a
  // proxy's. A stale 200 is exactly the wrong answer.
  setResponseHeader(event, 'Cache-Control', 'no-store')

  return report
})
