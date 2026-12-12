import { resolveLegalDocumentUrls, type LegalDocumentUrls } from '~~/shared/legal'

/**
 * Server-side legal configuration.
 *
 * Two on-prem defects live here, and both were real bugs rather than polish:
 *
 *  1. The clickwrap linked to reqcore.com's ToS, Privacy Policy and DPA
 *     unconditionally, so a customer's recruiters were shown a vendor's
 *     consumer agreement instead of the contract their employer signed.
 *
 *  2. `requireCurrentLegalAcceptance` runs on *every* authenticated request,
 *     so those recruiters were not merely shown that agreement — they were
 *     blocked from working until they accepted it. On a deployment governed by
 *     a negotiated MSA that is both legally incoherent and, practically, the
 *     first thing an IT director notices.
 */

/** Document URLs for this deployment: operator overrides over hosted defaults. */
export function legalDocumentUrls(): LegalDocumentUrls {
  return resolveLegalDocumentUrls({
    termsOfService: env.LEGAL_TERMS_URL,
    privacyPolicy: env.LEGAL_PRIVACY_URL,
    dataProcessingAgreement: env.LEGAL_DPA_URL,
  })
}

/**
 * Whether this deployment enforces in-app acceptance of Reqcore's documents.
 *
 * Fail-safe default = true. On the hosted product the acceptance row is the
 * only evidence a user agreed to anything, so this must never be disabled by
 * omission or by a typo in a variable name — only by an operator explicitly
 * setting LEGAL_ACCEPTANCE_REQUIRED=false, which is a statement that a signed
 * agreement covers these users instead.
 *
 * Note what this does *not* do: it does not stop acceptance rows being
 * recorded when a user does accept, and it does not delete existing ones. It
 * only stops the gate blocking requests.
 */
export function isLegalAcceptanceRequired(): boolean {
  return env.LEGAL_ACCEPTANCE_REQUIRED !== false
}
