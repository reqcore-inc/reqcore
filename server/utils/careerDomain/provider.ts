import { createRailwayProvider } from './railway'
import { createManualProvider } from './manual'
import type { CareerDomainProvider } from './types'
import { isRailwayPreviewEnvironment } from '../../../shared/board-syndication'
import type { CareerDomainProviderKind } from '../../../shared/career-domain'

export type CareerDomainUnavailableReason = 'preview' | 'unconfigured'

export type CareerDomainProviderAvailability =
  | { provider: CareerDomainProvider, reason: null }
  | { provider: null, reason: CareerDomainUnavailableReason }

/**
 * Which provider this instance uses, from its environment.
 *
 * - A Railway PR environment inherits production's `RAILWAY_API_TOKEN`, and
 *   registering a customer's domain on a throwaway service would steal it
 *   from production. Previews get no provider at all.
 * - `RAILWAY_API_TOKEN` plus the ids Railway injects → Railway.
 * - `CUSTOM_DOMAIN_CNAME_TARGET` → the operator's own proxy.
 * - Neither → the feature is off, and the settings page says so.
 */
export function careerDomainProviderAvailability(): CareerDomainProviderAvailability {
  if (env.RAILWAY_GIT_PR_NUMBER || isRailwayPreviewEnvironment(env.RAILWAY_ENVIRONMENT_NAME)) {
    return { provider: null, reason: 'preview' }
  }

  const token = env.RAILWAY_API_TOKEN
  if (token) {
    const { RAILWAY_PROJECT_ID: projectId, RAILWAY_ENVIRONMENT_ID: environmentId, RAILWAY_SERVICE_ID: serviceId } = env
    if (projectId && environmentId && serviceId) {
      return { provider: createRailwayProvider({ token, projectId, environmentId, serviceId }), reason: null }
    }
    console.warn('[Reqcore] RAILWAY_API_TOKEN is set but RAILWAY_PROJECT_ID / RAILWAY_ENVIRONMENT_ID / RAILWAY_SERVICE_ID are not; custom domains are off.')
  }

  if (env.CUSTOM_DOMAIN_CNAME_TARGET) {
    return { provider: createManualProvider(env.CUSTOM_DOMAIN_CNAME_TARGET), reason: null }
  }

  return { provider: null, reason: 'unconfigured' }
}

/** The provider a stored domain was registered with, if this instance still has it. */
export function careerDomainProviderOfKind(kind: CareerDomainProviderKind): CareerDomainProvider | null {
  const { provider } = careerDomainProviderAvailability()
  return provider?.kind === kind ? provider : null
}
