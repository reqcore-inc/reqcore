import { NORWEGIAN_DEMO_ORG_SLUG } from '../../../shared/demo-accounts'
import { isRailwayPreviewEnvironment } from '../../utils/env'

/** Same convention as the English demo seed (DEMO_PASSWORD in seed.ts). */
export const NORWEGIAN_DEMO_DEFAULT_PASSWORD = 'demo1234'
export const NORWEGIAN_DEMO_SEED_CONFIRMATION_VARIABLE = 'NORWEGIAN_DEMO_SEED_CONFIRM'

type SeedEnvironment = Record<string, string | undefined>

export type NorwegianDemoSeedDecision =
  | { action: 'run' }
  | { action: 'skip', reason: string }

/** NORWEGIAN_DEMO_PASSWORD overrides the shared demo default; blank means default. */
export function resolveNorwegianDemoPassword(environment: SeedEnvironment): string {
  const password = environment.NORWEGIAN_DEMO_PASSWORD?.trim()
  return password || NORWEGIAN_DEMO_DEFAULT_PASSWORD
}

/**
 * Production is the only environment whose demo data is worth protecting.
 *
 * Railway PR environments carry NODE_ENV=production because they run the same
 * built image as production, so NODE_ENV alone would lock every preview out of
 * its own demo account. A named preview environment is throwaway by
 * definition — treat it as non-production and let it seed itself.
 */
function isProtectedProductionTarget(environment: SeedEnvironment): boolean {
  const railwayEnvironment = environment.RAILWAY_ENVIRONMENT_NAME?.trim()
  if (isRailwayPreviewEnvironment(railwayEnvironment)) return false

  const normalized = railwayEnvironment?.toLowerCase()
  return environment.NODE_ENV === 'production'
    || normalized === 'production'
    || normalized === 'prod'
}

/** Production reseeds require the operator to name the exact protected target. */
export function assertNorwegianDemoSeedTarget(environment: SeedEnvironment, targetSlug: string): void {
  if (targetSlug !== NORWEGIAN_DEMO_ORG_SLUG) {
    throw new Error(`Avbrutt: forventet demoorganisasjonen ${NORWEGIAN_DEMO_ORG_SLUG}.`)
  }

  if (
    isProtectedProductionTarget(environment)
    && environment[NORWEGIAN_DEMO_SEED_CONFIRMATION_VARIABLE] !== targetSlug
  ) {
    throw new Error(
      `Produksjonsseeding krever ${NORWEGIAN_DEMO_SEED_CONFIRMATION_VARIABLE}=${targetSlug}.`,
    )
  }
}

/**
 * Deploy-time variant used by the Railway pre-deploy hook.
 *
 * `skipUnconfirmed` turns the one recoverable refusal — an unconfirmed
 * production target — into a skip, so a production deploy is not brought down
 * by a demo workspace it was never asked to reseed. Every other refusal still
 * throws: a wrong slug means the caller is pointed at real customer data.
 */
export function resolveNorwegianDemoSeedTarget(
  environment: SeedEnvironment,
  targetSlug: string,
  options: { skipUnconfirmed?: boolean } = {},
): NorwegianDemoSeedDecision {
  if (
    options.skipUnconfirmed
    && targetSlug === NORWEGIAN_DEMO_ORG_SLUG
    && isProtectedProductionTarget(environment)
    && environment[NORWEGIAN_DEMO_SEED_CONFIRMATION_VARIABLE] !== targetSlug
  ) {
    return {
      action: 'skip',
      reason: `Hopper over den norske demokontoen: sett ${NORWEGIAN_DEMO_SEED_CONFIRMATION_VARIABLE}=${targetSlug} for å seede i produksjon.`,
    }
  }

  assertNorwegianDemoSeedTarget(environment, targetSlug)
  return { action: 'run' }
}
