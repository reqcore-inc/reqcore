/**
 * Member profiles — the people behind an org's career page.
 *
 * Every member of an organization can fill in a public profile: a portrait,
 * a job title, a short "about" in markdown and a handful of social links.
 * Profiles that are switched on appear in the career page's team section and
 * each gets its own page under the career site:
 *
 *   /career/:slug/team/:handle
 *
 * A profile belongs to a (user, organization) pair rather than to the user
 * alone: the same person can be "Head of Sales" at one workspace and an
 * external recruiter at another, and the two employers must not see each
 * other's copy.
 *
 * Isomorphic — used by the Nitro API (validation, the public payload), the
 * public pages, the builder preview and the settings page — so it stays free
 * of framework imports.
 */

// ─────────────────────────────────────────────
// Links
// ─────────────────────────────────────────────

export const MEMBER_PROFILE_LINK_TYPES = ['linkedin', 'github', 'x', 'instagram', 'website'] as const
export type MemberProfileLinkType = (typeof MEMBER_PROFILE_LINK_TYPES)[number]

export interface MemberProfileLink {
  type: MemberProfileLinkType
  /** Absolute https URL, normalised by `normalizeMemberProfileLink`. */
  url: string
}

/**
 * Where each link type may point. Social links are pinned to their network's
 * host so a "LinkedIn" button cannot be made to open an arbitrary site; the
 * website link is free but must still be http(s).
 */
export const MEMBER_PROFILE_LINK_META: Record<MemberProfileLinkType, {
  label: string
  hosts: readonly string[]
  placeholder: string
}> = {
  linkedin: { label: 'LinkedIn', hosts: ['linkedin.com'], placeholder: 'linkedin.com/in/your-name' },
  github: { label: 'GitHub', hosts: ['github.com'], placeholder: 'github.com/your-handle' },
  x: { label: 'X', hosts: ['x.com', 'twitter.com'], placeholder: 'x.com/your-handle' },
  instagram: { label: 'Instagram', hosts: ['instagram.com'], placeholder: 'instagram.com/your-handle' },
  website: { label: 'Website', hosts: [], placeholder: 'https://your-site.com' },
}

// ─────────────────────────────────────────────
// Limits — mirrored by the Zod schema on the server.
// ─────────────────────────────────────────────

export const MEMBER_PROFILE_LIMITS = {
  handleMin: 2,
  handleMax: 40,
  title: 80,
  about: 3000,
  linkUrl: 300,
  /** Raw upload cap; the server re-encodes to a square WebP. */
  avatarUploadMaxBytes: 8 * 1024 * 1024,
  /** Edge of the stored portrait, in pixels. */
  avatarOutputPx: 640,
} as const

/** URL segment: lowercase letters, digits and single hyphens. */
export const MEMBER_PROFILE_HANDLE_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/**
 * Handles that would collide with the team routes themselves or read as
 * something they are not.
 */
export const RESERVED_MEMBER_PROFILE_HANDLES = new Set([
  'team', 'admin', 'api', 'avatar', 'jobs', 'careers', 'career', 'new', 'edit', 'me',
])

export function isValidMemberProfileHandle(handle: string): boolean {
  return handle.length >= MEMBER_PROFILE_LIMITS.handleMin
    && handle.length <= MEMBER_PROFILE_LIMITS.handleMax
    && MEMBER_PROFILE_HANDLE_RE.test(handle)
    && !RESERVED_MEMBER_PROFILE_HANDLES.has(handle)
}

/**
 * "Ola Nordmann" → "ola-nordmann". Diacritics are folded ("Ø" → "o") so a
 * Norwegian name gives a URL a visitor can type. Empty or all-symbol names
 * fall back to "member"; the server then de-duplicates with a numeric suffix.
 */
export function memberProfileHandleFromName(name: string): string {
  const folded = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ø/gi, 'o')
    .replace(/æ/gi, 'ae')
    .replace(/ß/g, 'ss')
    .toLowerCase()
  const handle = folded
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
    .slice(0, MEMBER_PROFILE_LIMITS.handleMax)
    .replace(/-+$/g, '')
  if (!handle || handle.length < MEMBER_PROFILE_LIMITS.handleMin || RESERVED_MEMBER_PROFILE_HANDLES.has(handle)) {
    return 'member'
  }
  return handle
}

/**
 * Turn what someone pasted into an absolute https URL on the right host, or
 * null when it cannot be one. Accepts bare "linkedin.com/in/x" and
 * "www.github.com/x"; rejects other schemes, other hosts for social types,
 * and anything that is not a URL at all.
 */
export function normalizeMemberProfileLink(type: MemberProfileLinkType, raw: string): string | null {
  const value = raw.trim()
  if (!value) return null
  if (value.length > MEMBER_PROFILE_LIMITS.linkUrl) return null
  let url: URL
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value}`)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  if (url.username || url.password) return null
  const host = url.hostname.toLowerCase().replace(/^www\./, '')
  const meta = MEMBER_PROFILE_LINK_META[type]
  if (meta.hosts.length) {
    const ok = meta.hosts.some((h) => host === h || host.endsWith(`.${h}`))
    if (!ok) return null
    // Social networks are https-only; a pasted http:// link is the same page.
    url.protocol = 'https:'
    // A bare host ("linkedin.com") is not a profile.
    if (url.pathname === '/' || url.pathname === '') return null
  }
  url.hash = ''
  return url.toString()
}

/** Drop duplicates and empties; one link per type, in the canonical order. */
export function normalizeMemberProfileLinks(links: MemberProfileLink[]): MemberProfileLink[] {
  const byType = new Map<MemberProfileLinkType, string>()
  for (const link of links) {
    if (byType.has(link.type)) continue
    const url = normalizeMemberProfileLink(link.type, link.url)
    if (url) byType.set(link.type, url)
  }
  return MEMBER_PROFILE_LINK_TYPES
    .filter((t) => byType.has(t))
    .map((t) => ({ type: t, url: byType.get(t)! }))
}

// ─────────────────────────────────────────────
// Public shapes
// ─────────────────────────────────────────────

/** A card on the career page's team section. */
export interface PublicTeamMember {
  handle: string
  name: string
  title: string | null
  /** Portrait URL, or null for an initials tile. */
  avatar: string | null
  links: MemberProfileLink[]
  /** Whether the profile page has an "about" worth linking to. */
  hasAbout: boolean
}

/** The full profile page. */
export interface PublicTeamProfile extends PublicTeamMember {
  /** Markdown. Rendered through the same sanitised pipeline as job descriptions. */
  about: string | null
}

/**
 * The account image (an OAuth avatar, typically) is an acceptable stand-in
 * for a portrait nobody uploaded — but only when it is an http(s) URL. Anything
 * else would be echoed straight into an `<img src>`.
 *
 * Isomorphic: the public team payload and the dashboard chrome resolve a
 * missing portrait the same way, so the same face follows you everywhere.
 */
export function fallbackAccountImage(image: string | null | undefined): string | null {
  const value = image?.trim()
  return value && /^https?:\/\//i.test(value) ? value : null
}

export function memberInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('') || '·'
}

/**
 * Stand-ins for the builder preview, so an org whose people have not filled
 * anything in yet still sees what the section will look like.
 */
export const SAMPLE_TEAM_MEMBERS: PublicTeamMember[] = [
  { handle: 'sample-1', name: 'Nora Berg', title: 'Head of People', avatar: null, links: [{ type: 'linkedin', url: 'https://www.linkedin.com/' }], hasAbout: true },
  { handle: 'sample-2', name: 'Jonas Lind', title: 'Engineering Manager', avatar: null, links: [{ type: 'github', url: 'https://github.com/' }, { type: 'linkedin', url: 'https://www.linkedin.com/' }], hasAbout: true },
  { handle: 'sample-3', name: 'Amina Haddad', title: 'Product Designer', avatar: null, links: [{ type: 'website', url: 'https://example.com/' }], hasAbout: true },
  { handle: 'sample-4', name: 'Erik Solheim', title: 'Account Executive', avatar: null, links: [], hasAbout: false },
]
