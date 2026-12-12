import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const read = (rel: string) => readFileSync(resolve(__dirname, '../..', rel), 'utf8')

/**
 * Until the stdout sink existed, every structured log in the app went to
 * exactly one place: PostHog, over OTLP, and only when POSTHOG_PUBLIC_KEY was
 * set. On a customer's own deployment that means the logs went *nowhere*.
 * Diagnosing an instance we cannot see, without application logs, is guesswork
 * — and a regulated shop will not accept "our analytics vendor has them".
 */
describe('JSON log sink', () => {
  let written: string[] = []
  let restore: (() => void) | undefined

  function loadLogger(overrides: Record<string, unknown>) {
    vi.resetModules()
    vi.stubGlobal('env', { LOG_FORMAT: 'pretty', LOG_LEVEL: 'info', ...overrides })
    return import('../../server/utils/logger')
  }

  beforeEach(() => {
    written = []
    const original = process.stdout.write.bind(process.stdout)
    process.stdout.write = ((chunk: string | Uint8Array) => {
      written.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString())
      return true
    }) as typeof process.stdout.write
    restore = () => { process.stdout.write = original }
  })

  afterEach(() => {
    restore?.()
    vi.unstubAllGlobals()
    vi.resetModules()
  })

  it('writes nothing to stdout by default', async () => {
    // `pretty` is the default so local development keeps its readable console
    // and the hosted deployment's behaviour is unchanged.
    const { logInfo, resetLogSinkCache } = await loadLogger({ LOG_FORMAT: 'pretty' })
    resetLogSinkCache()
    logInfo('test.event', { org_id: 'org_1' })
    expect(written.join('')).toBe('')
  })

  it('writes one parseable JSON object per line when enabled', async () => {
    // One object per line, not pretty-printed: every container log pipeline
    // splits on newlines, and a multi-line record arrives as several broken
    // ones.
    const { logInfo, resetLogSinkCache } = await loadLogger({ LOG_FORMAT: 'json' })
    resetLogSinkCache()
    logInfo('candidate.imported', { org_id: 'org_1', count: 3 })

    const lines = written.join('').trim().split('\n')
    expect(lines).toHaveLength(1)

    const record = JSON.parse(lines[0]!)
    expect(record.msg).toBe('candidate.imported')
    expect(record.level).toBe('info')
    expect(record.org_id).toBe('org_1')
    expect(record.count).toBe(3)
    // Field names in the widely-supported subset, so this parses in Loki,
    // Elastic and Splunk with no custom pipeline.
    expect(record.ts).toMatch(/^\d{4}-\d{2}-\d{2}T/)
    expect(record.service).toBe('reqcore')
    expect(record.version).toBeTruthy()
  })

  it('records the severity of each level', async () => {
    const { logWarn, logError, resetLogSinkCache } = await loadLogger({ LOG_FORMAT: 'json' })
    resetLogSinkCache()
    logWarn('a')
    logError('b')

    const levels = written.join('').trim().split('\n').map(l => JSON.parse(l).level)
    expect(levels).toEqual(['warn', 'error'])
  })

  it('suppresses debug unless the level is turned down', async () => {
    const quiet = await loadLogger({ LOG_FORMAT: 'json', LOG_LEVEL: 'info' })
    quiet.resetLogSinkCache()
    quiet.logDebug('noisy')
    expect(written.join('')).toBe('')

    written = []
    const verbose = await loadLogger({ LOG_FORMAT: 'json', LOG_LEVEL: 'debug' })
    verbose.resetLogSinkCache()
    verbose.logDebug('noisy')
    expect(JSON.parse(written.join('').trim()).level).toBe('debug')
  })

  it('never lets a logging failure break the caller', async () => {
    // Logging is not the operation the user asked for. A circular attribute
    // (or a closed stdout) must not propagate out of logInfo.
    const { logInfo, resetLogSinkCache } = await loadLogger({ LOG_FORMAT: 'json' })
    resetLogSinkCache()
    const circular: Record<string, unknown> = {}
    circular.self = circular
    expect(() => logInfo('bad', circular as never)).not.toThrow()
  })

  it('is independent of the PostHog exporter', async () => {
    // Hosted sends to PostHog, on-prem writes to stdout, and a deployment that
    // wants both gets both. Coupling them would mean an on-prem instance had
    // to configure our analytics vendor to get its own logs.
    const logger = read('server/utils/logger.ts')
    expect(logger).toMatch(/writeStdout\('info'/)
    expect(logger).toMatch(/writeStdout\('error'/)
    // The stdout writes sit before the OTel emit, so they still happen when no
    // provider was ever initialised.
    const infoBody = logger.slice(logger.indexOf('export function logInfo'))
    expect(infoBody.indexOf('writeStdout')).toBeLessThan(infoBody.indexOf('getLogger()'))
  })
})

/**
 * The doctor bundle is emailed off the customer's host. Leaking a secret into
 * it is a security incident for them, not a cosmetic bug.
 */
describe('reqcorectl support bundle', () => {
  const script = read('reqcorectl')

  it('collects environment key names, never values', () => {
    // No allowlist of "safe" values: every such list eventually grows an entry
    // that turns out to carry a secret. Names alone answer the question that
    // matters — "is OIDC_CLIENT_SECRET set?".
    // The extraction keeps only the capture group before `=`, so the value
    // never reaches the file in the first place.
    expect(script).toContain('[A-Za-z_][A-Za-z0-9_]*\\)=.*/\\1/p')
    expect(script).toMatch(/key names answer 'is it/)
    // And the same is done for the container's own environment, which can
    // carry config injected by an orchestrator that .env never mentions.
    expect(script).toMatch(/dc exec -T "\$APP_SERVICE" env .*sed -n/)
  })

  it('verifies its own output before handing over the archive', () => {
    // Belt and braces: the collectors are written not to emit values, but a
    // future collector added carelessly must not be able to leak one.
    expect(script).toMatch(/BETTER_AUTH_SECRET/)
    expect(script).toMatch(/grep -rqF/)
    expect(script).toMatch(/REDACTED:/)
  })

  it('refuses to call an empty pg_dump a backup', () => {
    // pg_dump can exit 0 having written nothing (wrong database name). A
    // zero-byte "backup" is the single worst artefact this tool could produce.
    expect(script).toMatch(/refusing to record this as a backup/)
  })

  it('treats a broken-but-present MinIO as a hard failure', () => {
    // Distinguishable from external S3, which is a supported topology. The
    // original implementation could not tell them apart and would silently
    // write a backup containing no candidate documents at all.
    expect(script).toMatch(/refusing to write a backup with no object storage in it/)
  })

  it('verifies checksums before a restore overwrites anything', () => {
    expect(script).toMatch(/refusing to restore a corrupt backup/)
    expect(script).toMatch(/sha256sum -c/)
  })

  it('does not silently overwrite the live .env during a restore', () => {
    // The .env on this host may legitimately differ (different hostname), and
    // clobbering it can lock the customer out of their own instance.
    expect(script).toMatch(/\.env\.from-backup/)
  })

  it('requires typed confirmation for a restore unless automated', () => {
    expect(script).toMatch(/REQCORE_ASSUME_YES/)
    expect(script).toMatch(/Type RESTORE to continue/)
  })
})
