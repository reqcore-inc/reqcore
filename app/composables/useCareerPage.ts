import {
  buildLegacyContent,
  resolvePublishedContent,
  DEFAULT_CAREER_LOGO_STYLE,
  DEFAULT_CAREER_LOGO_SCALE,
  DEFAULT_CAREER_LOGO_BACKDROP,
  normalizeCareerLogoBackdropStyle,
  type CareerSiteContent,
  type CareerLogoStyle,
  type CareerLogoBackdropStyle,
} from '~~/shared/career-site'
import type { ContentLanguage } from '~~/shared/content-language'

/**
 * What `POST /api/career-page/generate` hands back: a career page drafted by AI
 * from a FINN ad the org already published. Nothing is saved server-side — the
 * builder puts `content` in its working copy and its ordinary autosave writes
 * the draft, so an import is discarded like any other unpublished change.
 */
export interface CareerPageImportResult {
  adUrl: string
  companyName: string | null
  content: CareerSiteContent
  /** The ad's logo filled the org's empty career-page logo slot. */
  logoImported: boolean
}

export interface CareerLibraryAsset {
  id: string
  url: string
  width: number | null
  height: number | null
  sizeBytes: number
  fileName: string
  /** What to render: the author's text if they wrote one, else the filename fallback. */
  alt: string
  /** What the author actually typed. NULL = never set; '' = marked decorative. */
  altText: string | null
  createdAt: string
}

/**
 * Composable for the active org's career-page configuration.
 * Wraps the /api/career-page endpoints: identity settings (slug, live switch,
 * logo/banner slots), the builder's draft + publish flow, and the media
 * library. Derives the public career-page URL from the active org's slug.
 */
export function useCareerPage() {
  const localePath = useLocalePath()
  const { activeOrg } = useCurrentOrg()

  const { data, status, refresh } = useFetch('/api/career-page', {
    key: 'career-page',
    headers: useRequestHeaders(['cookie']),
  })

  const canUse = computed(() => data.value?.canUse ?? false)
  const enabled = computed(() => data.value?.enabled ?? false)
  const slug = computed(() => data.value?.slug ?? null)
  const bannerPosition = computed(() => data.value?.bannerPosition ?? 50)
  const publishedAt = computed(() => data.value?.publishedAt ?? null)
  /**
   * The language the org writes to candidates in, or NULL if never chosen.
   * Drives `<html lang>` on the public pages and the language of candidate
   * emails — see shared/content-language.ts.
   */
  const contentLanguage = computed<ContentLanguage | null>(
    () => (data.value?.contentLanguage as ContentLanguage | null) ?? null)

  /** True once the org has published from the builder at least once. */
  const hasPublishedContent = computed(() => !!data.value?.sections?.length)

  /** What the public page shows right now (published, or the legacy-derived page). */
  const publishedContent = computed<CareerSiteContent>(() => {
    const d = data.value
    const legacy = {
      headline: d?.headline ?? null,
      description: d?.description ?? null,
      accentColor: d?.accentColor ?? null,
      orgName: activeOrg.value?.name ?? '',
      hasOpenApplication: d?.hasOpenApplication ?? false,
    }
    if (!d) return buildLegacyContent(legacy)
    return resolvePublishedContent(
      { theme: (d.theme as CareerSiteContent['theme'] | null) ?? null, sections: (d.sections as CareerSiteContent['sections'] | null) ?? null },
      legacy,
    )
  })

  /** Unpublished builder state, if any. */
  const draft = computed<(CareerSiteContent & { savedAt: string }) | null>(
    () => (data.value?.draft as (CareerSiteContent & { savedAt: string }) | null) ?? null,
  )

  /**
   * The slug that resolves the public page: the custom slug if set, otherwise
   * the org slug.
   */
  const publicSlug = computed(() => slug.value || activeOrg.value?.slug || null)

  /** Public career-page path for the active org (locale-prefixed). */
  const careerPagePath = computed(() => {
    if (!publicSlug.value) return null
    return localePath(`/career/${publicSlug.value}`)
  })

  // ─────────────────────────────────────────────
  // Brand slots (logo + hero banner)
  // ─────────────────────────────────────────────
  // Cache-busting version so a fresh upload replaces the shown image.
  const assetVersion = computed(() =>
    data.value?.updatedAt ? new Date(data.value.updatedAt).getTime() : 0)

  function assetUrl(kind: 'logo' | 'banner') {
    const slug = activeOrg.value?.slug
    if (!slug) return null
    return `/api/public/career-page/${slug}/asset?kind=${kind}&v=${assetVersion.value}`
  }

  /** Serve URL for the uploaded career-page logo, or null if none is set. */
  const logoUrl = computed(() => (data.value?.hasLogo ? assetUrl('logo') : null))
  /** Serve URL for the uploaded hero banner, or null if none is set. */
  const bannerUrl = computed(() => (data.value?.hasBanner ? assetUrl('banner') : null))
  /** How the logo is shown next to the company name (see CAREER_LOGO_STYLES). */
  const logoStyle = computed<CareerLogoStyle>(() => data.value?.logoStyle ?? DEFAULT_CAREER_LOGO_STYLE)
  /** Logo size as a percent of each slot's default (50-200). */
  const logoScale = computed(() => data.value?.logoScale ?? DEFAULT_CAREER_LOGO_SCALE)
  /** Whether the logo gets a plate behind it. */
  const logoBackdrop = computed(() => data.value?.logoBackdrop ?? DEFAULT_CAREER_LOGO_BACKDROP)
  /** Which plate: a preset keyword, or a custom `#rrggbb` colour. */
  const logoBackdropStyle = computed<CareerLogoBackdropStyle>(() =>
    normalizeCareerLogoBackdropStyle(data.value?.logoBackdropStyle))

  /** Upload a logo or banner image. Persists immediately, then refreshes. */
  async function uploadAsset(kind: 'logo' | 'banner', file: File) {
    const body = new FormData()
    body.append('kind', kind)
    body.append('file', file)
    await $fetch('/api/career-page/asset', { method: 'POST', body })
    await refresh()
  }

  /** Remove a previously uploaded logo or banner. */
  async function removeAsset(kind: 'logo' | 'banner') {
    await $fetch('/api/career-page/asset', { method: 'DELETE', query: { kind } })
    await refresh()
  }

  // ─────────────────────────────────────────────
  // Media library (section images)
  // ─────────────────────────────────────────────
  const library = computed<CareerLibraryAsset[]>(() =>
    (data.value?.assets ?? []).map((a) => ({ ...a, createdAt: String(a.createdAt) })))

  /** id → asset lookup the renderer consumes. */
  const libraryMap = computed<Record<string, { url: string; alt: string; width: number | null; height: number | null }>>(() => {
    const out: Record<string, { url: string; alt: string; width: number | null; height: number | null }> = {}
    for (const a of library.value) out[a.id] = { url: a.url, alt: a.alt, width: a.width, height: a.height }
    return out
  })

  async function uploadLibraryImage(file: File): Promise<CareerLibraryAsset> {
    const body = new FormData()
    body.append('file', file)
    const created = await $fetch('/api/career-page/assets', { method: 'POST', body })
    await refresh()
    return { ...created, createdAt: String(created.createdAt) }
  }

  /**
   * Save alt text on a library image. Pass `''` to mark it decorative, or
   * `null` to clear it back to the filename fallback.
   */
  async function setLibraryImageAlt(id: string, alt: string | null) {
    await $fetch(`/api/career-page/assets/${id}`, { method: 'PATCH', body: { alt } })
    await refresh()
  }

  async function deleteLibraryImage(id: string) {
    await $fetch(`/api/career-page/assets/${id}`, { method: 'DELETE' })
    await refresh()
  }

  // ─────────────────────────────────────────────
  // Settings + builder persistence
  // ─────────────────────────────────────────────
  async function updateCareerPage(payload: {
    enabled?: boolean
    slug?: string | null
    bannerPosition?: number
    logoStyle?: CareerLogoStyle
    logoScale?: number
    logoBackdrop?: boolean
    logoBackdropStyle?: CareerLogoBackdropStyle
    contentLanguage?: ContentLanguage | null
  }) {
    await $fetch('/api/career-page', { method: 'PUT', body: payload })
    await refresh()
  }

  /** Autosave the working copy. Does not touch the public page. */
  async function saveDraft(content: CareerSiteContent) {
    return await $fetch('/api/career-page/draft', { method: 'PUT', body: content })
  }

  /** Make the given content live and clear the draft. */
  async function publish(content: CareerSiteContent) {
    const result = await $fetch('/api/career-page/publish', { method: 'POST', body: content })
    await refresh()
    return result
  }

  async function discardDraft() {
    await $fetch('/api/career-page/draft', { method: 'DELETE' })
    await refresh()
  }

  return {
    config: data,
    canUse,
    enabled,
    slug,
    publicSlug,
    bannerPosition,
    publishedAt,
    contentLanguage,
    hasPublishedContent,
    publishedContent,
    draft,
    status,
    careerPagePath,
    logoUrl,
    logoStyle,
    logoScale,
    logoBackdrop,
    logoBackdropStyle,
    bannerUrl,
    library,
    libraryMap,
    updateCareerPage,
    uploadAsset,
    removeAsset,
    uploadLibraryImage,
    deleteLibraryImage,
    setLibraryImageAlt,
    saveDraft,
    publish,
    discardDraft,
    refresh,
  }
}
