import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { jobQuestion } from '../../../../database/schema'
import { findDraftableJob } from '../../../../utils/application-drafts'
import { startApplicantUpload } from '../../../../utils/applicant-uploads'
import { applicantFileTooLarge, resolveApplicantUploadLimit } from '../../../../utils/upload-limit'
import { extensionAllowed, extensionList, normalizeFileKinds } from '../../../../../shared/applicant-file-kinds'

const startLimit = createRateLimiter({
  windowMs: 60 * 60 * 1000,
  maxRequests: 200,
  message: 'Too many uploads. Please try again later.',
})

const bodySchema = z.object({
  questionId: z.string().min(1).max(100),
  filename: z.string().min(1).max(500),
  size: z.number().int().min(1),
})

/**
 * POST /api/public/jobs/:slug/uploads  { questionId, filename, size }
 *
 * Start a chunked upload for a file-upload question. Returns a token; the
 * browser then sends the file in pieces (PUT /api/public/uploads/:token/chunks/:n)
 * and finishes with POST /api/public/uploads/:token/complete. The form submits
 * the token in place of the file.
 *
 * Size and extension are checked here so a wrong file fails before the first
 * byte is sent; the real type check happens on the stored bytes at the end.
 */
export default defineEventHandler(async (event) => {
  setResponseHeader(event, 'Cache-Control', 'no-store')
  await startLimit(event)
  const { slug } = await getValidatedRouterParams(event, z.object({ slug: z.string().min(1).max(200) }).parse)
  const body = await readValidatedBody(event, bodySchema.parse)
  const jobRow = await findDraftableJob(slug)

  const question = await db.query.jobQuestion.findFirst({
    where: and(eq(jobQuestion.id, body.questionId), eq(jobQuestion.jobId, jobRow.id)),
    columns: { id: true, type: true, fileKinds: true },
  })
  if (!question || question.type !== 'file_upload') {
    throw createError({ statusCode: 400, statusMessage: 'Not a file question', data: { code: 'field_invalid' } })
  }

  const limit = await resolveApplicantUploadLimit(jobRow.organizationId)
  if (body.size > limit.bytes) throw applicantFileTooLarge(limit.mb, { questionId: question.id })

  const kinds = normalizeFileKinds(question.fileKinds)
  if (!extensionAllowed(body.filename, kinds)) {
    throw createError({
      statusCode: 400,
      statusMessage: `Invalid file type. Allowed: ${extensionList(kinds)}`,
      data: { code: 'invalid_file_type', allowed: extensionList(kinds), questionId: question.id },
    })
  }

  return await startApplicantUpload({
    organizationId: jobRow.organizationId,
    jobId: jobRow.id,
    questionId: question.id,
    filename: body.filename,
    sizeBytes: body.size,
  })
})
