import { CANDIDATE_MESSAGE_MAX_REQUEST_BYTES } from '~~/shared/candidate-messaging'
import { requireCandidateMessagingConfig } from '../../utils/candidate-messaging-config'
import {
  CandidateMessageAttachmentError,
  validateCandidateMessageAttachments,
  type ValidatedCandidateMessageAttachment,
} from '../../utils/candidate-message-attachments'
import { sendCandidateMessage } from '../../utils/candidate-message-send'
import { sendCandidateMessageSchema } from '../../utils/schemas/candidate-message'

/**
 * POST /api/candidate-messages/send
 * Send one recruiter-written message into a candidate's conversation.
 *
 * The request handling (multipart, attachments) lives here; everything that
 * happens to the message itself is shared with bulk sending — see
 * `sendCandidateMessage`.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { candidateMessage: ['create'] })
  assertEmailVerified(session.user)
  const orgId = session.session.activeOrganizationId
  const tier = await assertPlanFeature(orgId, 'candidateMessaging')
  const { replyDomain } = requireCandidateMessagingConfig()
  const { body, files } = await readCandidateMessageRequest(event)
  await requireApplicationAccess(event, session, body.applicationId, 'schedule')

  return sendCandidateMessage({
    organizationId: orgId,
    sender: session.user,
    tier,
    replyDomain,
    applicationId: body.applicationId,
    requestId: body.requestId,
    subject: body.subject,
    body: body.body,
    attachments: files,
  })
})

async function readCandidateMessageRequest(event: Parameters<typeof getHeader>[0]) {
  const contentType = getHeader(event, 'content-type') ?? ''
  if (!contentType.toLowerCase().includes('multipart/form-data')) {
    return {
      body: await readValidatedBody(event, sendCandidateMessageSchema.parse),
      files: [] as ValidatedCandidateMessageAttachment[],
    }
  }

  // Bound how much we buffer into memory before readMultipartFormData reads the
  // body. A finite Content-Length is required: Node frames the request body to
  // exactly that many bytes, so validating the header here caps the actual
  // buffered size. This also rejects chunked/Transfer-Encoding uploads that omit
  // Content-Length — those would otherwise skip this guard and let the body grow
  // unbounded in memory. The per-file and total-size limits below still apply to
  // the actual bytes received.
  const declaredBytes = Number(getHeader(event, 'content-length'))
  if (!Number.isFinite(declaredBytes)) {
    throw createError({ statusCode: 411, statusMessage: 'A Content-Length header is required for attachment uploads.' })
  }
  if (declaredBytes > CANDIDATE_MESSAGE_MAX_REQUEST_BYTES) {
    throw createError({ statusCode: 413, statusMessage: 'Attachments can be at most 20 MB in total.' })
  }

  const form = await readMultipartFormData(event)
  if (!form) throw createError({ statusCode: 400, statusMessage: 'No message data received' })

  const field = (name: string) => form.find(part => part.name === name && !part.filename)?.data.toString('utf8')
  const parsed = sendCandidateMessageSchema.safeParse({
    applicationId: field('applicationId'),
    requestId: field('requestId'),
    subject: field('subject'),
    body: field('body'),
  })
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Invalid message data' })
  const body = parsed.data

  try {
    const files = await validateCandidateMessageAttachments(
      form
        .filter(part => part.name === 'attachments' && part.filename)
        .map(part => ({ data: part.data, filename: part.filename })),
    )
    return { body, files }
  }
  catch (error) {
    if (error instanceof CandidateMessageAttachmentError) {
      throw createError({ statusCode: error.statusCode, statusMessage: error.message })
    }
    throw error
  }
}
