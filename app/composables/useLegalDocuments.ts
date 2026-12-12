import { LEGAL_DOCUMENT_VERSIONS, resolveLegalDocumentUrls, type LegalDocumentUrls } from '~~/shared/legal'

/**
 * Legal document links and whether acceptance is enforced on this deployment.
 *
 * The hosted defaults in `shared/legal.ts` are correct for Reqcore Cloud, but
 * a self-hosted customer's staff are governed by their employer's signed
 * agreement — so the operator can point these at their own documents. Every
 * clickwrap and acceptance screen reads them through here rather than
 * importing the constant directly, so one deployment setting reaches all of
 * them and no surface is left linking to reqcore.com.
 */
export function useLegalDocuments(): {
  urls: LegalDocumentUrls
  versions: typeof LEGAL_DOCUMENT_VERSIONS
  acceptanceRequired: boolean
} {
  const { public: config } = useRuntimeConfig()

  return {
    urls: resolveLegalDocumentUrls({
      termsOfService: config.legalTermsUrl as string,
      privacyPolicy: config.legalPrivacyUrl as string,
      dataProcessingAgreement: config.legalDpaUrl as string,
    }),
    versions: LEGAL_DOCUMENT_VERSIONS,
    // Public flag, used only to avoid showing a gate that the server would not
    // enforce anyway. The server checks independently in
    // server/utils/requireLegalAcceptance.ts.
    acceptanceRequired: config.legalAcceptanceRequired !== false,
  }
}
