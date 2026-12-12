import { describe, expect, it } from 'vitest'
import sharp from 'sharp'
import { optimizeOrganizationLogo } from '../../server/utils/careerAssetImage'
import { ORGANIZATION_LOGO_LIMITS, organizationLogoUrl } from '../../shared/organization-logo'

describe('organization profile picture', () => {
  it('fits a wide wordmark inside the box without cropping it', async () => {
    const source = await sharp({
      create: { width: 3000, height: 600, channels: 3, background: { r: 20, g: 40, b: 80 } },
    }).png().toBuffer()

    const output = await optimizeOrganizationLogo(source)
    const metadata = await sharp(output).metadata()

    expect(metadata.format).toBe('webp')
    expect(metadata.width).toBe(ORGANIZATION_LOGO_LIMITS.outputMaxPx)
    // 5:1 in, 5:1 out — a squared wordmark would read as half a company name.
    expect(metadata.height).toBe(Math.round(ORGANIZATION_LOGO_LIMITS.outputMaxPx / 5))
  })

  it('does not enlarge a picture that is already small', async () => {
    const source = await sharp({
      create: { width: 128, height: 128, channels: 3, background: { r: 240, g: 240, b: 240 } },
    }).jpeg().toBuffer()

    const metadata = await sharp(await optimizeOrganizationLogo(source)).metadata()

    expect(metadata.width).toBe(128)
    expect(metadata.height).toBe(128)
  })

  it('keeps transparency, so a logo does not gain a plate on a dark sidebar', async () => {
    const source = await sharp({
      create: { width: 200, height: 200, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
    }).png().toBuffer()

    const metadata = await sharp(await optimizeOrganizationLogo(source)).metadata()

    expect(metadata.hasAlpha).toBe(true)
  })

  it('keys the public URL by org id and cache-busts on the upload time', () => {
    // The slug is editable in the same form that uploads the picture, so a
    // slug-keyed URL stored in `organization.logo` would rot on a rename.
    expect(organizationLogoUrl('org_123', 1789632000000))
      .toBe('/api/public/organizations/org_123/logo?v=1789632000000')
  })
})
