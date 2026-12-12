/**
 * The organization's profile picture — the workspace's own face in the app.
 *
 * Distinct from the career page's logo slot. That one is chosen for the public
 * site and can be a wordmark sized for a hero; this one is the picture the
 * dashboard shows beside the org name, and the one the public pages fall back
 * to when nobody uploaded a career-specific logo (resolvePublicCareerIdentity).
 *
 * It lands in two columns on the `organization` row, on purpose:
 *   - `logo` holds the public URL, because that is the Better Auth column every
 *     reader already reaches for — including the client's `activeOrg`, which
 *     carries the plugin's own fields and nothing we add beside them;
 *   - `logoStorageKey` holds the S3 key, because a URL is not a handle: without
 *     it a replaced picture would sit in the bucket forever.
 *
 * Isomorphic — the settings page rejects an oversized or wrong-typed file
 * against the same limits the upload route enforces, so a 20 MB TIFF is
 * refused before it is uploaded rather than after.
 */

export const ORGANIZATION_LOGO_LIMITS = {
  /** Largest file the upload route accepts, before optimisation. */
  uploadMaxBytes: 8 * 1024 * 1024,
  /** Longest edge of the stored image. The aspect ratio is preserved. */
  outputMaxPx: 512,
} as const

export const ORGANIZATION_LOGO_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const
export type OrganizationLogoMime = (typeof ORGANIZATION_LOGO_MIME_TYPES)[number]

/**
 * Where the picture is served from.
 *
 * Keyed by organization id, not by slug: the slug is editable in the very form
 * that uploads the picture, and a URL stored in a column must not rot the
 * moment someone renames the workspace. `version` is the upload time, so the
 * long public cache on the route can never serve a replaced picture.
 */
export function organizationLogoUrl(organizationId: string, version: number): string {
  return `/api/public/organizations/${organizationId}/logo?v=${version}`
}
