/**
 * Which SSO request, if any, is entitled to have an identity provider's origin
 * added to Better Auth's trusted origins.
 *
 * `trustedOrigins` is app-wide: it gates the `Origin` header CSRF check and the
 * validation of `callbackURL` / `redirectTo` / `errorCallbackURL` on every auth
 * request. Adding every registered issuer to it unconditionally means one
 * tenant's self-service SSO configuration — an issuer URL they choose and whose
 * discovery document they control — becomes a trusted origin for every user of
 * every other tenant, which is both a CSRF-origin bypass and an open redirect.
 *
 * Only one flow genuinely needs an IdP origin trusted at request time: a SAML
 * POST binding, where the IdP's browser form POSTs the assertion to us and the
 * `Origin` header is therefore the IdP's. Those endpoints name the provider in
 * the path, so the trust can be narrowed to that one provider for that one
 * request. OIDC callbacks are GETs, which the origin check skips, and OIDC
 * discovery URLs are validated only while registering a provider — see
 * `withOidcEndpointOriginsTrusted` in auth.ts.
 */
const SAML_IDP_POST_PATH = /\/sso\/saml2\/(?:callback|sp\/acs|sp\/slo|logout)\/([^/?#]+)\/?$/

/**
 * The provider id of a SAML IdP-initiated POST, or `undefined` for every other
 * request — including every OIDC flow and every non-SSO auth route.
 */
export function samlIdpPostProviderId(requestUrl: string | undefined): string | undefined {
  if (!requestUrl) return undefined

  let pathname: string
  try {
    pathname = new URL(requestUrl, 'http://localhost').pathname
  }
  catch {
    return undefined
  }

  const providerId = SAML_IDP_POST_PATH.exec(pathname)?.[1]
  if (!providerId) return undefined

  try {
    return decodeURIComponent(providerId) || undefined
  }
  catch {
    return undefined
  }
}
