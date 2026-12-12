import { describe, expect, it } from 'vitest'
import {
  NORWEGIAN_DEMO_DEFAULT_PASSWORD,
  assertNorwegianDemoSeedTarget,
  resolveNorwegianDemoPassword,
  resolveNorwegianDemoSeedTarget,
} from '../../server/scripts/seed-data/norwegian-demo-safety'
import { NORWEGIAN_DEMO_ORG_SLUG } from '../../shared/demo-accounts'

const SLUG = NORWEGIAN_DEMO_ORG_SLUG

describe('norwegian demo seed safety', () => {
  it('seeds Railway preview environments without a confirmation', () => {
    // Railway PR environments run the production build, so NODE_ENV alone must
    // not lock them out — that is what left demokonto@ unseeded in PR envs.
    for (const name of ['pr-264', 'PR-264', 'preview-feature']) {
      expect(() => assertNorwegianDemoSeedTarget(
        { NODE_ENV: 'production', RAILWAY_ENVIRONMENT_NAME: name },
        SLUG,
      )).not.toThrow()
    }
  })

  it('still requires a confirmation on production', () => {
    for (const environment of [
      { NODE_ENV: 'production' },
      { RAILWAY_ENVIRONMENT_NAME: 'production' },
      { RAILWAY_ENVIRONMENT_NAME: 'prod' },
    ]) {
      expect(() => assertNorwegianDemoSeedTarget(environment, SLUG))
        .toThrow(/NORWEGIAN_DEMO_SEED_CONFIRM/)
    }

    expect(() => assertNorwegianDemoSeedTarget(
      { NODE_ENV: 'production', NORWEGIAN_DEMO_SEED_CONFIRM: SLUG },
      SLUG,
    )).not.toThrow()
  })

  it('refuses any slug but the demo organization', () => {
    expect(() => assertNorwegianDemoSeedTarget({}, 'kundeorganisasjonen'))
      .toThrow(/demoorganisasjonen/)
  })

  it('runs the seed in preview and confirmed production', () => {
    expect(resolveNorwegianDemoSeedTarget(
      { NODE_ENV: 'production', RAILWAY_ENVIRONMENT_NAME: 'pr-264' },
      SLUG,
      { skipUnconfirmed: true },
    )).toEqual({ action: 'run' })

    expect(resolveNorwegianDemoSeedTarget(
      { NODE_ENV: 'production', NORWEGIAN_DEMO_SEED_CONFIRM: SLUG },
      SLUG,
      { skipUnconfirmed: true },
    )).toEqual({ action: 'run' })
  })

  it('skips rather than failing an unconfirmed production deploy', () => {
    const decision = resolveNorwegianDemoSeedTarget(
      { NODE_ENV: 'production', RAILWAY_ENVIRONMENT_NAME: 'production' },
      SLUG,
      { skipUnconfirmed: true },
    )
    expect(decision.action).toBe('skip')

    // Without the deploy flag an operator running it by hand still gets the error.
    expect(() => resolveNorwegianDemoSeedTarget(
      { NODE_ENV: 'production', RAILWAY_ENVIRONMENT_NAME: 'production' },
      SLUG,
    )).toThrow(/NORWEGIAN_DEMO_SEED_CONFIRM/)
  })

  it('never skips a wrong target, deploy flag or not', () => {
    expect(() => resolveNorwegianDemoSeedTarget(
      { NODE_ENV: 'production' },
      'kundeorganisasjonen',
      { skipUnconfirmed: true },
    )).toThrow(/demoorganisasjonen/)
  })

  it('hands out demo1234 unless overridden', () => {
    expect(resolveNorwegianDemoPassword({})).toBe(NORWEGIAN_DEMO_DEFAULT_PASSWORD)
    expect(resolveNorwegianDemoPassword({ NORWEGIAN_DEMO_PASSWORD: '  ' })).toBe(NORWEGIAN_DEMO_DEFAULT_PASSWORD)
    expect(resolveNorwegianDemoPassword({ NORWEGIAN_DEMO_PASSWORD: ' hemmelig ' })).toBe('hemmelig')
  })
})
