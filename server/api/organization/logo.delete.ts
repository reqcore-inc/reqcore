import { clearOrganizationLogo } from '../../utils/organizationLogo'

/**
 * DELETE /api/organization/logo
 *
 * Remove the organization's profile picture: clears the stored key and the
 * public URL, and deletes the S3 object. The org falls back to its initials in
 * the dashboard and to its plain name on the public pages.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { organization: ['update'] })
  const orgId = session.session.activeOrganizationId

  await clearOrganizationLogo(orgId)

  logApiRequest(event, session, 'organization.logo_removed', {})
  await recordActivity({
    organizationId: orgId,
    actorId: session.user.id,
    action: 'updated',
    resourceType: 'organization',
    resourceId: orgId,
    metadata: { settingsArea: 'general', asset: 'logo', removed: true },
  })

  return { logoUrl: null }
})
