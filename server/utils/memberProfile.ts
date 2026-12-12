import { and, asc, eq, ne } from 'drizzle-orm'
import { member, memberProfile, user } from '../database/schema'
import type { CareerSection } from '../../shared/career-site'
import {
  fallbackAccountImage,
  memberProfileHandleFromName,
  normalizeMemberProfileLinks,
  type MemberProfileLink,
  type PublicTeamMember,
  type PublicTeamProfile,
} from '../../shared/member-profile'

/**
 * Member profiles — the server half of shared/member-profile.ts.
 *
 * Two readers, one rule: a profile is public only while it is switched on
 * *and* its owner is still a member of the org. The join on `member` is what
 * enforces the second half, so a colleague who is removed from the workspace
 * disappears from the career page in the same request, without a hook on
 * Better Auth's remove-member flow.
 *
 * `db` is a Nitro auto-import.
 */

/** Public serve URL for a member's portrait, keyed by the page's canonical slug. */
export function memberAvatarUrl(canonicalSlug: string, handle: string, version: Date): string {
  return `/api/public/career-page/${canonicalSlug}/team/${encodeURIComponent(handle)}/avatar?v=${version.getTime()}`
}

/**
 * In-dashboard serve URL for a colleague's portrait. Unlike the public one it
 * ignores `visible` — switching a profile off takes it off the career page, not
 * off the team list a colleague sees inside the workspace.
 */
export function memberPortraitUrl(userId: string, version: Date): string {
  return `/api/members/${encodeURIComponent(userId)}/avatar?v=${version.getTime()}`
}

/**
 * The picture to draw for a member inside the dashboard: their org portrait
 * first, the account image from the auth provider second, else null for
 * initials. Mirrors what /api/member-profile/portrait resolves for oneself.
 */
export function resolveMemberImage(
  userId: string,
  profile: { avatarStorageKey: string | null, updatedAt: Date | null } | null | undefined,
  accountImage: string | null | undefined,
): string | null {
  return profile?.avatarStorageKey && profile.updatedAt
    ? memberPortraitUrl(userId, profile.updatedAt)
    : fallbackAccountImage(accountImage)
}

/** A colleague's portrait key, readable by anyone in the same organization. */
export async function findMemberPortrait(orgId: string, userId: string) {
  const [row] = await db
    .select({ avatarStorageKey: memberProfile.avatarStorageKey })
    .from(memberProfile)
    .innerJoin(member, and(eq(member.organizationId, memberProfile.organizationId), eq(member.userId, memberProfile.userId)))
    .where(and(eq(memberProfile.organizationId, orgId), eq(memberProfile.userId, userId)))
    .limit(1)
  return row ?? null
}

const TEAM_COLUMNS = {
  userId: memberProfile.userId,
  handle: memberProfile.handle,
  title: memberProfile.title,
  about: memberProfile.about,
  links: memberProfile.links,
  avatarStorageKey: memberProfile.avatarStorageKey,
  updatedAt: memberProfile.updatedAt,
  name: user.name,
  image: user.image,
} as const

type TeamRow = {
  userId: string
  handle: string
  title: string | null
  about: string | null
  links: MemberProfileLink[]
  avatarStorageKey: string | null
  updatedAt: Date
  name: string
  image: string | null
}

function hasAbout(about: string | null): boolean {
  return !!about?.trim()
}

export function toPublicTeamMember(row: TeamRow, canonicalSlug: string): PublicTeamMember {
  return {
    handle: row.handle,
    name: row.name,
    title: row.title?.trim() || null,
    avatar: row.avatarStorageKey
      ? memberAvatarUrl(canonicalSlug, row.handle, row.updatedAt)
      : fallbackAccountImage(row.image),
    links: normalizeMemberProfileLinks(row.links ?? []),
    hasAbout: hasAbout(row.about),
  }
}

/**
 * Every profile the career page may show, in the order people joined the
 * workspace — founders first, which is usually the order an org would pick.
 */
export async function listVisibleTeam(orgId: string, canonicalSlug: string): Promise<PublicTeamMember[]> {
  const rows = await db
    .select(TEAM_COLUMNS)
    .from(memberProfile)
    .innerJoin(member, and(eq(member.organizationId, memberProfile.organizationId), eq(member.userId, memberProfile.userId)))
    .innerJoin(user, eq(user.id, memberProfile.userId))
    .where(and(eq(memberProfile.organizationId, orgId), eq(memberProfile.visible, true)))
    .orderBy(asc(member.createdAt), asc(user.name))
  return rows.map((r) => toPublicTeamMember(r, canonicalSlug))
}

/** One visible profile by handle, with what its own page needs. */
export async function findVisibleTeamProfile(
  orgId: string,
  canonicalSlug: string,
  handle: string,
): Promise<(PublicTeamProfile & { avatarStorageKey: string | null }) | null> {
  const [row] = await db
    .select(TEAM_COLUMNS)
    .from(memberProfile)
    .innerJoin(member, and(eq(member.organizationId, memberProfile.organizationId), eq(member.userId, memberProfile.userId)))
    .innerJoin(user, eq(user.id, memberProfile.userId))
    .where(and(
      eq(memberProfile.organizationId, orgId),
      eq(memberProfile.handle, handle),
      eq(memberProfile.visible, true),
    ))
    .limit(1)
  if (!row) return null
  return {
    ...toPublicTeamMember(row, canonicalSlug),
    about: hasAbout(row.about) ? row.about : null,
    avatarStorageKey: row.avatarStorageKey,
  }
}

/** The signed-in user's own row in the active org, if they have saved one. */
export async function findOwnProfile(orgId: string, userId: string) {
  return db.query.memberProfile.findFirst({
    where: and(eq(memberProfile.organizationId, orgId), eq(memberProfile.userId, userId)),
  })
}

/**
 * A handle nobody else in the org holds. Tries the base, then base-2, base-3…
 * `excludeUserId` lets a person keep their own handle when re-saving.
 */
export async function uniqueMemberProfileHandle(orgId: string, base: string, excludeUserId?: string): Promise<string> {
  const taken = new Set(
    (await db
      .select({ handle: memberProfile.handle })
      .from(memberProfile)
      .where(excludeUserId
        ? and(eq(memberProfile.organizationId, orgId), ne(memberProfile.userId, excludeUserId))
        : eq(memberProfile.organizationId, orgId)))
      .map((r) => r.handle),
  )
  if (!taken.has(base)) return base
  for (let n = 2; n < 1000; n++) {
    const candidate = `${base.slice(0, 36)}-${n}`
    if (!taken.has(candidate)) return candidate
  }
  return `${base.slice(0, 30)}-${crypto.randomUUID().slice(0, 6)}`
}

/** True when another member of the org already uses this handle. */
export async function memberProfileHandleTaken(orgId: string, handle: string, excludeUserId: string): Promise<boolean> {
  const clash = await db.query.memberProfile.findFirst({
    where: and(
      eq(memberProfile.organizationId, orgId),
      eq(memberProfile.handle, handle),
      ne(memberProfile.userId, excludeUserId),
    ),
    columns: { id: true },
  })
  return !!clash
}

/**
 * The person's row, created on first touch. Uploading a portrait before ever
 * pressing Save is the common path, and it needs a row to hang the key on.
 */
export async function ensureOwnProfile(orgId: string, userId: string, userName: string) {
  const existing = await findOwnProfile(orgId, userId)
  if (existing) return existing
  const handle = await uniqueMemberProfileHandle(orgId, memberProfileHandleFromName(userName))
  const [created] = await db
    .insert(memberProfile)
    .values({ organizationId: orgId, userId, handle })
    .onConflictDoNothing({ target: [memberProfile.organizationId, memberProfile.userId] })
    .returning()
  // A concurrent first touch won the insert; read what it wrote.
  return created ?? (await findOwnProfile(orgId, userId))!
}

/**
 * Whether the team block is on the org's live page. Published builder content
 * decides it directly; an org that never published gets the derived page,
 * which carries the block whenever anyone has a visible profile.
 */
export function teamSectionIsLive(publishedSections: CareerSection[] | null | undefined): boolean {
  if (!publishedSections?.length) return true
  return publishedSections.some((s) => s.type === 'team' && s.visible)
}
