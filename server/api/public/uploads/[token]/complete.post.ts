import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { jobQuestion } from '../../../../database/schema'
import { completeApplicantUpload, findApplicantUpload } from '../../../../utils/applicant-uploads'
import { normalizeFileKinds } from '../../../../../shared/applicant-file-kinds'

/**
 * POST /api/public/uploads/:token/complete
 *
 * Join the pieces and check the file's type from its bytes. Answers with the
 * file's name and size, which the form shows next to the question.
 */
export default defineEventHandler(async (event) => {
  setResponseHeader(event, 'Cache-Control', 'no-store')
  const { token } = await getValidatedRouterParams(event, z.object({ token: z.string().min(1).max(100) }).parse)
  const row = await findApplicantUpload(token)
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Upload not found', data: { code: 'upload_missing' } })
  const question = await db.query.jobQuestion.findFirst({
    where: eq(jobQuestion.id, row.questionId),
    columns: { fileKinds: true },
  })
  const result = await completeApplicantUpload(row, normalizeFileKinds(question?.fileKinds))
  return { token, filename: result.filename, size: result.size }
})
