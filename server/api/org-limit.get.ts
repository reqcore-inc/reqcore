import { getOrganizationLimitStatus } from '../utils/billing/organization-limit'

/**
 * GET /api/org-limit
 * Whether the signed-in user may create another organization.
 *
 * User-scoped, not org-scoped — unlike /api/billing/status, which reports the
 * *active* org and is unavailable on /onboarding/create-org, where a user may
 * have no active org at all.
 *
 * This exists so the cap is visible *before* someone names a workspace and
 * fills in a slug: the create action is replaced with the demo link up front
 * rather than failing on submit. The server-side refusal in the organization
 * plugin's `organizationLimit` is the actual enforcement; this is only the UI's
 * advance warning.
 */
export default defineEventHandler(async (event) => {
  const session = await auth.api.getSession({ headers: event.headers })

  if (!session) {
    throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })
  }

  return await getOrganizationLimitStatus(session.user.id)
})
