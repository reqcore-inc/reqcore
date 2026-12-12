import { eq } from 'drizzle-orm'
import { organization } from '../database/schema'
import { organizationLogoUrl } from '../../shared/organization-logo'

/**
 * Storage for the organization's profile picture — see
 * shared/organization-logo.ts for why it lands in two columns.
 *
 * Upload ordering is the career-page one: the object goes to S3 first, the row
 * second (rolling the object back if that fails), and the object it replaced
 * last. Any other order either points the dashboard at a key that is not there
 * yet or drops the picture the pages are currently serving.
 *
 * Removal inverts it: the row is cleared first, so a bucket that refuses the
 * delete leaves an orphan object nobody can reach rather than a picture that
 * is still being served after someone asked for it to be gone.
 *
 * `db`, `uploadToS3`, `deleteFromS3` and `logWarn` are Nitro auto-imports.
 */

/** Everything this org's picture ever occupies — erased with the org itself. */
export function organizationLogoPrefix(orgId: string): string {
  return `organization/${orgId}/`
}

async function currentLogoKey(orgId: string): Promise<string | null> {
  const row = await db.query.organization.findFirst({
    where: eq(organization.id, orgId),
    columns: { logoStorageKey: true },
  })
  return row?.logoStorageKey ?? null
}

/** Put an already-validated, already-optimised WebP in the org's picture slot. */
export async function storeOrganizationLogo(
  orgId: string,
  buffer: Buffer,
): Promise<{ logoUrl: string, storageKey: string }> {
  const previousKey = await currentLogoKey(orgId)
  const storageKey = `${organizationLogoPrefix(orgId)}logo-${crypto.randomUUID()}.webp`
  const logoUrl = organizationLogoUrl(orgId, Date.now())

  await uploadToS3(storageKey, buffer, 'image/webp')

  try {
    await db
      .update(organization)
      .set({ logo: logoUrl, logoStorageKey: storageKey })
      .where(eq(organization.id, orgId))
  }
  catch (dbError) {
    try {
      await deleteFromS3(storageKey)
    }
    catch (cleanupError) {
      logWarn('organization.logo_s3_orphan_cleanup_failed', {
        organization_id: orgId,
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
      logWarn('organization.logo_previous_cleanup_failed', {
        organization_id: orgId,
        storage_key: previousKey,
        error_message: cleanupError instanceof Error ? cleanupError.message : String(cleanupError),
      })
    }
  }

  return { logoUrl, storageKey }
}

/**
 * Drop the org's picture. Clears both columns even when there is no stored key,
 * so a `logo` set to an external URL through Better Auth's own organization
 * update can still be removed here.
 */
export async function clearOrganizationLogo(orgId: string): Promise<void> {
  const previousKey = await currentLogoKey(orgId)

  await db
    .update(organization)
    .set({ logo: null, logoStorageKey: null })
    .where(eq(organization.id, orgId))

  if (!previousKey) return

  try {
    await deleteFromS3(previousKey)
  }
  catch (cleanupError) {
    logWarn('organization.logo_delete_s3_failed', {
      organization_id: orgId,
      storage_key: previousKey,
      error_message: cleanupError instanceof Error ? cleanupError.message : String(cleanupError),
    })
  }
}
