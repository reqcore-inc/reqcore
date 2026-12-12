import { CURRENT_LEGAL_VERSION } from '~~/shared/legal'

/**
 * GET /api/legal/status
 *
 * Single source of truth for the acceptance gate: `app/middleware/legal.global.ts`
 * routes to the acceptance screen based on this response, so a deployment that
 * does not enforce acceptance is handled here once rather than in both layers.
 */
export default defineEventHandler(async (event) => {
  const session = await auth.api.getSession({ headers: event.headers })
  if (!session) throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })

  return {
    // A deployment governed by a signed contract reports `accepted` without
    // consulting the ledger: there is nothing for the user to accept in-app.
    accepted: !isLegalAcceptanceRequired()
      || isDemoAccountEmail(session.user.email)
      || await hasAcceptedCurrentLegalVersion(session.user.id),
    required: isLegalAcceptanceRequired(),
    version: CURRENT_LEGAL_VERSION,
    documents: legalDocumentUrls(),
  }
})
