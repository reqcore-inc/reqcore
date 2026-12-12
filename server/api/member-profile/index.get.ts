import { eq } from 'drizzle-orm'
import { careerPage, organization } from '../../database/schema'
import { tierHasFeature } from '../../../shared/billing'
import { resolveOrgPlanId } from '../../utils/billing/plan'
import { findOwnProfile, teamSectionIsLive, uniqueMemberProfileHandle } from '../../utils/memberProfile'
import { memberProfileHandleFromName, normalizeMemberProfileLinks } from '../../../shared/member-profile'
import { DEFAULT_CAREER_THEME, type CareerTheme } from '../../../shared/career-site'

/**
 * GET /api/member-profile
 *
 * The signed-in user's public profile in the active org, plus what the
 * settings page needs around it: where the profile will be shown (the career
 * page path and whether its team block is live) and the career theme, so the
 * preview card is drawn in the org's own colours.
 *
 * Always 200. A person who has never saved gets defaults and a suggested
 * handle derived from their name, already de-duplicated against colleagues.
 */
export default defineEventHandler(async (event) => {
  const session = await requireAuth(event)
  const orgId = session.session.activeOrganizationId
  const userId = session.user.id

  const [profile, org, config, tier] = await Promise.all([
    findOwnProfile(orgId, userId),
    db.query.organization.findFirst({
      where: eq(organization.id, orgId),
      columns: { name: true, slug: true },
    }),
    db.query.careerPage.findFirst({
      where: eq(careerPage.organizationId, orgId),
      columns: { enabled: true, slug: true, accentColor: true, theme: true, sections: true },
    }),
    resolveOrgPlanId(orgId),
  ])

  const canonicalSlug = config?.slug ?? org?.slug ?? orgId
  const suggestedHandle = profile?.handle
    ?? (await uniqueMemberProfileHandle(orgId, memberProfileHandleFromName(session.user.name)))

  const theme: CareerTheme = {
    ...DEFAULT_CAREER_THEME,
    ...(config?.theme ?? {}),
    accentColor: config?.theme?.accentColor ?? config?.accentColor ?? null,
  }

  return {
    profile: {
      exists: !!profile,
      handle: suggestedHandle,
      title: profile?.title ?? null,
      about: profile?.about ?? null,
      links: normalizeMemberProfileLinks(profile?.links ?? []),
      visible: profile?.visible ?? true,
      hasAvatar: !!profile?.avatarStorageKey,
      /** Own-portrait URL for the settings page; authenticated, so it works while hidden. */
      avatarUrl: profile?.avatarStorageKey ? `/api/member-profile/avatar?v=${profile.updatedAt.getTime()}` : null,
      updatedAt: profile?.updatedAt ?? null,
    },
    user: {
      name: session.user.name,
      email: session.user.email,
      image: session.user.image ?? null,
    },
    org: { name: org?.name ?? '' },
    careerPage: {
      canUse: tierHasFeature(tier, 'careerPage'),
      /** No row = the org has never published its career page. */
      enabled: config?.enabled ?? false,
      path: `/career/${canonicalSlug}`,
      hasPublishedContent: !!config?.sections?.length,
      teamSectionLive: teamSectionIsLive(config?.sections ?? null),
    },
    theme,
  }
})
