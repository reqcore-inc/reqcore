import { eq } from 'drizzle-orm'
import { careerPage, organization } from '../database/schema'
import { CAREER_ASSET_MIME_TO_EXTENSION, type CareerAssetKind, type CareerAssetMime } from './schemas/careerPage'

/**
 * Storage for the career page's two brand slots (logo and hero banner).
 *
 * Split out of the upload route because it is no longer only an upload route
 * that fills these slots — the FINN job import fills the logo slot from the ad
 * it just read. The ordering below is the part worth sharing: the object goes
 * to S3 first, the key is upserted second and rolls the object back if it
 * fails, and only then is the previous object deleted. Any other order either
 * points the career page at a key that is not there yet or drops the image the
 * page is currently serving.
 *
 * `db`, `uploadToS3`, `deleteFromS3` and `logWarn` are Nitro auto-imports.
 */

const KEY_COLUMN = { logo: 'logoStorageKey', banner: 'bannerStorageKey' } as const

/** The brand images an org already has, from either source the pages read. */
export async function existingCareerBrandAssets(orgId: string): Promise<{
  logoStorageKey: string | null
  bannerStorageKey: string | null
  /** The Better Auth organization avatar, which the pages fall back to. */
  orgLogo: string | null
}> {
  const [page, org] = await Promise.all([
    db.query.careerPage.findFirst({
      where: eq(careerPage.organizationId, orgId),
      columns: { logoStorageKey: true, bannerStorageKey: true },
    }),
    db.query.organization.findFirst({
      where: eq(organization.id, orgId),
      columns: { logo: true },
    }),
  ])

  return {
    logoStorageKey: page?.logoStorageKey ?? null,
    bannerStorageKey: page?.bannerStorageKey ?? null,
    orgLogo: org?.logo ?? null,
  }
}

/**
 * Put an already-validated image in a brand slot, replacing whatever was there.
 *
 * The caller owns validation — size, magic-byte MIME, and any optimisation —
 * because what counts as acceptable differs by where the bytes came from.
 */
export async function storeCareerAsset(
  orgId: string,
  kind: CareerAssetKind,
  buffer: Buffer,
  mimeType: CareerAssetMime,
): Promise<{ storageKey: string }> {
  const keyColumn = KEY_COLUMN[kind]
  const existing = await db.query.careerPage.findFirst({
    where: eq(careerPage.organizationId, orgId),
    columns: { logoStorageKey: true, bannerStorageKey: true },
  })
  const previousKey = existing?.[keyColumn]

  const extension = CAREER_ASSET_MIME_TO_EXTENSION[mimeType]
  const storageKey = `career-page/${orgId}/${kind}-${crypto.randomUUID()}.${extension}`

  await uploadToS3(storageKey, buffer, mimeType)

  try {
    await db
      .insert(careerPage)
      .values({
        organizationId: orgId,
        [keyColumn]: storageKey,
      })
      .onConflictDoUpdate({
        target: careerPage.organizationId,
        set: { [keyColumn]: storageKey, updatedAt: new Date() },
      })
  }
  catch (dbError) {
    // Roll back the orphaned S3 object if the DB write fails.
    try {
      await deleteFromS3(storageKey)
    }
    catch (cleanupError) {
      logWarn('career_page.asset_s3_orphan_cleanup_failed', {
        storage_key: storageKey,
        error_message: cleanupError instanceof Error ? cleanupError.message : String(cleanupError),
      })
    }
    throw dbError
  }

  if (previousKey && previousKey !== storageKey) {
    try {
      await deleteFromS3(previousKey)
    }
    catch (cleanupError) {
      logWarn('career_page.asset_previous_cleanup_failed', {
        storage_key: previousKey,
        error_message: cleanupError instanceof Error ? cleanupError.message : String(cleanupError),
      })
    }
  }

  return { storageKey }
}
