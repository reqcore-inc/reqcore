/**
 * Declare the language of recruiter-authored content on a candidate-facing page.
 *
 * `app/app.vue` sets `<html lang>` from the i18n locale, which is right for the
 * app and marketing pages — there the chrome *is* the content. It is wrong for
 * `/career/**` and `/jobs/**`: those serve one recruiter-authored text under
 * every locale prefix, so a Norwegian career page would otherwise claim
 * `lang="en"` at `/career/x` and `lang="es"` at `/es/career/x`, and a screen
 * reader would read Norwegian through the wrong synthesiser. That is a WCAG
 * 3.1.1 (Level A) failure, and Level AA is legally binding for Norwegian
 * public-facing sites under forskrift om universell utforming av
 * IKT-løsninger § 4.
 *
 * Pass the BCP 47 tag the API resolved from the org's content language. Passing
 * `null`/`undefined` — the org never chose one — leaves app.vue's locale-based
 * value in place, which is no worse than the previous behaviour.
 *
 * This registers after app.vue's `useHead`, so it wins on `lang` while leaving
 * `dir` and every other head entry untouched.
 */
export function useContentLanguage(lang: MaybeRefOrGetter<string | null | undefined>) {
  useHead(() => {
    const value = toValue(lang)
    return value ? { htmlAttrs: { lang: value } } : {}
  })
}
