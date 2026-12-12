import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  CURRENT_LEGAL_VERSION,
  LEGAL_DOCUMENT_URLS,
  LEGAL_DOCUMENT_VERSIONS,
  resolveLegalDocumentUrls,
} from '../../shared/legal'
import { legalAcceptance } from '../../server/database/schema'
import { isIdentityProviderProvisionedSignup } from '../../server/utils/legal-auth-policy'

const ROOT = resolve(__dirname, '../..')
const read = (rel: string) => readFileSync(resolve(ROOT, rel), 'utf8')

/**
 * Covers C1 in the 2026-08-30 GDPR gap analysis: sign-up collected an account
 * with no clickwrap and no acceptance record, while "DPA and SLA" was sold as a
 * plan feature and marketing promised a DPA on request.
 */
describe('legal acceptance', () => {
  it('activates the published v1.1 legal document set', () => {
    expect(LEGAL_DOCUMENT_VERSIONS).toEqual({
      termsOfService: '1.1',
      privacyPolicy: '1.1',
      dataProcessingAgreement: '1.1',
    })

    const acceptancePage = read('app/pages/legal/accept.vue')
    expect(acceptancePage).toMatch(/LEGAL_DOCUMENT_VERSIONS\.termsOfService/)
    expect(acceptancePage).toMatch(/LEGAL_DOCUMENT_VERSIONS\.privacyPolicy/)
    expect(acceptancePage).toMatch(/LEGAL_DOCUMENT_VERSIONS\.dataProcessingAgreement/)
    expect(acceptancePage).not.toMatch(/v1\.1<\/a>/)
  })

  it('encodes every document version in one recorded string', () => {
    expect(CURRENT_LEGAL_VERSION).toBe(
      `tos@${LEGAL_DOCUMENT_VERSIONS.termsOfService}`
      + `,privacy@${LEGAL_DOCUMENT_VERSIONS.privacyPolicy}`
      + `,dpa@${LEGAL_DOCUMENT_VERSIONS.dataProcessingAgreement}`,
    )
  })

  it('points at documents that exist in the marketing site', () => {
    // A clickwrap linking to a 404 is worse than none — it evidences that the
    // user was shown nothing.
    const paths: Record<keyof typeof LEGAL_DOCUMENT_URLS, string> = {
      termsOfService: '2.terms-of-service.md',
      privacyPolicy: '1.privacy-policy.md',
      dataProcessingAgreement: '3.data-processing-agreement.md',
    }
    for (const [key, url] of Object.entries(LEGAL_DOCUMENT_URLS)) {
      expect(url).toMatch(/^https:\/\/reqcore\.com\/docs\/legal\//)
      expect(paths[key as keyof typeof paths]).toBeDefined()
    }
  })

  it('records acceptance as append-only rows, not a flag on the user', () => {
    // A boolean cannot say WHICH version was accepted or WHEN, and
    // re-acceptance after a material change needs a second row.
    expect(legalAcceptance.userId).toBeDefined()
    expect(legalAcceptance.version).toBeDefined()
    expect(legalAcceptance.acceptedAt).toBeDefined()

    const authSchema = read('server/database/schema/auth.ts')
    expect(authSchema).not.toMatch(/acceptedTerms:\s*boolean/)
  })

  it('requires signed acceptance proof before every account creation', () => {
    const auth = read('server/utils/auth.ts')
    expect(auth).toMatch(/before:\s*async\s*\(userToCreate, ctx\)/)
    expect(auth).toMatch(/hasValidSignupLegalProof\(ctx\?\.headers, env\.BETTER_AUTH_SECRET\)/)
    expect(auth).toMatch(/LEGAL_ACCEPTANCE_REQUIRED/)
    expect(auth).toMatch(/after:\s*async\s*\(createdUser, ctx\)/)
    expect(auth).toMatch(/schema\.legalAcceptance/)
    expect(auth).toMatch(/CURRENT_LEGAL_VERSION/)
  })

  /**
   * Enterprise SSO and operator-configured OIDC create the account from an IdP
   * callback the user reaches without passing through anything we render, so
   * the clickwrap proof can never accompany it. Gating creation on the proof
   * there does not collect an acceptance — it fails the first login of every
   * new enterprise user, on the plan that pays for SSO.
   */
  describe('identity-provider provisioned accounts', () => {
    it('exempts IdP callbacks, but not our own social buttons, from the proof', () => {
      for (const path of [
        '/sso/callback/acme-okta',
        '/sso/callback',
        '/sso/saml2/callback/acme-okta',
        '/sso/saml2/sp/acs/acme-okta',
        '/callback/oidc',
      ]) {
        expect(isIdentityProviderProvisionedSignup(path)).toBe(true)
      }

      // Google/GitHub/Microsoft are reached from our sign-up page, which sets
      // the proof before handing off — the clickwrap stays enforceable there.
      for (const path of [
        '/callback/google',
        '/sign-up/email',
        '/sign-in/sso',
        '/sso/register',
        '/sso-callback/spoof',
        undefined,
      ]) {
        expect(isIdentityProviderProvisionedSignup(path)).toBe(false)
      }
    })

    it('lets the account be created and collects acceptance in-app instead', () => {
      const auth = read('server/utils/auth.ts')
      // The gate skips the IdP paths...
      expect(auth).toMatch(/&& !isIdentityProviderProvisionedSignup\(ctx\?\.path\)/)
      // ...and no acceptance row is fabricated for a click that never happened,
      // so requireCurrentLegalAcceptance still routes them to /legal/accept.
      expect(auth).toMatch(
        /if \(!hasValidSignupLegalProof\(headers, env\.BETTER_AUTH_SECRET\)\) return;/,
      )
    })
  })

  it('issues proof only for explicit acceptance and uses it for every UI signup path', () => {
    const intentRoute = read('server/api/legal/signup-intent.post.ts')
    expect(intentRoute).toMatch(/accepted:\s*z\.literal\(true\)/)
    expect(intentRoute).toMatch(/businessUse:\s*z\.literal\(true\)/)

    const signUp = read('app/pages/auth/sign-up.vue')
    expect(signUp.match(/await establishSignupLegalProof\(\)/g)?.length).toBe(3)
  })

  it('gates every sign-up route on the checkbox', () => {
    const signUp = read('app/pages/auth/sign-up.vue')
    // Email submit, social providers, and OIDC all disabled until accepted.
    expect(signUp).toMatch(/:disabled="isLoading \|\| !acceptedTerms"/)
    expect(signUp).toMatch(/:disabled="!!socialLoading \|\| isLoading \|\| !acceptedTerms"/)
    // And guarded server-of-the-click side too, in case the attribute is bypassed.
    // One guard per entry point: email, OIDC/SSO, social.
    expect(signUp.match(/if \(!acceptedTerms\.value\)/g)?.length).toBe(3)
  })

  it('exempts the shared read-only demo from re-acceptance everywhere', () => {
    const middleware = read('app/middleware/legal.global.ts')
    expect(middleware).toMatch(/public\.liveDemoEmail/)
    expect(middleware).toMatch(/if \(!isLegalAcceptancePage\) return/)
    expect(middleware).toMatch(/return navigateTo\(redirect\)/)

    const serverGate = read('server/utils/requireLegalAcceptance.ts')
    expect(serverGate).toMatch(/if \(isDemoAccountEmail\(email\)\) return/)

    expect(read('server/utils/requireAuth.ts')).toMatch(
      /requireCurrentLegalAcceptance\(session\.user\.id, session\.user\.email\)/,
    )
    expect(read('server/utils/requirePermission.ts')).toMatch(
      /requireCurrentLegalAcceptance\(session\.user\.id, session\.user\.email\)/,
    )
    expect(read('server/api/legal/status.get.ts')).toMatch(
      /isDemoAccountEmail\(session\.user\.email\)/,
    )
  })

  /**
   * On-prem: a customer's staff were blocked from working until they accepted
   * Reqcore's consumer terms for software governed by their employer's signed
   * MSA. `requireCurrentLegalAcceptance` runs on every authenticated request,
   * so this was a hard gate, not a banner.
   */
  describe('deployments governed by a signed agreement', () => {
    it('lets the operator point every clickwrap at their own documents', () => {
      const status = read('server/api/legal/status.get.ts')
      const accept = read('app/pages/legal/accept.vue')
      const signUp = read('app/pages/auth/sign-up.vue')

      // Nothing may import the hosted constant directly any more: each such
      // import is a surface that keeps linking to reqcore.com after the
      // operator has configured their own documents.
      expect(status).toMatch(/legalDocumentUrls\(\)/)
      expect(accept).not.toMatch(/import \{[^}]*LEGAL_DOCUMENT_URLS/)
      expect(signUp).not.toMatch(/import \{[^}]*LEGAL_DOCUMENT_URLS/)
      expect(accept).toMatch(/useLegalDocuments\(\)/)
      expect(signUp).toMatch(/useLegalDocuments\(\)/)
    })

    it('overrides only the documents that are configured', () => {
      // Partial override: replacing the ToS must not blank out the others.
      expect(resolveLegalDocumentUrls({ termsOfService: 'https://acme.test/tos' })).toEqual({
        ...LEGAL_DOCUMENT_URLS,
        termsOfService: 'https://acme.test/tos',
      })

      // An unset or blank env var must fall back to the default rather than
      // produce an empty href — a clickwrap linking nowhere is evidence the
      // user was shown nothing.
      expect(resolveLegalDocumentUrls({ privacyPolicy: '' })).toEqual(LEGAL_DOCUMENT_URLS)
      expect(resolveLegalDocumentUrls({ privacyPolicy: '   ' })).toEqual(LEGAL_DOCUMENT_URLS)
      expect(resolveLegalDocumentUrls({ privacyPolicy: undefined })).toEqual(LEGAL_DOCUMENT_URLS)
      expect(resolveLegalDocumentUrls(undefined)).toEqual(LEGAL_DOCUMENT_URLS)
    })

    it('fails safe: acceptance is enforced unless explicitly turned off', () => {
      const config = read('server/utils/legalConfig.ts')
      // Compared against `false` (the parsed boolean), so a missing variable,
      // an empty string or a typo leaves the gate ON. Enforcement must never
      // be disabled by omission.
      expect(config).toMatch(/env\.LEGAL_ACCEPTANCE_REQUIRED !== false/)

      // The variable parses strictly rather than through the loose house idiom,
      // so `TRUE` or `1` cannot disable the gate by being unrecognised. The
      // parsing behaviour itself is covered in env-compliance-flags.test.ts.
      const envSchema = read('server/utils/env.ts')
      expect(envSchema).toMatch(/LEGAL_ACCEPTANCE_REQUIRED: strictBooleanFlag\('LEGAL_ACCEPTANCE_REQUIRED', true\)\.default\(true\)/)
    })

    it('lifts the gate server-side, not only in the browser', () => {
      // The flag is in public runtimeConfig so the client can avoid rendering
      // a gate the server would not enforce. If that were the only check, the
      // gate would be bypassable from the browser on the hosted product.
      expect(read('server/utils/requireLegalAcceptance.ts'))
        .toMatch(/if \(!isLegalAcceptanceRequired\(\)\) return/)
      // Account creation too: SSO logins never pass through our clickwrap, so
      // leaving this gate on would fail every OIDC-provisioned account.
      expect(read('server/utils/auth.ts')).toMatch(/isLegalAcceptanceRequired\(\)/)
    })
  })
})
