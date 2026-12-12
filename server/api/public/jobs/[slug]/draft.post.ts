import { z } from 'zod'
import { startDraftSchema } from '../../../../utils/schemas/applicationDraft'
import { findDraftableJob, startDraft } from '../../../../utils/application-drafts'

/** Each first save mails a link, so per-IP budget is modest. */
const startDraftLimit = createRateLimiter({
  windowMs: 60 * 60 * 1000,
  maxRequests: 20,
  message: 'Too many requests. Please try again later.',
})

/**
 * POST /api/public/jobs/:slug/draft  { email, data }
 *
 * "Save and continue later" from a form that has no draft yet. Creates the
 * draft and returns its token, or — when the address already has one for this
 * programme — leaves it alone and mails its link again. See startDraft.
 */
export default defineEventHandler(async (event) => {
  setResponseHeader(event, 'Cache-Control', 'no-store')
  await startDraftLimit(event)
  const { slug } = await getValidatedRouterParams(event, z.object({ slug: z.string().min(1).max(200) }).parse)
  const body = await readValidatedBody(event, startDraftSchema.parse)
  const jobRow = await findDraftableJob(slug)
  return await startDraft({ jobRow, email: body.email, data: body.data })
})
