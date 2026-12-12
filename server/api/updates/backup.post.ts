import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

interface BackupResult {
  success: boolean
  message: string
  filename?: string
  /** Number of expired dumps removed by this run. */
  prunedCount?: number
  /** Warning surfaced to the operator; see the retention note below. */
  postRestoreAction?: string
}

const BACKUP_RETENTION_DAYS = 30
const BACKUP_MIN_KEPT = 3

/**
 * Delete dumps older than the retention window, keeping the newest
 * BACKUP_MIN_KEPT regardless of age. Never throws — a pruning failure must not
 * fail the backup the operator actually asked for.
 */
async function pruneOldBackups(dir: string): Promise<number> {
  const { readdir, stat, unlink } = await import('node:fs/promises')
  const { join } = await import('node:path')
  try {
    const names = (await readdir(dir))
      .filter(name => name.startsWith('reqcore-backup-') && name.endsWith('.sql'))

    const entries = await Promise.all(names.map(async (name) => {
      const path = join(dir, name)
      return { path, mtimeMs: (await stat(path)).mtimeMs }
    }))

    // Newest first, so the min-kept slice is the ones worth keeping.
    entries.sort((a, b) => b.mtimeMs - a.mtimeMs)
    const cutoff = Date.now() - BACKUP_RETENTION_DAYS * 24 * 60 * 60 * 1000
    const prunable = entries.slice(BACKUP_MIN_KEPT).filter(entry => entry.mtimeMs < cutoff)

    let pruned = 0
    for (const entry of prunable) {
      try {
        await unlink(entry.path)
        pruned++
      }
      catch { /* another process may have removed it already */ }
    }
    return pruned
  }
  catch {
    return 0
  }
}

/**
 * POST /api/updates/backup
 *
 * Creates a PostgreSQL database backup before applying updates.
 * Backups are stored in /data/backups/ which should be mapped to a
 * Docker volume for persistence. Falls back to /tmp/ if the
 * directory cannot be created.
 *
 * Retention: dumps contain every organization's candidate data, so they are a
 * personal-data store in their own right and cannot accumulate forever
 * (Art. 5(1)(e)). Each run prunes dumps older than BACKUP_RETENTION_DAYS,
 * always keeping the BACKUP_MIN_KEPT most recent so a rarely-updated instance
 * is never left with nothing to restore from. DATA-RETENTION.md documents this
 * as the rotation schedule it refers to.
 *
 * Restoring a dump resurrects candidates that were erased after it was taken.
 * The response carries `postRestoreAction` to say so; re-run the retention
 * cleanup after any restore.
 *
 * Requires authentication (owner only).
 */
export default defineEventHandler(async (event) => {
  await requirePermission(event, { organization: ['delete'] })

  const { mkdir, writeFile, unlink } = await import('node:fs/promises')
  const { join } = await import('node:path')
  const backupDir = '/data/backups'
  let effectiveDir = backupDir
  try {
    await mkdir(backupDir, { recursive: true })
    // Probe actual write access — mkdir succeeds even on read-only mounts
    const probe = join(backupDir, `.probe-${Date.now()}`)
    await writeFile(probe, '')
    await unlink(probe)
  }
  catch {
    // Fall back to /tmp if /data/backups is not writable (e.g. non-Docker)
    effectiveDir = '/tmp'
  }

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-')
  const filename = `reqcore-backup-${timestamp}.sql`
  const backupPath = `${effectiveDir}/${filename}`

  try {
    // Extract connection details from DATABASE_URL
    const dbUrl = new URL(env.DATABASE_URL)
    const host = dbUrl.hostname
    const port = dbUrl.port || '5432'
    const user = dbUrl.username
    const database = dbUrl.pathname.slice(1)

    // Build a minimal env for pg_dump (see server/utils/pgDumpEnv.ts).
    // Spreading process.env would expose every secret in the parent process
    // (BETTER_AUTH_SECRET, S3_SECRET_KEY, OAuth credentials, etc.) to the
    // child — and any of them could leak through pg_dump's stderr or a libpq
    // diagnostic. The allowlist forwards only what pg_dump actually needs.
    await execFileAsync(
      'pg_dump',
      ['-h', host, '-p', port, '-U', user, '-d', database, '--no-owner', '--no-acl', '-f', backupPath],
      {
        timeout: 300_000,
        env: buildPgDumpEnv(process.env, dbUrl.password),
      },
    )

    const pruned = await pruneOldBackups(effectiveDir)
    logInfo('backup.created', {
      directory: effectiveDir,
      retention_days: BACKUP_RETENTION_DAYS,
      pruned_count: pruned,
    })

    return {
      success: true,
      message: `Database backup created successfully at ${backupPath}`,
      filename,
      prunedCount: pruned,
      postRestoreAction: 'Re-run the retention cleanup after restoring this dump — it predates any erasure performed since, and restoring it would otherwise resurrect erased candidates.',
    } satisfies BackupResult
  }
  catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error'
    return {
      success: false,
      message: `Backup failed: ${message}. You can create a manual backup using: docker compose exec db pg_dump -U reqcore reqcore > backup.sql`,
    } satisfies BackupResult
  }
})
