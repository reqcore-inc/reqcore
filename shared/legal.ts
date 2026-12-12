/**
 * Versions of the legal documents users accept at sign-up.
 *
 * These strings are the *contract*: a `legal_acceptance` row saying "v1.0" is
 * only evidence if v1.0 means one fixed text. When you change the terms, the
 * DPA or the privacy policy in reqcore-web, bump the version here **in the same
 * change** and leave the old text in git history. A version that silently
 * covers three different texts over time is worse than no record at all.
 *
 * See LEGAL-REVIEW.md in reqcore-web for the re-acceptance policy on material
 * changes.
 */
export const LEGAL_DOCUMENT_VERSIONS = {
  // These must match the `**Version:**` line of the corresponding document
  // published at LEGAL_DOCUMENT_URLS. Before bumping one, confirm the new text
  // is merged and deployed in reqcore-web — an acceptance row pointing at a
  // version nobody can read is not evidence of anything.
  termsOfService: '1.1',
  privacyPolicy: '1.1',
  dataProcessingAgreement: '1.1',
} as const

export type LegalDocument = keyof typeof LEGAL_DOCUMENT_VERSIONS

/**
 * Single string recorded against an acceptance, so one column captures exactly
 * which combination of documents was shown. Format: `tos@1.0,privacy@1.0,dpa@1.0`.
 */
export const CURRENT_LEGAL_VERSION = [
  `tos@${LEGAL_DOCUMENT_VERSIONS.termsOfService}`,
  `privacy@${LEGAL_DOCUMENT_VERSIONS.privacyPolicy}`,
  `dpa@${LEGAL_DOCUMENT_VERSIONS.dataProcessingAgreement}`,
].join(',')

/**
 * Public URLs of the documents, for links in the sign-up clickwrap.
 *
 * These are the *hosted* documents — the defaults for Reqcore Cloud, which is
 * the deployment they actually govern.
 */
export const LEGAL_DOCUMENT_URLS = {
  termsOfService: 'https://reqcore.com/docs/legal/terms-of-service',
  privacyPolicy: 'https://reqcore.com/docs/legal/privacy-policy',
  dataProcessingAgreement: 'https://reqcore.com/docs/legal/data-processing-agreement',
} as const

export type LegalDocumentUrls = Record<LegalDocument, string>

/**
 * Overlay operator-supplied document URLs on the hosted defaults.
 *
 * On a self-hosted deployment the governing agreement is the customer's own
 * signed contract, not Reqcore's published terms, so an operator must be able
 * to point the clickwrap at their own documents (LEGAL_TERMS_URL,
 * LEGAL_PRIVACY_URL, LEGAL_DPA_URL). Linking a customer's staff to a vendor's
 * consumer ToS is not a cosmetic wart: it is the kind of detail that surfaces
 * in a procurement review as evidence the product was never intended to run
 * inside someone else's compliance perimeter.
 *
 * Pure and override-by-key, so a deployment can replace one document and
 * inherit the rest — and so a blank env var can never blank out a link
 * (an empty href is worse than pointing at the wrong document: it evidences
 * that the user was shown nothing).
 */
export function resolveLegalDocumentUrls(
  overrides?: Partial<Record<LegalDocument, string | undefined | null>>,
): LegalDocumentUrls {
  const resolved = { ...LEGAL_DOCUMENT_URLS } as LegalDocumentUrls
  if (!overrides) return resolved

  for (const key of Object.keys(resolved) as LegalDocument[]) {
    const value = overrides[key]
    if (typeof value === 'string' && value.trim()) {
      resolved[key] = value.trim()
    }
  }
  return resolved
}

/**
 * Version of the *candidate-facing* Art. 13 privacy notice shown on the public
 * application form (`/jobs/:slug/privacy`).
 *
 * Separate from `CURRENT_LEGAL_VERSION` on purpose: a candidate is not a Reqcore
 * user, accepts no terms and signs no DPA — they confirm they have been informed
 * about one specific processing operation. Recording the sign-up string against
 * an applicant would claim they accepted documents they were never shown.
 *
 * Bump this in the same change as the notice text in
 * `app/pages/jobs/[slug]/privacy.vue` and the `retention.privacy.*` strings, for
 * the same reason the document versions above are bumped with their text.
 */
export const CANDIDATE_PRIVACY_NOTICE_VERSION = 'candidate-privacy@1.4'
