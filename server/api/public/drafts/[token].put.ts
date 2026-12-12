import { eq } from 'drizzle-orm'
import { applicationDraft } from '../../../database/schema'
import { draftTokenParamSchema, updateDraftSchema } from '../../../utils/schemas/applicationDraft'
import { assertDraftWritable, resolveDraftToken } from '../../../utils/application-drafts'

/** Autosave fires every couple of seconds of typing; the token is the real limit. */
const autosaveLimit = createRateLimiter({
  windowMs: 60 * 60 * 1000,
  maxRequests: 1200,
  message: 'Too many saves. Please try again later.',
})

/** PUT /api/public/drafts/:token  { data } — autosave what was typed. */
export default defineEventHandler(async (event) => {
  setResponseHeader(event, 'Cache-Control', 'no-store')
  await autosaveLimit(event)
  const { token } = await getValidatedRouterParams(event, draftTokenParamSchema.parse)
  const body = await readValidatedBody(event, updateDraftSchema.parse)
  const { draft, accepting } = await resolveDraftToken(token)
  assertDraftWritable(accepting)
  const updatedAt = new Date()
  await db.update(applicationDraft).set({ data: body.data, updatedAt }).where(eq(applicationDraft.id, draft.id))
  return { updatedAt }
})
