/**
 * GET /api/updates/system
 *
 * System information for the admin settings panel. Requires authentication —
 * host, uptime and memory detail are diagnostic, not public.
 *
 * The probes themselves live in server/utils/systemStatus.ts and are shared
 * with /api/health, /api/ready and the `doctor` support bundle, so all four
 * agree on what a healthy instance looks like.
 */
export default defineEventHandler(async (event) => {
  await requireAuth(event)

  const [info, database, storage, migrations] = await Promise.all([
    getSystemInfo(),
    checkDatabase(),
    checkStorage(),
    checkMigrations(),
  ])

  return {
    ...info,
    database: { connected: database.ok },
    storage: { connected: storage.ok },
    migrations: {
      applied: migrations.applied,
      bundled: migrations.bundled,
      pending: migrations.pending,
    },
    // Collected verbatim into every `reqcorectl doctor` bundle, so a customer's
    // security reviewer can read "outbound: none" off their own instance rather
    // than take a datasheet's word for it.
    egress: getEgressPosture(),
  }
})
