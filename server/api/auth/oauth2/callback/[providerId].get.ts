/**
 * Legacy OIDC callback: /api/auth/oauth2/callback/:providerId
 *
 * better-auth < 1.7 served the genericOAuth callback here; 1.7 moved it to the
 * core /api/auth/callback/:providerId route. Self-hosted operators registered
 * this URL as the redirect URI in their identity provider, and the OIDC config
 * in server/utils/auth.ts still advertises it, so forward the IdP response
 * (code, state, iss, error…) to the new route unchanged.
 */
const LEGACY_PROVIDER_IDS = new Set(['oidc'])

export default defineEventHandler((event) => {
  const providerId = getRouterParam(event, 'providerId')
  if (!providerId || !LEGACY_PROVIDER_IDS.has(providerId)) {
    throw createError({ statusCode: 404, statusMessage: 'Not Found' })
  }
  const { search } = getRequestURL(event)
  return sendRedirect(event, `/api/auth/callback/${providerId}${search}`, 302)
})
