/** Better Auth owns these routes, so they do not pass through requireAuth(). */
export function isLegalAcceptanceProtectedAuthMutation(authPath: string, method: string): boolean {
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return false
  return authPath.startsWith('/organization/') || authPath.startsWith('/subscription/')
}

/**
 * Better Auth endpoints on which an account is created because an identity
 * provider vouched for the person, not because they filled in a form we
 * rendered. Matched against the *declared* endpoint path (`ctx.path`), which
 * Better Auth sets from the route definition — it is never taken from the
 * request URL, so it cannot be steered by a caller.
 *
 * The distinction matters because the signup clickwrap proof can only be
 * obtained from our own sign-up page. On these paths the browser goes
 * IdP → callback with no stop at anything we render, so requiring the proof
 * does not produce an acceptance — it makes the first login of every new
 * enterprise user fail. Acceptance is collected in-app instead, on the next
 * request, by `requireCurrentLegalAcceptance` and `legal.global.ts`.
 *
 * Social sign-in (`/callback/google` etc.) is deliberately absent: Google, GitHub and
 * Microsoft are reached from our own sign-up page, which sets the proof before
 * handing off, so the clickwrap stays enforceable there.
 */
const IDENTITY_PROVIDER_CALLBACK_PATHS = [
  // Enterprise SSO (per-organization OIDC/SAML, registered by the org admin).
  '/sso/callback',
  '/sso/saml2/callback',
  '/sso/saml2/sp/acs',
  // Deployment-wide OIDC configured by the operator via OIDC_* env vars.
  // better-auth >= 1.7 serves it from the core callback route under the
  // fixed provider id "oidc" (see genericOAuth in server/utils/auth.ts).
  '/callback/oidc',
]

export function isIdentityProviderProvisionedSignup(authPath: string | undefined): boolean {
  if (!authPath) return false
  return IDENTITY_PROVIDER_CALLBACK_PATHS.some(
    prefix => authPath === prefix || authPath.startsWith(`${prefix}/`),
  )
}
