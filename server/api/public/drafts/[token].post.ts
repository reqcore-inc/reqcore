import { draftFileKeySchema, draftTokenParamSchema } from '../../../utils/schemas/applicationDraft'
import { assertDraftWritable, attachUploadToDraft, putDraftFile, removeDraftFile, resolveDraftToken } from '../../../utils/application-drafts'

const fileLimit = createRateLimiter({
  windowMs: 60 * 60 * 1000,
  maxRequests: 120,
  message: 'Too many uploads. Please try again later.',
})

/**
 * POST /api/public/drafts/:token  (multipart: `key`, optional `file` or `uploadToken`)
 *
 * Keep a file with the draft as soon as it is chosen, so a long application
 * does not have to be re-attached on every visit. `key` is the question id, or
 * `resume` for the CV. Sent without a file, it removes the one kept for `key`.
 */
export default defineEventHandler(async (event) => {
  setResponseHeader(event, 'Cache-Control', 'no-store')
  await fileLimit(event)
  const { token } = await getValidatedRouterParams(event, draftTokenParamSchema.parse)
  const parts = await readMultipartFormData(event)
  if (!parts) throw createError({ statusCode: 400, statusMessage: 'No form data received', data: { code: 'no_form_data' } })

  const keyPart = parts.find(part => part.name === 'key')
  const parsedKey = draftFileKeySchema.safeParse(keyPart?.data.toString() ?? '')
  if (!parsedKey.success) throw createError({ statusCode: 400, statusMessage: 'Invalid upload key', data: { code: 'field_invalid' } })
  const filePart = parts.find(part => part.name === 'file' && part.filename && part.data?.length)
  // A file already sent in chunks (see /api/public/jobs/:slug/uploads).
  const uploadToken = parts.find(part => part.name === 'uploadToken')?.data.toString().trim()

  const { draft, accepting } = await resolveDraftToken(token)
  assertDraftWritable(accepting)

  if (uploadToken) {
    const file = await attachUploadToDraft(draft, parsedKey.data, uploadToken)
    return { key: parsedKey.data, file }
  }

  if (!filePart) {
    await removeDraftFile(draft, parsedKey.data)
    return { key: parsedKey.data, file: null }
  }
  const file = await putDraftFile(draft, parsedKey.data, { data: Buffer.from(filePart.data), filename: filePart.filename! })
  return { key: parsedKey.data, file }
})
