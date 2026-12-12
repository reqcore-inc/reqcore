import sharp from 'sharp'
import { ORGANIZATION_LOGO_LIMITS } from '../../shared/organization-logo'

export const CAREER_BANNER_OUTPUT_MAX_BYTES = 2 * 1024 * 1024

const BANNER_OUTPUT_STRATEGIES = [
  { width: 2400, height: 1350, quality: 82 },
  { width: 2400, height: 1350, quality: 72 },
  { width: 1920, height: 1080, quality: 70 },
  { width: 1600, height: 900, quality: 64 },
  { width: 1280, height: 720, quality: 56 },
] as const

/** Normalize a banner for fast public delivery while preserving its aspect ratio. */
export async function optimizeCareerBanner(input: Buffer): Promise<Buffer> {
  let output: Buffer | undefined

  for (const strategy of BANNER_OUTPUT_STRATEGIES) {
    output = await sharp(input, { limitInputPixels: 40_000_000 })
      .rotate()
      .resize({
        width: strategy.width,
        height: strategy.height,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .webp({ quality: strategy.quality, effort: 4, smartSubsample: true })
      .toBuffer()

    if (output.length <= CAREER_BANNER_OUTPUT_MAX_BYTES) return output
  }

  if (!output || output.length > CAREER_BANNER_OUTPUT_MAX_BYTES) {
    throw new Error('Unable to optimize career banner below the delivery size limit')
  }

  return output
}

/**
 * Media-library images (about photo, gallery, portraits) go through the same
 * pipeline as the banner and additionally report their final dimensions so the
 * renderer can reserve space and avoid layout shift.
 */
export async function optimizeCareerImage(input: Buffer): Promise<{ buffer: Buffer; width: number | null; height: number | null }> {
  const buffer = await optimizeCareerBanner(input)
  const meta = await sharp(buffer).metadata()
  return { buffer, width: meta.width ?? null, height: meta.height ?? null }
}

/**
 * An organization's profile picture: fitted inside a square box, never cropped
 * to one. A workspace's picture is as often a wordmark as it is a monogram, and
 * squaring a wordmark cuts the name in half — so the aspect ratio survives and
 * every place that draws it uses `object-contain`. Alpha is kept lossless so a
 * transparent logo does not pick up a grey fringe on a dark sidebar.
 */
export async function optimizeOrganizationLogo(input: Buffer): Promise<Buffer> {
  return sharp(input, { limitInputPixels: 40_000_000 })
    .rotate()
    .resize({
      width: ORGANIZATION_LOGO_LIMITS.outputMaxPx,
      height: ORGANIZATION_LOGO_LIMITS.outputMaxPx,
      fit: 'inside',
      withoutEnlargement: true,
    })
    .webp({ quality: 88, effort: 4, smartSubsample: true, alphaQuality: 100 })
    .toBuffer()
}

/** Edge of a stored member portrait — see shared/member-profile.ts. */
export const MEMBER_AVATAR_OUTPUT_PX = 640

/**
 * A member portrait: square, face-weighted crop, WebP. The client offers a
 * square crop before upload, so `cover` here is only a guard for a raw upload
 * that skipped the editor.
 */
export async function optimizeMemberAvatar(input: Buffer): Promise<Buffer> {
  return sharp(input, { limitInputPixels: 40_000_000 })
    .rotate()
    .resize({
      width: MEMBER_AVATAR_OUTPUT_PX,
      height: MEMBER_AVATAR_OUTPUT_PX,
      fit: 'cover',
      position: 'attention',
      withoutEnlargement: false,
    })
    .webp({ quality: 84, effort: 4, smartSubsample: true })
    .toBuffer()
}
