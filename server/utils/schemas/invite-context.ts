import { z } from 'zod'
import { JOB_ROLES } from '../../../shared/access'
import { INVITE_CONTEXT_TYPES } from '../../../shared/invite-context'
import { ASSIGNABLE_ORG_ROLES } from '../../../shared/permissions'

export const INVITE_NOTE_MAX_LENGTH = 500

/**
 * POST /api/invite-context — invite someone to one job, candidate or
 * interview. Same grantee shape as the hiring-team endpoint: an existing
 * member by user id, or an email that gets an org invitation.
 */
export const createContextualInviteSchema = z.object({
  resourceType: z.enum(INVITE_CONTEXT_TYPES),
  resourceId: z.string().trim().min(1).max(64),
  /** For a candidate: which of their applications the access goes through. */
  applicationId: z.string().uuid().optional(),
  userId: z.string().trim().min(1).max(64).optional(),
  email: z.string().trim().email().max(255).optional(),
  /** Role on the job the thing belongs to. Defaults per resource type. */
  jobRole: z.enum(JOB_ROLES).optional(),
  /** Org role for someone who has to be invited first. Defaults from the job role. */
  orgRole: z.enum(ASSIGNABLE_ORG_ROLES).optional(),
  note: z.string().trim().max(INVITE_NOTE_MAX_LENGTH).optional(),
}).refine(v => v.userId || v.email, { message: 'A member or an email address is required' })

export const invitationIdParamSchema = z.object({
  invitationId: z.string().trim().min(1).max(128),
})
