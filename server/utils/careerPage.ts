import { eq, and, inArray } from 'drizzle-orm'
import { careerPage, careerPageAsset, organization } from '../database/schema'
import { tierHasFeature } from '../../shared/billing'
import { resolveOrgPlanId } from './billing/plan'
import type { CareerSection, CareerTheme, CareerSiteContent, CareerLogoStyle, CareerLogoBackdropStyle } from '../../shared/career-site'
import {
  collectAssetIds, normalizeCareerLogoBackdropStyle, withOpenApplicationSection,
  DEFAULT_CAREER_LOGO_STYLE, DEFAULT_CAREER_LOGO_SCALE, DEFAULT_CAREER_LOGO_BACKDROP,
} from '../../shared/career-site'
import type { ContentLanguage } from '../../shared/content-language'
import { contentLanguageTag } from '../../shared/content-language'

/**
 * Resolve a public /career/:slug request to its org + career-page config.
 *
 * The `:slug` param may be either the org's custom career-page slug or the
 * organization slug (the custom slug takes precedence). Returns `null` when no
 * org matches or the org's plan doesn't include the `careerPage` feature, so
 * callers can 404 uniformly.
 */
export interface CareerPageConfig {
  enabled: boolean
  slug: string | null
  accentColor: string | null
  headline: string | null
  description: string | null
  contentLanguage: ContentLanguage | null
  logoStorageKey: string | null
  logoStyle: CareerLogoStyle
  logoScale: number
  logoBackdrop: boolean
  logoBackdropStyle: CareerLogoBackdropStyle
  bannerStorageKey: string | null
  bannerPosition: number
  theme: CareerTheme | null
  sections: CareerSection[] | null
  draft: (CareerSiteContent & { savedAt: string }) | null
  publishedAt: Date | null
  updatedAt: Date
}

export interface ResolvedCareerPage {
  org: { id: string; name: string; logo: string | null; slug: string }
  config: CareerPageConfig | undefined
  /** Canonical public slug: the custom slug if set, otherwise the org slug. */
  canonicalSlug: string
}

const CONFIG_COLUMNS = {
  organizationId: true,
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
} as const

const ORG_COLUMNS = { id: true, name: true, logo: true, slug: true } as const

export async function resolveCareerPageBySlug(slug: string): Promise<ResolvedCareerPage | null> {
  // Custom career-page slug wins over the org slug.
  let row = await db.query.careerPage.findFirst({
    where: eq(careerPage.slug, slug),
    columns: CONFIG_COLUMNS,
  })

  let org: ResolvedCareerPage['org'] | undefined
  if (row) {
    org = await db.query.organization.findFirst({
      where: eq(organization.id, row.organizationId),
      columns: ORG_COLUMNS,
    })
  }
  else {
    org = await db.query.organization.findFirst({
      where: eq(organization.slug, slug),
      columns: ORG_COLUMNS,
    })
    if (org) {
      row = await db.query.careerPage.findFirst({
        where: eq(careerPage.organizationId, org.id),
        columns: CONFIG_COLUMNS,
      })
    }
  }

  if (!org) return null

  const tier = await resolveOrgPlanId(org.id)
  if (!tierHasFeature(tier, 'careerPage')) return null

  const config: CareerPageConfig | undefined = row
    ? {
        enabled: row.enabled,
        slug: row.slug,
        accentColor: row.accentColor,
        headline: row.headline,
        description: row.description,
        contentLanguage: row.contentLanguage ?? null,
        logoStorageKey: row.logoStorageKey,
        logoStyle: row.logoStyle,
        logoScale: row.logoScale,
        logoBackdrop: row.logoBackdrop,
        logoBackdropStyle: normalizeCareerLogoBackdropStyle(row.logoBackdropStyle),
        bannerStorageKey: row.bannerStorageKey,
        bannerPosition: row.bannerPosition,
        theme: row.theme ?? null,
        sections: row.sections ?? null,
        draft: row.draft ?? null,
        publishedAt: row.publishedAt ?? null,
        updatedAt: row.updatedAt,
      }
    : undefined

  return { org, config, canonicalSlug: config?.slug ?? org.slug }
}

// ─────────────────────────────────────────────
// Media library
// ─────────────────────────────────────────────

export interface PublicCareerAsset {
  url: string
  width: number | null
  height: number | null
  alt: string
}

/** Public serve URL for a media-library image, keyed by the page's canonical slug. */
export function careerLibraryAssetUrl(canonicalSlug: string, assetId: string): string {
  return `/api/public/career-page/${canonicalSlug}/assets/${assetId}`
}

/**
 * Resolve every media-library image a section set references into public
 * URLs. Only the org's own assets resolve — a section pointing at another
 * org's asset id simply renders nothing.
 */
export async function resolveCareerSectionAssets(
  orgId: string,
  canonicalSlug: string,
  sections: CareerSection[],
): Promise<Record<string, PublicCareerAsset>> {
  const ids = collectAssetIds(sections)
  if (!ids.length) return {}

  const rows = await db.query.careerPageAsset.findMany({
    where: and(eq(careerPageAsset.organizationId, orgId), inArray(careerPageAsset.id, ids)),
    columns: { id: true, width: true, height: true, fileName: true, alt: true },
  })

  const out: Record<string, PublicCareerAsset> = {}
  for (const r of rows) {
    out[r.id] = {
      url: careerLibraryAssetUrl(canonicalSlug, r.id),
      width: r.width,
      height: r.height,
      alt: resolveAssetAlt(r.alt, r.fileName),
    }
  }
  return out
}

/** "team-offsite_2026.webp" → "team offsite 2026" */
export function altFromFileName(fileName: string): string {
  return fileName.replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' ').trim()
}

/**
 * The alt text to render for a library image.
 *
 * `??`, not `||`: an empty stored string is the author saying "this image is
 * decorative", which must render as `alt=""` so a screen reader skips it. `||`
 * would treat that identical to "never set" and read the filename aloud —
 * exactly the outcome the author asked to avoid.
 */
export function resolveAssetAlt(alt: string | null, fileName: string): string {
  return alt ?? altFromFileName(fileName)
}

/**
 * Put the open-application block on an org's career page if it is not there
 * yet — on the published page and on any unpublished draft, right under the
 * roles list. Called when the org sets an open application up or switches a
 * paused one back on, so the form always has a door the moment it is live.
 *
 * Three cases, one write at most:
 *  - Never published from the builder (`sections` NULL): nothing to write. The
 *    public page derives its content from the flat columns, and that path adds
 *    the block itself while the open application is live — see
 *    `buildLegacyContent`.
 *  - Published, no block: the block is inserted into the live page. Not a new
 *    publish — `publishedAt` is left alone — since nobody pressed the button.
 *  - Draft without the block: the draft gets it too, or the recruiter's next
 *    publish would silently take it off the page again.
 *
 * A block the recruiter hid or deleted before is respected: hidden ones count
 * as present, and a deleted one is only re-added on an explicit re-enable,
 * never on an ordinary settings save (see the PATCH handler).
 */
export async function ensureOpenApplicationSectionOnCareerPage(organizationId: string): Promise<{
  addedToPublished: boolean
  addedToDraft: boolean
}> {
  const [config, org] = await Promise.all([
    db.query.careerPage.findFirst({
      where: eq(careerPage.organizationId, organizationId),
      columns: { sections: true, draft: true },
    }),
    db.query.organization.findFirst({
      where: eq(organization.id, organizationId),
      columns: { name: true },
    }),
  ])
  const orgName = org?.name ?? ''

  const patch: Partial<{ sections: CareerSection[]; draft: CareerSiteContent & { savedAt: string } }> = {}

  const published = (config?.sections ?? null) as CareerSection[] | null
  if (published?.length) {
    const next = withOpenApplicationSection(published, orgName)
    if (next !== published) patch.sections = next
  }

  const draft = (config?.draft ?? null) as (CareerSiteContent & { savedAt: string }) | null
  if (draft?.sections?.length) {
    const next = withOpenApplicationSection(draft.sections, orgName)
    if (next !== draft.sections) patch.draft = { ...draft, sections: next }
  }

  if (Object.keys(patch).length) {
    await db.update(careerPage)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(careerPage.organizationId, organizationId))
  }

  return { addedToPublished: !!patch.sections, addedToDraft: !!patch.draft }
}

// ─────────────────────────────────────────────
// Public identity — what every public page under /career/:slug shows
// ─────────────────────────────────────────────

export interface PublicCareerIdentity {
  name: string
  logo: string | null
  logoStyle: CareerLogoStyle
  logoScale: number
  logoBackdrop: boolean
  logoBackdropStyle: CareerLogoBackdropStyle
  banner: string | null
  bannerPosition: number
  /** BCP 47 tag for `<html lang>`, or null when the org never chose one. */
  contentLanguage: string | null
  enabled: boolean
}

/**
 * The brand fields the career page and the member profile pages share, so the
 * two cannot disagree about which logo is shown or how. Asset URLs are keyed
 * by the canonical slug and cache-busted by the config's `updatedAt`.
 */
export function resolvePublicCareerIdentity(resolved: ResolvedCareerPage): PublicCareerIdentity {
  const { org, config, canonicalSlug } = resolved
  const version = config?.updatedAt ? new Date(config.updatedAt).getTime() : 0
  const assetUrl = (kind: 'logo' | 'banner') =>
    `/api/public/career-page/${canonicalSlug}/asset?kind=${kind}&v=${version}`
  return {
    name: org.name,
    // Career-page logo overrides the org logo; banner has no org-level fallback.
    logo: config?.logoStorageKey ? assetUrl('logo') : org.logo,
    logoStyle: config?.logoStyle ?? DEFAULT_CAREER_LOGO_STYLE,
    logoScale: config?.logoScale ?? DEFAULT_CAREER_LOGO_SCALE,
    logoBackdrop: config?.logoBackdrop ?? DEFAULT_CAREER_LOGO_BACKDROP,
    logoBackdropStyle: normalizeCareerLogoBackdropStyle(config?.logoBackdropStyle),
    banner: config?.bannerStorageKey ? assetUrl('banner') : null,
    bannerPosition: config?.bannerPosition ?? 50,
    contentLanguage: config?.contentLanguage ? contentLanguageTag(config.contentLanguage) : null,
    // No row means nobody has published this page yet, so it is not live.
    enabled: config?.enabled ?? false,
  }
}
