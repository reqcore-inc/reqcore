/**
 * User country: the ISO 3166-1 alpha-2 code a person picked on the onboarding
 * page (or later in Account settings), plus the country-based feature switches
 * that hang off it.
 *
 * This is separate from plan entitlements (shared/billing.ts). A plan says what
 * the organisation has paid for; a country rule says whether a feature makes
 * sense, or is allowed, where the user is. The two compose: a feature is
 * available when the tier has it AND the country does not exclude it.
 *
 * An unknown country (null — invited members and SSO-provisioned users, who
 * never pass through onboarding, and accounts from before the question
 * existed) is treated as "no rule applies" by default, so adding a rule never
 * locks out users who simply have not answered yet. A rule marked `strict`
 * inverts that: the feature stays hidden until the user has answered, for
 * surfaces that only make sense in a country you have positively confirmed.
 */
import { COUNTRY_NAMES } from './job-location'

/**
 * Normalise a user-supplied country value to an upper-case alpha-2 code, or
 * null when it is empty. Unknown codes are returned as-is (upper-cased) so the
 * caller can decide whether to reject them; use `isKnownCountryCode` for that.
 */
export function normalizeCountryCode(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim().toUpperCase()
  return trimmed === '' ? null : trimmed
}

/** True when `code` is one of the ISO alpha-2 codes in shared/countries.json. */
export function isKnownCountryCode(code: string | null | undefined): code is string {
  return typeof code === 'string' && Object.prototype.hasOwnProperty.call(COUNTRY_NAMES, code)
}

/**
 * Features that can be switched on or off per country. Add a member here, then
 * a rule in `COUNTRY_FEATURE_RULES`, then gate the surface with
 * `countryHasFeature` (client: `useUserCountry().hasCountryFeature`, server:
 * `assertCountryFeature`).
 */
export type CountryFeature = 'finnImport'

/**
 * One rule per feature. `only` restricts the feature to the listed countries;
 * `except` removes it from the listed countries. A feature with no rule is
 * available everywhere.
 *
 * `strict` additionally denies an unknown country, so `{ only: ['NO'], strict:
 * true }` reads as "Norway and nobody else". Without it, a user who has not
 * answered the onboarding question keeps the feature.
 *
 * Example (not active):
 *   aiScreening: { except: ['CN'] },
 */
export interface CountryFeatureRule {
  only?: readonly string[]
  except?: readonly string[]
  strict?: boolean
}

export const COUNTRY_FEATURE_RULES: Partial<Record<CountryFeature, CountryFeatureRule>> = {
  // FINN is the Norwegian job board; the importer only ever matches ads there,
  // so offering it to a recruiter based anywhere else is noise. Strict: an
  // unconfirmed country is not Norway either, so the box stays hidden.
  finnImport: { only: ['NO'], strict: true },
}

/**
 * Whether `feature` is available to a user based in `country`.
 * `country` is a normalised alpha-2 code or null when the user has not answered.
 */
export function countryHasFeature(country: string | null | undefined, feature: CountryFeature): boolean {
  // Indexed through a string record so the tests can exercise the only/except
  // logic with feature keys that are not in `CountryFeature`.
  const rule = (COUNTRY_FEATURE_RULES as Record<string, CountryFeatureRule | undefined>)[feature]
  if (!rule) return true
  const code = normalizeCountryCode(country)
  if (!code) return !rule.strict
  if (rule.only && !rule.only.includes(code)) return false
  if (rule.except && rule.except.includes(code)) return false
  return true
}

/**
 * Best-effort default for the onboarding question from the browser's region subtag
 * ("nb-NO" → "NO", "en-US" → "US"). Returns null when the language tag carries
 * no region or the region is not a known country.
 */
export function countryFromLanguageTag(tag: string | null | undefined): string | null {
  if (!tag) return null
  const region = tag.split(/[-_]/)[1]
  const code = normalizeCountryCode(region)
  return isKnownCountryCode(code) ? code : null
}
