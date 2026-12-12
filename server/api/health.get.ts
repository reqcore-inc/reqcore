/**
 * GET /api/health — liveness.
 *
 * Unauthenticated and does no I/O: it answers "is this process alive and
 * serving HTTP?" and nothing else. That separation is deliberate. A liveness
 * probe that touches the database will fail during a brief DB blip, the
 * orchestrator will kill a perfectly healthy container, and the restart storm
 * makes a recoverable incident into an outage. Use /api/ready to decide
 * whether to send traffic.
 */
export default defineEventHandler(async () => {
  return {
    status: 'ok' as const,
    version: await appVersion(),
  }
})
