import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const {
  getEgressPosture,
  isLifecycleEmailEnabled,
  isOfflineMode,
  isTelemetryEnabled,
  isUpdateCheckEnabled,
} = await import('../../server/utils/offlineMode')

/**
 * OFFLINE_MODE is a claim made to a customer's security reviewer, so what
 * matters is not that the flag exists but that it *wins* — over a configured
 * PostHog key, over lifecycle emails, over anything inherited from a copied
 * .env. A flag that can be silently overridden by other config is worse than
 * no flag: it makes a false statement in a vendor security questionnaire.
 */
describe('restricted egress (OFFLINE_MODE)', () => {
  const originalPostHogKey = process.env.POSTHOG_PUBLIC_KEY

  function stubEnv(overrides: Record<string, unknown> = {}) {
    vi.stubGlobal('env', {
      OFFLINE_MODE: false,
      LIFECYCLE_EMAILS_ENABLED: false,
      ...overrides,
    })
  }

  beforeEach(() => {
    delete process.env.POSTHOG_PUBLIC_KEY
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    if (originalPostHogKey === undefined) delete process.env.POSTHOG_PUBLIC_KEY
    else process.env.POSTHOG_PUBLIC_KEY = originalPostHogKey
  })

  it('is off unless the operator explicitly declares it', () => {
    // Never inferred: a deployment is air-gapped because someone said so, not
    // because an unrelated variable happened to be missing.
    stubEnv()
    expect(isOfflineMode()).toBe(false)

    stubEnv({ OFFLINE_MODE: true })
    expect(isOfflineMode()).toBe(true)
  })

  it('beats a configured PostHog key', () => {
    // The realistic failure: a customer copies a .env from a demo or a staging
    // box. Without this precedence the instance quietly ships events to our
    // analytics vendor from inside their network.
    process.env.POSTHOG_PUBLIC_KEY = 'phc_live_key'

    stubEnv({ OFFLINE_MODE: false })
    expect(isTelemetryEnabled()).toBe(true)

    stubEnv({ OFFLINE_MODE: true })
    expect(isTelemetryEnabled()).toBe(false)
  })

  it('beats an explicitly enabled lifecycle-email setting', () => {
    // Lifecycle emails are egress *and* a disclosure of a user's address to a
    // third party, so OFFLINE_MODE must override an explicit opt-in rather
    // than merely change the default.
    stubEnv({ OFFLINE_MODE: false, LIFECYCLE_EMAILS_ENABLED: true })
    expect(isLifecycleEmailEnabled()).toBe(true)

    stubEnv({ OFFLINE_MODE: true, LIFECYCLE_EMAILS_ENABLED: true })
    expect(isLifecycleEmailEnabled()).toBe(false)
  })

  it('disables the GitHub release check', () => {
    stubEnv({ OFFLINE_MODE: false })
    expect(isUpdateCheckEnabled()).toBe(true)

    stubEnv({ OFFLINE_MODE: true })
    expect(isUpdateCheckEnabled()).toBe(false)
  })

  it('reports outbound: none, which is the auditable claim', () => {
    stubEnv({ OFFLINE_MODE: true })
    expect(getEgressPosture().outbound).toBe('none')

    stubEnv({ OFFLINE_MODE: false })
    expect(getEgressPosture().outbound).toBe('allowed')
  })

  it('names what it suppressed rather than dropping it silently', () => {
    // An operator who set a PostHog key and sees no telemetry needs to know
    // why, and an auditor needs to see the suppression is real config being
    // overridden — not merely config that was never there.
    process.env.POSTHOG_PUBLIC_KEY = 'phc_live_key'
    stubEnv({ OFFLINE_MODE: true, LIFECYCLE_EMAILS_ENABLED: true })

    const posture = getEgressPosture()
    expect(posture.suppressed).toContain('posthog')
    expect(posture.suppressed).toContain('lifecycle-emails')
    expect(posture.suppressed).toContain('github-update-check')
  })

  it('separates suppressed policy from unreachable misconfiguration', () => {
    // Two different problems needing two different actions: we switched
    // PostHog off (policy), while a configured Stripe key simply cannot work
    // on this network (fix your config).
    process.env.POSTHOG_PUBLIC_KEY = 'phc_live_key'
    stubEnv({ OFFLINE_MODE: true, STRIPE_SECRET_KEY: 'sk_live_x' })

    const posture = getEgressPosture()
    expect(posture.suppressed).toContain('posthog')
    expect(posture.unreachable).toContain('stripe')
    expect(posture.suppressed).not.toContain('stripe')
  })

  it('leaves internal-network integrations alone', () => {
    // SMTP is how an air-gapped instance sends mail at all, and OIDC is how
    // its users log in. Both normally point inside the customer's own network,
    // so "disabling egress" must not disable them — that would break the
    // deployment rather than secure it.
    stubEnv({
      OFFLINE_MODE: true,
      SMTP_HOST: 'smtp.internal.example',
      OIDC_DISCOVERY_URL: 'https://keycloak.internal.example/.well-known/openid-configuration',
    })

    const posture = getEgressPosture()
    expect(posture.localOnly).toContain('smtp')
    expect(posture.localOnly).toContain('oidc')
    expect(posture.suppressed).not.toContain('smtp')
    expect(posture.unreachable).not.toContain('smtp')
  })

  it('is consulted by every path that can reach the internet', () => {
    const { readFileSync } = require('node:fs') as typeof import('node:fs')
    const { resolve } = require('node:path') as typeof import('node:path')
    const read = (rel: string) => readFileSync(resolve(__dirname, '../..', rel), 'utf8')

    // Enumerated as a test because the guarantee is "no path is missed", and a
    // new egress path added without a gate is exactly the regression that
    // turns a security-review claim into a false statement.
    expect(read('server/api/updates/version.get.ts')).toMatch(/isUpdateCheckEnabled\(\)/)
    expect(read('server/utils/posthog.ts')).toMatch(/isTelemetryEnabled\(\)/)
    expect(read('server/utils/logger.ts')).toMatch(/isTelemetryEnabled\(\)/)
    // The PostHog reverse proxy is the one route where a browser could make
    // the *server* call out.
    expect(read('server/routes/ingest/[...path].ts')).toMatch(/isOfflineMode\(\)/)
  })
})
