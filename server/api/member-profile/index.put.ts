import { memberProfile } from '../../database/schema'
import { updateMemberProfileSchema } from '../../utils/schemas/memberProfile'
import { memberProfileHandleTaken } from '../../utils/memberProfile'
import { normalizeMemberProfileLinks } from '../../../shared/member-profile'

/**
 * PUT /api/member-profile
 *
 * Save the signed-in user's public profile in the active org. Any member may
 * edit their own — there is no permission to check beyond membership, because
 * the row is theirs and only theirs. Upserts, so the first save creates it.
 */
export default defineEventHandler(async (event) => {
  const session = await requireAuth(event)
  const orgId = session.session.activeOrganizationId
  const userId = session.user.id

  const input = await readValidatedBody(event, updateMemberProfileSchema.parse)

  if (await memberProfileHandleTaken(orgId, input.handle, userId)) {
    throw createError({ statusCode: 409, statusMessage: 'A colleague already uses that profile URL. Pick another.' })
  }

  const values = {
    handle: input.handle,
    title: input.title?.trim() || null,
    about: input.about?.trim() || null,
    links: normalizeMemberProfileLinks(input.links),
    visible: input.visible,
    updatedAt: new Date(),
  }

  const [saved] = await db
    .insert(memberProfile)
    .values({ organizationId: orgId, userId, ...values })
    .onConflictDoUpdate({
      target: [memberProfile.organizationId, memberProfile.userId],
      set: values,
    })
    .returning({
      handle: memberProfile.handle,
      title: memberProfile.title,
      about: memberProfile.about,
      links: memberProfile.links,
      visible: memberProfile.visible,
      avatarStorageKey: memberProfile.avatarStorageKey,
      updatedAt: memberProfile.updatedAt,
    })

  logApiRequest(event, session, 'member_profile.updated', { visible: input.visible })

  return {
    exists: true,
    handle: saved!.handle,
    title: saved!.title,
    about: saved!.about,
    links: saved!.links,
    visible: saved!.visible,
    hasAvatar: !!saved!.avatarStorageKey,
    avatarUrl: saved!.avatarStorageKey ? `/api/member-profile/avatar?v=${saved!.updatedAt.getTime()}` : null,
    updatedAt: saved!.updatedAt,
  }
})
