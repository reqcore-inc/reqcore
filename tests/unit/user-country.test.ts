import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  COUNTRY_FEATURE_RULES,
  countryFromLanguageTag,
  countryHasFeature,
  isKnownCountryCode,
  normalizeCountryCode,
} from '../../shared/user-country'

const read = (rel: string) => readFileSync(resolve(__dirname, '../..', rel), 'utf8')

/**
 * The country a user picks at sign-up is stored on the user row and drives
 * country-based feature switches. The value must be a normalised ISO alpha-2
 * code everywhere, and an unanswered country must never lock a feature.
 */
describe('user country', () => {
  it('normalises to upper-case alpha-2 and treats blanks as unanswered', () => {
    expect(normalizeCountryCode(' no ')).toBe('NO')
    expect(normalizeCountryCode('')).toBeNull()
    expect(normalizeCountryCode('   ')).toBeNull()
    expect(normalizeCountryCode(null)).toBeNull()
    expect(normalizeCountryCode(undefined)).toBeNull()
    expect(normalizeCountryCode(42)).toBeNull()
  })

  it('only accepts codes from the shared country list', () => {
    expect(isKnownCountryCode('NO')).toBe(true)
    expect(isKnownCountryCode('US')).toBe(true)
    expect(isKnownCountryCode('XX')).toBe(false)
    expect(isKnownCountryCode('no')).toBe(false)
    expect(isKnownCountryCode(null)).toBe(false)
  })

  it('derives a default from the browser region subtag', () => {
    expect(countryFromLanguageTag('nb-NO')).toBe('NO')
    expect(countryFromLanguageTag('en_US')).toBe('US')
    expect(countryFromLanguageTag('en')).toBeNull()
    expect(countryFromLanguageTag('xx-ZZ')).toBeNull()
    expect(countryFromLanguageTag(undefined)).toBeNull()
  })

  it('applies only/except rules and defaults to available', () => {
    type Feature = 'a' | 'b' | 'c' | 'd'
    const rules: Record<Feature, { only?: readonly string[], except?: readonly string[], strict?: boolean }> = {
      a: { only: ['NO', 'SE'] },
      b: { except: ['US'] },
      c: {},
      d: { only: ['NO'], strict: true },
    }
    const has = (country: string | null, f: Feature) => {
      const original = { ...COUNTRY_FEATURE_RULES }
      Object.assign(COUNTRY_FEATURE_RULES, rules)
      try {
        return countryHasFeature(country, f as never)
      }
      finally {
        for (const k of Object.keys(COUNTRY_FEATURE_RULES)) delete (COUNTRY_FEATURE_RULES as Record<string, unknown>)[k]
        Object.assign(COUNTRY_FEATURE_RULES, original)
      }
    }
    expect(has('NO', 'a')).toBe(true)
    expect(has('no', 'a')).toBe(true)
    expect(has('US', 'a')).toBe(false)
    expect(has('US', 'b')).toBe(false)
    expect(has('NO', 'b')).toBe(true)
    expect(has('US', 'c')).toBe(true)
    // Unanswered country never blocks a feature, unless the rule is strict.
    expect(has(null, 'a')).toBe(true)
    expect(has('', 'b')).toBe(true)
    expect(has(null, 'd')).toBe(false)
    expect(has('NO', 'd')).toBe(true)
    expect(has('SE', 'd')).toBe(false)
    // No rule at all → available.
    expect(countryHasFeature('US', 'unknown' as never)).toBe(true)
  })

  it('restricts the FINN importer to Norway on the job wizard', () => {
    expect(COUNTRY_FEATURE_RULES.finnImport).toEqual({ only: ['NO'], strict: true })
    expect(countryHasFeature('NO', 'finnImport')).toBe(true)
    expect(countryHasFeature('SE', 'finnImport')).toBe(false)
    // Strict: invited members and pre-question accounts have no country, and
    // an unconfirmed country is not Norway, so the box stays hidden for them.
    expect(countryHasFeature(null, 'finnImport')).toBe(false)
    expect(countryHasFeature('', 'finnImport')).toBe(false)

    const wizard = read('app/pages/dashboard/jobs/new.vue')
    expect(wizard).toMatch(/hasCountryFeature\('finnImport'\)/)
    expect(wizard).toMatch(/v-if="!isTestMode && canImportFromFinn"/)
  })

  it('is stored on the user row and validated on create and update', () => {
    expect(read('server/database/schema/auth.ts')).toMatch(/country: text\('country'\)/)
    const auth = read('server/utils/auth.ts')
    expect(auth).toMatch(/additionalFields:\s*\{\s*country:/)
    // Both hooks funnel through the same validator so a hand-crafted request
    // cannot store an arbitrary string via either path.
    expect(auth.match(/validateUserCountryInput\(/g)?.length).toBe(3)
    expect(auth).toMatch(/INVALID_COUNTRY/)
  })

  it('is asked once, on the onboarding page, and editable in settings', () => {
    // Sign-up no longer asks: social/OIDC accounts never see that form, so the
    // question lives on the one screen every new workspace passes through.
    const signUp = read('app/pages/auth/sign-up.vue')
    expect(signUp).not.toMatch(/country/i)

    const welcome = read('app/pages/onboarding/welcome.vue')
    expect(welcome).toMatch(/needsCountry/)
    expect(welcome).toMatch(/isCountryStep/)
    expect(welcome).toMatch(/authClient\.updateUser\(\{ country: country\.value \}\)/)
    // Required: the step advances only through the save, and the skip control
    // and keyboard auto-advance both bail out while it is showing.
    // (The AI-Free step is required too, so both share `isRequiredStep`.)
    expect(welcome).toMatch(/const isRequiredStep = computed\(\(\) => isCountryStep\.value \|\|/)
    expect(welcome).toMatch(/function skip\(\) \{\n\s*if \(isRequiredStep\.value/)
    expect(welcome).toMatch(/isKnownCountryCode\(country\.value\)/)
    expect(welcome).toMatch(/v-if="isCountryStep"/)

    // The old fallback on create-org is gone — one place asks, not two.
    expect(read('app/pages/onboarding/create-org.vue')).not.toMatch(/country/i)

    const account = read('app/pages/dashboard/settings/account.vue')
    expect(account).toMatch(/v-model="profileCountry"/)
    expect(account).toMatch(/country: profileCountry\.value/)
  })
})
