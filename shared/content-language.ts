/**
 * The language an organization writes to candidates in.
 *
 * This is deliberately *not* the visitor's UI locale. A career page, a job ad
 * and the emails that follow from an application are recruiter-authored in one
 * language; the surrounding chrome is translated, the content is not. Two
 * things go wrong when the two are conflated:
 *
 *  - `<html lang>` ends up describing the chrome rather than the prose, so a
 *    Norwegian career page served at `/career/x` claims `lang="en"` (the
 *    default locale) and `lang="es"` at `/es/career/x`. A screen reader then
 *    reads Norwegian through an English or Spanish synthesiser, which is a
 *    WCAG 3.1.1 (Level A) failure — binding in Norway via forskrift om
 *    universell utforming av IKT-løsninger § 4.
 *  - Candidate emails have no request locale to read at all (they are sent
 *    from a cron job or a webhook), so they silently default to English. Two
 *    of them carry legal mechanisms — the referral invite is the GDPR art. 14
 *    notice, and the talent-bank reminder carries the art. 7(3) withdrawal
 *    link — and art. 12(1) requires those be intelligible to the data subject.
 *
 * One field answers both, because it is the same question: what language is
 * this organization's candidate-facing content in?
 */

/**
 * Languages an organization can publish candidate-facing content in.
 *
 * Matches the app's own UI locales, so a content language always has an email
 * catalogue behind it. Adding one here without adding its email strings is
 * caught by tests/unit/candidate-email-locale.test.ts.
 */
export const CONTENT_LANGUAGES = ['en', 'nb', 'de', 'es', 'fr', 'vi'] as const
export type ContentLanguage = (typeof CONTENT_LANGUAGES)[number]

/**
 * Fallback when an org has never chosen one.
 *
 * `satisfies` rather than a type annotation, so this keeps the literal type
 * `'en'`. Widening it to `ContentLanguage` would make every lookup keyed by it
 * — including the guaranteed-present English entry in the email catalogue —
 * come back as possibly-undefined.
 */
export const DEFAULT_CONTENT_LANGUAGE = 'en' satisfies ContentLanguage

/**
 * BCP 47 tag for the `lang` attribute and for `Intl` date formatting.
 *
 * Regioned, because the bare subtag is not enough for either consumer: `nb`
 * leaves a speech synthesiser to guess, and `Intl.DateTimeFormat('nb')` is
 * region-dependent for the ordering it produces.
 */
export const CONTENT_LANGUAGE_TAGS: Record<ContentLanguage, string> = {
  en: 'en-US',
  nb: 'nb-NO',
  de: 'de-DE',
  es: 'es-ES',
  fr: 'fr-FR',
  vi: 'vi-VN',
}

/** Endonyms — a language picker that names languages in another language is a puzzle. */
export const CONTENT_LANGUAGE_NAMES: Record<ContentLanguage, string> = {
  en: 'English',
  nb: 'Norsk bokmål',
  de: 'Deutsch',
  es: 'Español',
  fr: 'Français',
  vi: 'Tiếng Việt',
}

export function isContentLanguage(value: unknown): value is ContentLanguage {
  return typeof value === 'string' && (CONTENT_LANGUAGES as readonly string[]).includes(value)
}

/**
 * Coerce anything stored or supplied into a usable content language.
 *
 * Accepts a regioned tag (`nb-NO`) as well as a bare one, because the value
 * can arrive from a `lang` attribute, an org setting, or an Accept-Language
 * header, and rejecting `nb-NO` for not being `nb` would silently fall back to
 * English — the exact failure this module exists to prevent.
 */
export function resolveContentLanguage(value: unknown): ContentLanguage {
  if (typeof value !== 'string') return DEFAULT_CONTENT_LANGUAGE
  const base = value.trim().toLowerCase().split(/[-_]/)[0]
  return isContentLanguage(base) ? base : DEFAULT_CONTENT_LANGUAGE
}

/** The `lang` attribute value for a career page or job page. */
export function contentLanguageTag(value: unknown): string {
  return CONTENT_LANGUAGE_TAGS[resolveContentLanguage(value)]
}
