import { z } from 'zod'
import { BULK_EMAIL_MAX_RECIPIENTS } from '~~/shared/bulk-actions'

export const candidateMessageIdParamSchema = z.object({
  id: z.string().uuid(),
})

export const sendCandidateMessageSchema = z.object({
  applicationId: z.string().uuid(),
  requestId: z.string().uuid(),
  subject: z.string().trim().min(1).max(300),
  body: z.string().trim().min(1).max(20_000),
})

/**
 * One message written once and sent to a selection of applicants. No
 * attachments and no client-supplied message ids: the subject and body are
 * rendered per recipient (see shared/bulk-actions.ts) and each send gets its
 * own row server-side.
 */
export const bulkSendCandidateMessageSchema = z.object({
  applicationIds: z.array(z.string().uuid()).min(1).max(BULK_EMAIL_MAX_RECIPIENTS),
  subject: z.string().trim().min(1).max(300),
  body: z.string().trim().min(1).max(20_000),
})

export const candidateInboxQuerySchema = z.object({
  applicationId: z.string().uuid().optional(),
  jobId: z.string().uuid().optional(),
  unread: z.coerce.boolean().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
})
