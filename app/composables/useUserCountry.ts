import type { CountryFeature } from '~~/shared/user-country'
import { countryHasFeature, normalizeCountryCode } from '~~/shared/user-country'
import { countryName } from '~~/shared/job-location'

/**
 * The signed-in user's country (ISO alpha-2, from the sign-up question or
 * Account settings) and the country-based feature switches derived from it.
 *
 * `hasCountryFeature` returns true when no rule exists for the feature; an
 * unknown country keeps the feature unless the rule is `strict` — see
 * shared/user-country.ts. Note that the country reads as unknown while the
 * session is still loading, so a strict surface appears once it resolves.
 * Combine with `usePlanFeature().hasFeature` for surfaces gated by both.
 */
export function useUserCountry() {
  const session = authClient.useSession()

  const country = computed(() => normalizeCountryCode(session.value?.data?.user?.country))
  const name = computed(() => (country.value ? countryName(country.value) : ''))

  function hasCountryFeature(feature: CountryFeature): boolean {
    return countryHasFeature(country.value, feature)
  }

  return { country, countryName: name, hasCountryFeature }
}
