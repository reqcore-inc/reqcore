import { afterEach, describe, expect, it, vi } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { hasEnterpriseLayer } from '../edition'

const ROOT = resolve(__dirname, '../..')
const read = (rel: string) => readFileSync(resolve(ROOT, rel), 'utf8')

/**
 * `/api/ready` is the contract everything downstream is built on: the
 * container healthcheck, CI's release gate, `reqcorectl` waiting out a
 * restore, and an operator on the phone. Before it existed, CI asserted
 * readiness by grepping container logs for a startup message — which passed
 * or failed on log wording that nothing protected.
 *
 * These tests defend the properties that make it usable as a gate, since each
 * one has a failure mode that is silent rather than loud.
 */
describe('readiness endpoint', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetModules()
  })

  it('is unauthenticated, because the callers cannot authenticate', () => {
    // A container healthcheck, a load balancer and CI have no session. A
    // readiness probe behind requireAuth is the reason CI was grepping logs.
    const ready = read('server/api/ready.get.ts')
    const health = read('server/api/health.get.ts')
    expect(ready).not.toMatch(/requireAuth|requirePermission/)
    expect(health).not.toMatch(/requireAuth|requirePermission/)
  })

  it('returns 503 while degraded, so it can gate a deploy', () => {
    // A probe that always answers 200 with a status field in the body is not
    // a gate: `curl -f` and every orchestrator ignore the body.
    expect(read('server/api/ready.get.ts')).toMatch(/setResponseStatus\(event, 503\)/)
  })

  it('is never cached', () => {
    // A stale 200 from a proxy is precisely the wrong answer during an
    // incident, and the caller has no way to tell it was stale.
    expect(read('server/api/ready.get.ts')).toMatch(/'Cache-Control', 'no-store'/)
  })

  it('keeps liveness free of I/O', () => {
    // /api/health must not touch the database. A liveness probe that fails on
    // a brief DB blip gets a healthy container killed, and the restart storm
    // turns a recoverable incident into an outage.
    const health = read('server/api/health.get.ts')
    expect(health).not.toMatch(/checkDatabase|checkStorage|getReadiness|db\./)
    expect(health).toMatch(/appVersion\(\)/)
  })

  it('is exempt from rate limiting', () => {
    // Probes poll on a fixed interval and cannot back off; rate-limiting them
    // yields a 429 during the incident the probe exists to detect. Worse, the
    // limiter is per-IP and in-process, so every probe shares one bucket.
    const middleware = read('server/middleware/api-rate-limit.ts')
    expect(middleware).toMatch(/PROBE_PATHS/)
    expect(middleware).toMatch(/'\/api\/health', '\/api\/ready'/)
    expect(middleware).toMatch(/if \(PROBE_PATHS\.has\(path\)\) return/)
  })

  it('has exactly one implementation of each probe', () => {
    // The value of a readiness check is that CI, the healthcheck, the admin
    // panel and the doctor bundle agree on what "ready" means. Duplicated
    // probe logic drifts, and the disagreement shows up as an outage that
    // "passed the health check".
    const status = read('server/api/updates/system.get.ts')
    expect(status).toMatch(/checkDatabase\(\)/)
    expect(status).toMatch(/checkStorage\(\)/)
    expect(status).not.toMatch(/HeadBucketCommand/)
    expect(status).not.toMatch(/SELECT 1/)
  })

  it('bounds every probe, so the endpoint answers even when a dependency hangs', () => {
    // A stopped MinIO makes the AWS SDK retry for minutes and an unreachable
    // Postgres host blocks on TCP connect — both leave the healthcheck and
    // every poller with no answer at all, holding a worker open. "Slow" and
    // "down" are the same answer to the only question being asked.
    const util = read('server/utils/systemStatus.ts')
    expect(util).toMatch(/PROBE_TIMEOUT_MS/)
    expect(util).toMatch(/Promise\.race/)
  })

  it('compares bundled migrations against the applied ledger', () => {
    // The dangerous state a `SELECT 1` misses entirely: database reachable,
    // schema older than the code querying it.
    const util = read('server/utils/systemStatus.ts')
    expect(util).toMatch(/drizzle\.__drizzle_migrations/)
    expect(util).toMatch(/applied < bundled/)

    // And the directory it counts must be the one the boot migrator applies,
    // or the comparison is between unrelated numbers.
    expect(util).toMatch(/'\.\/server\/database\/migrations'/)
    expect(read('server/plugins/migrations.ts'))
      .toMatch(/migrationsFolder: '\.\/server\/database\/migrations'/)

    // Sanity check that the path resolves to real migrations in this repo.
    const files = readdirSync(resolve(ROOT, 'server/database/migrations'))
    expect(files.filter(f => f.endsWith('.sql')).length).toBeGreaterThan(0)
  })

  it('redacts credentials out of failure reasons', async () => {
    // /api/ready is unauthenticated and doctor bundles get emailed around,
    // while Postgres driver errors happily embed the DSN — password included.
    vi.stubGlobal('db', {
      execute: () => Promise.reject(
        new Error('connect ECONNREFUSED postgresql://reqcore:s3cr3tpassword@db:5432/reqcore'),
      ),
    })
    const { checkDatabase } = await import('../../server/utils/systemStatus')
    const result = await checkDatabase()

    expect(result.ok).toBe(false)
    expect(result.error).not.toContain('s3cr3tpassword')
    expect(result.error).toContain('[redacted-url]')
  })

  it('still says something useful when the error carries no message', async () => {
    // The AWS SDK's connection failures often have an empty `message` and put
    // the useful part in `name`/`code`/`errors`. A blank reason in a support
    // bundle costs a round trip, which on-prem is a day.
    const err = Object.assign(new Error(''), {
      name: 'AggregateError',
      errors: [Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:9000'), { code: 'ECONNREFUSED' })],
    })
    vi.stubGlobal('db', { execute: () => Promise.reject(err) })
    const { checkDatabase } = await import('../../server/utils/systemStatus')
    const result = await checkDatabase()

    expect(result.ok).toBe(false)
    expect(result.error).toBeTruthy()
    expect(result.error).toContain('ECONNREFUSED')
  })
})

/**
 * The compose healthcheck and CI gate are only worth having if they actually
 * point at the readiness endpoint.
 */
describe('deployment wiring', () => {
  it('healthchecks the app service in both compose files', () => {
    for (const file of ['docker-compose.yml', 'docker-compose.production.yml']) {
      const compose = read(file)
      expect(compose, file).toMatch(/\/api\/ready/)
      // start_period covers the boot migrator, which on a cold database
      // applies the full ledger before the port opens. Without it the
      // container is marked unhealthy and restarted mid-migration.
      expect(compose, file).toMatch(/start_period:/)
    }
  })

  it('pins the customer-facing image to an explicit version', () => {
    // With a floating tag any `up -d` or host reboot can move a customer onto
    // a build they never chose, at a moment nobody is watching.
    const prod = read('docker-compose.production.yml')
    expect(prod).toMatch(/ghcr\.io\/reqcore-inc\/reqcore:\$\{REQCORE_VERSION/)
    expect(prod).not.toMatch(/reqcore:latest/)
  })

  // Publishing and release verification are private-repository workflows,
  // absent from the public Community Edition (scripts/community-edition.sh).
  it.skipIf(!hasEnterpriseLayer)('publishes to a literal image name, not one derived from the repo', () => {
    // The repo was renamed once already and the published image name followed
    // it, which is what broke every existing install.
    const publish = read('.github/workflows/docker-publish.yml')
    expect(publish).toMatch(/^\s+ghcr\.io\/reqcore-inc\/reqcore$/m)
    expect(publish).not.toMatch(/ghcr\.io\/\$\{\{ github\.repository \}\}/)
  })

  it.skipIf(!hasEnterpriseLayer)('gates releases on /api/ready rather than on log wording', () => {
    const verification = read('.github/workflows/release-verification.yml')
    expect(verification).toMatch(/\/api\/ready/)
    expect(verification).not.toMatch(/Database migrations applied successfully/)
  })
})
