import { eq, desc, and } from 'drizzle-orm'
import { careerPage, careerPageAsset, job, organization } from '../../database/schema'
import { tierHasFeature } from '../../../shared/billing'
import { resolveOrgPlanId } from '../../utils/billing/plan'
import { careerLibraryAssetUrl, resolveAssetAlt } from '../../utils/careerPage'
import { DEFAULT_CAREER_LOGO_STYLE, DEFAULT_CAREER_LOGO_SCALE, DEFAULT_CAREER_LOGO_BACKDROP, normalizeCareerLogoBackdropStyle } from '../../../shared/career-site'

/**
 * GET /api/career-page
 * Returns the active org's career-page configuration (or defaults if never
 * customized), the published builder content, any unpublished draft, and the
 * media library. Always returns 200 — the `canUse` flag tells the client
 * whether the org's plan entitles it to a live career page.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { organization: ['read'] })
  const orgId = session.session.activeOrganizationId

  const tier = await resolveOrgPlanId(orgId)
  const canUse = tierHasFeature(tier, 'careerPage')

  const [config, org, assets, openApplication] = await Promise.all([
    db.query.careerPage.findFirst({
      where: eq(careerPage.organizationId, orgId),
      columns: {
        enabled: true,
        slug: true,
        accentColor: true,
        headline: true,
        description: true,
        contentLanguage: true,
        logoStorageKey: true,
        logoStyle: true,
        logoScale: true,
        logoBackdrop: true,
        logoBackdropStyle: true,
        bannerStorageKey: true,
        bannerPosition: true,
        theme: true,
        sections: true,
        draft: true,
        publishedAt: true,
        updatedAt: true,
      },
    }),
    db.query.organization.findFirst({
      where: eq(organization.id, orgId),
      columns: { slug: true },
    }),
    db.query.careerPageAsset.findMany({
      where: eq(careerPageAsset.organizationId, orgId),
      orderBy: [desc(careerPageAsset.createdAt)],
      columns: { id: true, width: true, height: true, sizeBytes: true, fileName: true, alt: true, createdAt: true },
    }),
    // Whether the legacy-derived page carries the open-application block. The
    // builder's "what is live" baseline has to match the public page, or the
    // first publish from a template-less org would quietly drop the button.
    db.query.job.findFirst({
      where: and(eq(job.organizationId, orgId), eq(job.kind, 'open_application'), eq(job.status, 'open')),
      columns: { id: true },
    }),
  ])

  // Library URLs resolve through the org slug; it works whether or not a
  // custom career slug is set.
  const slugForAssets = org?.slug ?? orgId

  return {
    canUse,
    /** No row yet = never published, so the page is not live. */
    enabled: config?.enabled ?? false,
    slug: config?.slug ?? null,
    accentColor: config?.accentColor ?? null,
    headline: config?.headline ?? null,
    description: config?.description ?? null,
    /** NULL means the org has never chosen one; the builder prompts for it. */
    contentLanguage: config?.contentLanguage ?? null,
    hasLogo: !!config?.logoStorageKey,
    logoStyle: config?.logoStyle ?? DEFAULT_CAREER_LOGO_STYLE,
    logoScale: config?.logoScale ?? DEFAULT_CAREER_LOGO_SCALE,
    logoBackdrop: config?.logoBackdrop ?? DEFAULT_CAREER_LOGO_BACKDROP,
    logoBackdropStyle: normalizeCareerLogoBackdropStyle(config?.logoBackdropStyle),
    hasBanner: !!config?.bannerStorageKey,
    bannerPosition: config?.bannerPosition ?? 50,
    theme: config?.theme ?? null,
    sections: config?.sections ?? null,
    draft: config?.draft ?? null,
    /** The org has an open application taking applications right now. */
    hasOpenApplication: !!openApplication,
    publishedAt: config?.publishedAt ?? null,
    updatedAt: config?.updatedAt ?? null,
    assets: assets.map((a) => ({
      id: a.id,
      url: careerLibraryAssetUrl(slugForAssets, a.id),
      width: a.width,
      height: a.height,
      sizeBytes: a.sizeBytes,
      fileName: a.fileName,
      // `alt` is what a renderer should print; `altText` is what the author
      // actually typed, so the library editor can tell "never set" (null, so
      // the filename fallback applies) from "deliberately decorative" ('').
      alt: resolveAssetAlt(a.alt, a.fileName),
      altText: a.alt,
      createdAt: a.createdAt,
    })),
  }
})
