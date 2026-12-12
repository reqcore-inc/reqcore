import { draftTokenParamSchema } from '../../../utils/schemas/applicationDraft'
import { resolveDraftToken, summarizeDraftFiles } from '../../../utils/application-drafts'

/**
 * GET /api/public/drafts/:token
 *
 * The saved draft for the form to reload: what was typed, which files are
 * kept, and whether the programme still takes applications. The token is the
 * only credential, so the response is never cached.
 */
export default defineEventHandler(async (event) => {
  setResponseHeader(event, 'Cache-Control', 'no-store')
  setResponseHeader(event, 'Referrer-Policy', 'no-referrer')
  const { token } = await getValidatedRouterParams(event, draftTokenParamSchema.parse)
  const { draft, job, accepting } = await resolveDraftToken(token)
  return {
    jobSlug: job.slug,
    accepting,
    email: draft.email,
    data: draft.data,
    files: summarizeDraftFiles(draft.files),
    updatedAt: draft.updatedAt,
  }
})
