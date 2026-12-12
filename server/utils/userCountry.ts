import type { CountryFeature } from '../../shared/user-country'
import { countryHasFeature, normalizeCountryCode } from '../../shared/user-country'

/**
 * Country of the user behind a session, as stored on the `user` row
 * (ISO alpha-2 or null when they have not answered).
 *
 * Usage: `const country = sessionCountry(session)` after `requireAuth(event)`.
 */
export function sessionCountry(session: { user: { country?: string | null } }): string | null {
  return normalizeCountryCode(session.user.country)
}

/**
 * Throw 403 when the user's country excludes `feature`. Mirrors
 * `assertTierFeature` in billing/plan.ts; call both when a surface is gated on
 * plan and country.
 */
export function assertCountryFeature(
  session: { user: { country?: string | null } },
  feature: CountryFeature,
): void {
  const country = sessionCountry(session)
  if (countryHasFeature(country, feature)) return
  throw createError({
    statusCode: 403,
    statusMessage: 'This feature is not available in your country',
    data: { code: 'COUNTRY_FEATURE_UNAVAILABLE', feature, country },
  })
}
