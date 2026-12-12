import { access, readdir, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { freemem, totalmem } from 'node:os'
import { sql } from 'drizzle-orm'
import { HeadBucketCommand } from '@aws-sdk/client-s3'

/**
 * Shared probe layer behind `/api/health`, `/api/ready`, `/api/updates/system`
 * and the `doctor` support bundle.
 *
 * There is exactly one implementation on purpose. The whole value of a
 * readiness check is that CI, the load balancer, the operator's `curl` and the
 * support bundle all agree on what "ready" means; four copies of the probe
 * logic would drift and the disagreement would surface as a customer outage
 * that "passed the health check".
 */

/** Where the boot migrator reads from (server/plugins/migrations.ts). */
const MIGRATIONS_DIR = './server/database/migrations'

/** Drizzle's bookkeeping table for applied migrations. */
const MIGRATIONS_TABLE = 'drizzle.__drizzle_migrations'

/**
 * Hard ceiling on every individual probe.
 *
 * Without this the endpoint hangs instead of answering. A stopped MinIO makes
 * the AWS SDK retry and back off for minutes, and an unreachable Postgres host
 * (as opposed to one actively refusing) blocks on TCP connect for as long as
 * the kernel allows. Both are exactly when a readiness answer is most needed,
 * and both leave the container healthcheck (timeout 5s) and any polling caller
 * with no information at all — just a stalled request holding a worker.
 *
 * "Slow" and "down" are the same answer to the only question /api/ready asks,
 * so a probe that exceeds this is reported as failed, with the timeout named
 * as the reason so nobody mistakes it for a refused connection.
 */
const PROBE_TIMEOUT_MS = 3000

/**
 * Resolve to the probe's own result, or to a timeout failure — whichever comes
 * first. The underlying promise is abandoned rather than awaited; it is a read
 * with no side effects, and its eventual rejection is swallowed so it cannot
 * surface as an unhandled rejection and take the process down.
 */
async function withTimeout<T extends CheckResult>(
  label: string,
  probe: Promise<T>,
  onTimeout: () => T,
): Promise<T> {
  probe.catch(() => {})
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(onTimeout()), PROBE_TIMEOUT_MS)
  })
  try {
    return await Promise.race([probe, timeout])
  }
  finally {
    if (timer) clearTimeout(timer)
    void label
  }
}

export interface CheckResult {
  ok: boolean
  /** Present only when the check failed. Never contains credentials. */
  error?: string
}

export interface MigrationStatus extends CheckResult {
  /** Rows in Drizzle's ledger. */
  applied: number
  /** `.sql` files baked into this image. */
  bundled: number
  /**
   * True when the ledger has fewer entries than the image ships. Means the
   * boot migrator has not finished (or lost a race) and the schema may be
   * older than the code querying it — the exact state that must not serve
   * traffic.
   */
  pending: boolean
}

export interface ReadinessReport {
  status: 'ok' | 'unavailable'
  version: string
  checks: {
    database: CheckResult
    storage: CheckResult
    migrations: MigrationStatus
  }
}

let cachedVersion: string | null = null

/** App version from package.json, read once. */
export async function appVersion(): Promise<string> {
  if (cachedVersion) return cachedVersion
  try {
    const pkg = await readFile(resolve(process.cwd(), 'package.json'), 'utf-8')
    cachedVersion = (JSON.parse(pkg) as { version: string }).version
  }
  catch {
    cachedVersion = 'unknown'
  }
  return cachedVersion
}

/**
 * Short, non-sensitive reason string.
 *
 * Two constraints pull against each other here. `/api/ready` is
 * unauthenticated and `doctor` bundles get emailed around, so a Postgres
 * driver error that embeds the DSN — password included — must not pass
 * through; anything URL-shaped is replaced. But a blank reason is worthless in
 * a support bundle, and the AWS SDK's connection failures often have an empty
 * `message` and carry the useful part in `name`, `code` or a nested `cause`.
 * So collect those fields, then redact, rather than redacting one field and
 * hoping it was populated.
 */
function reason(err: unknown): string {
  const parts: string[] = []

  const collect = (value: unknown, depth: number) => {
    if (!value || depth > 3) return
    if (typeof value === 'string') {
      parts.push(value)
      return
    }
    if (typeof value !== 'object') return
    const e = value as { name?: unknown, code?: unknown, message?: unknown, errors?: unknown, cause?: unknown }
    if (typeof e.name === 'string' && e.name !== 'Error') parts.push(e.name)
    if (typeof e.code === 'string') parts.push(e.code)
    if (typeof e.message === 'string' && e.message) parts.push(e.message)
    // AggregateError (the shape a failed multi-address connect produces).
    if (Array.isArray(e.errors)) e.errors.slice(0, 2).forEach(inner => collect(inner, depth + 1))
    if (e.cause) collect(e.cause, depth + 1)
  }
  collect(err, 0)

  const text = [...new Set(parts)].join(': ') || 'unreachable'
  return text
    // Strip URLs (which may embed credentials) and any bare user:pass@host.
    .replace(/[a-z+]+:\/\/\S*/gi, '[redacted-url]')
    .replace(/\S+:\S+@\S+/g, '[redacted-credentials]')
    .slice(0, 200)
}

export function checkDatabase(): Promise<CheckResult> {
  return withTimeout(
    'database',
    (async (): Promise<CheckResult> => {
      try {
        await db.execute(sql`SELECT 1`)
        return { ok: true }
      }
      catch (err) {
        return { ok: false, error: reason(err) }
      }
    })(),
    () => ({ ok: false, error: `no response within ${PROBE_TIMEOUT_MS}ms` }),
  )
}

export function checkStorage(): Promise<CheckResult> {
  return withTimeout(
    'storage',
    (async (): Promise<CheckResult> => {
      try {
        await getS3Client().send(new HeadBucketCommand({ Bucket: env.S3_BUCKET }))
        return { ok: true }
      }
      catch (err) {
        return { ok: false, error: reason(err) }
      }
    })(),
    () => ({ ok: false, error: `no response within ${PROBE_TIMEOUT_MS}ms` }),
  )
}

/**
 * Compare the migrations bundled in this image against Drizzle's applied
 * ledger. This is what catches the dangerous case a plain `SELECT 1` misses:
 * database reachable, schema behind the code.
 */
export function checkMigrations(): Promise<MigrationStatus> {
  return withTimeout(
    'migrations',
    readMigrationStatus(),
    () => ({
      ok: false,
      applied: 0,
      bundled: 0,
      pending: true,
      error: `no response within ${PROBE_TIMEOUT_MS}ms`,
    }),
  )
}

async function readMigrationStatus(): Promise<MigrationStatus> {
  let bundled = 0
  try {
    const files = await readdir(resolve(process.cwd(), MIGRATIONS_DIR))
    bundled = files.filter(name => name.endsWith('.sql')).length
  }
  catch (err) {
    return { ok: false, applied: 0, bundled: 0, pending: true, error: reason(err) }
  }

  try {
    const rows = await db.execute<{ count: string | number }>(
      sql.raw(`SELECT count(*)::int AS count FROM ${MIGRATIONS_TABLE}`),
    )
    const applied = Number(rows[0]?.count ?? 0)
    const pending = applied < bundled
    return {
      ok: !pending,
      applied,
      bundled,
      pending,
      ...(pending
        ? { error: `${bundled - applied} of ${bundled} migrations not yet applied` }
        : {}),
    }
  }
  catch (err) {
    // A missing ledger table means migrations have never run here.
    return { ok: false, applied: 0, bundled, pending: true, error: reason(err) }
  }
}

/**
 * Full readiness report. `status` is `'ok'` only when every check passes;
 * callers map that to HTTP 200 vs. 503.
 */
export async function getReadiness(): Promise<ReadinessReport> {
  const [version, database, storage, migrations] = await Promise.all([
    appVersion(),
    checkDatabase(),
    checkStorage(),
    checkMigrations(),
  ])

  const ok = database.ok && storage.ok && migrations.ok
  return {
    status: ok ? 'ok' : 'unavailable',
    version,
    checks: { database, storage, migrations },
  }
}

export async function isRunningInDocker(): Promise<boolean> {
  try {
    await access('/.dockerenv')
    return true
  }
  catch {
    return false
  }
}

/**
 * Host/runtime facts for the authenticated admin panel and the `doctor`
 * bundle. Deliberately excluded from the unauthenticated `/api/ready`
 * response: uptime, memory and platform are fingerprinting material and say
 * nothing about whether the instance can serve a request.
 */
export async function getSystemInfo() {
  const totalMem = totalmem()
  const usedMem = totalMem - freemem()

  return {
    version: await appVersion(),
    nodeVersion: process.version,
    platform: process.platform,
    arch: process.arch,
    uptime: process.uptime(),
    memoryUsage: {
      used: usedMem,
      total: totalMem,
      percentage: Math.round((usedMem / totalMem) * 100),
    },
    deployment: {
      method: (await isRunningInDocker()) ? 'docker' as const : 'standalone' as const,
      isRailway: !!process.env.RAILWAY_ENVIRONMENT_NAME,
    },
  }
}
