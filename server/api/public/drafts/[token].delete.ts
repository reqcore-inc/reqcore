import { draftTokenParamSchema } from '../../../utils/schemas/applicationDraft'
import { deleteDraft, resolveDraftToken } from '../../../utils/application-drafts'

/** DELETE /api/public/drafts/:token — the applicant discards their draft and its files. */
export default defineEventHandler(async (event) => {
  setResponseHeader(event, 'Cache-Control', 'no-store')
  const { token } = await getValidatedRouterParams(event, draftTokenParamSchema.parse)
  const { draft } = await resolveDraftToken(token)
  await deleteDraft(draft)
  setResponseStatus(event, 204)
  return null
})
