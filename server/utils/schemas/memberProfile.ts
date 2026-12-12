import { z } from 'zod'
import {
  MEMBER_PROFILE_LIMITS,
  MEMBER_PROFILE_LINK_TYPES,
  isValidMemberProfileHandle,
  normalizeMemberProfileLink,
} from '../../../shared/member-profile'

// ─────────────────────────────────────────────
// Member profile validation — see shared/member-profile.ts
// ─────────────────────────────────────────────

export const memberProfileHandleSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(MEMBER_PROFILE_LIMITS.handleMin, `Use at least ${MEMBER_PROFILE_LIMITS.handleMin} characters`)
  .max(MEMBER_PROFILE_LIMITS.handleMax, `Keep it under ${MEMBER_PROFILE_LIMITS.handleMax} characters`)
  .refine(isValidMemberProfileHandle, 'Use lowercase letters, numbers and hyphens only')

/**
 * One social link. The URL is normalised (scheme added, host checked against
 * the network) and rejected when it cannot be made safe — a LinkedIn button
 * must open LinkedIn.
 */
const memberProfileLinkSchema = z.object({
  type: z.enum(MEMBER_PROFILE_LINK_TYPES),
  url: z.string().trim().max(MEMBER_PROFILE_LIMITS.linkUrl),
}).superRefine((link, ctx) => {
  if (link.url && !normalizeMemberProfileLink(link.type, link.url)) {
    ctx.addIssue({ code: 'custom', path: ['url'], message: `That is not a valid ${link.type === 'website' ? 'web address' : `${link.type} link`}` })
  }
})

/** Body of PUT /api/member-profile. */
export const updateMemberProfileSchema = z.object({
  handle: memberProfileHandleSchema,
  title: z.string().trim().max(MEMBER_PROFILE_LIMITS.title).nullable(),
  about: z.string().max(MEMBER_PROFILE_LIMITS.about).nullable(),
  links: z.array(memberProfileLinkSchema).max(MEMBER_PROFILE_LINK_TYPES.length),
  visible: z.boolean(),
})

export type UpdateMemberProfileInput = z.infer<typeof updateMemberProfileSchema>

/** Route param of the public profile endpoints. */
export const memberProfileHandleParamSchema = z.object({
  handle: z.string().trim().toLowerCase().max(MEMBER_PROFILE_LIMITS.handleMax),
})

/** Route param of GET /api/members/:userId/avatar. */
export const memberUserIdParamSchema = z.object({
  userId: z.string().trim().min(1).max(64),
})
