import { fileTypeFromBuffer } from 'file-type'
import { optimizeOrganizationLogo } from '../../utils/careerAssetImage'
import { storeOrganizationLogo } from '../../utils/organizationLogo'
import {
  ORGANIZATION_LOGO_LIMITS,
  ORGANIZATION_LOGO_MIME_TYPES,
  type OrganizationLogoMime,
} from '../../../shared/organization-logo'

/**
 * POST /api/organization/logo
 *
 * Upload the organization's profile picture. Multipart form with a single
 * `file` part (PNG / JPEG / WebP, ≤ 8 MB), normalised to a WebP that fits
 * inside 512×512 with its aspect ratio intact.
 *
 * On every plan, including Free: a workspace showing its own face is the
 * cheapest thing we can give a new org, and gating it would only make the
 * product feel like a demo of itself.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { organization: ['update'] })
  const orgId = session.session.activeOrganizationId

  const formData = await readMultipartFormData(event)
  const filePart = formData?.find((p) => p.name === 'file')
  if (!filePart?.data || !filePart.filename) {
    throw createError({ statusCode: 400, statusMessage: 'No file provided' })
  }

  if (filePart.data.length > ORGANIZATION_LOGO_LIMITS.uploadMaxBytes) {
    throw createError({
      statusCode: 413,
      statusMessage: `Image too large. Maximum size is ${ORGANIZATION_LOGO_LIMITS.uploadMaxBytes / 1024 / 1024} MB.`,
    })
  }

  // MIME from magic bytes — never trust the Content-Type header.
  const detected = await fileTypeFromBuffer(filePart.data)
  if (!detected || !ORGANIZATION_LOGO_MIME_TYPES.includes(detected.mime as OrganizationLogoMime)) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid image type. Allowed: PNG, JPEG, WebP.' })
  }

  let optimized: Buffer
  try {
    optimized = await optimizeOrganizationLogo(filePart.data)
  }
  catch {
    throw createError({
      statusCode: 400,
      statusMessage: 'The image could not be processed. Try a different PNG, JPEG, or WebP image.',
    })
  }

  const { logoUrl } = await storeOrganizationLogo(orgId, optimized)

  logApiRequest(event, session, 'organization.logo_uploaded', { size_bytes: optimized.length })
  await recordActivity({
    organizationId: orgId,
    actorId: session.user.id,
    action: 'updated',
    resourceType: 'organization',
    resourceId: orgId,
    metadata: { settingsArea: 'general', asset: 'logo' },
  })

  return { logoUrl }
})
