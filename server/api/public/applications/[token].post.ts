import { and, eq, inArray, notInArray } from 'drizzle-orm'
import { z } from 'zod'
import { application, applicationRevision, candidate, document, questionResponse } from '../../../database/schema'
import {
  assertApplicationOrgWritable, FIND_APPLICATION_SEGMENT, requestManageLinks, resolveManageToken, withdrawApplication,
} from '../../../utils/application-manage'
import { detectAllowedDocumentMime } from '../../../utils/document-mime'
import { MAX_DOCUMENTS_PER_CANDIDATE, MIME_TO_EXTENSION, sanitizeFilename } from '../../../utils/schemas/document'
import { resolveApplicantUploadLimit } from '../../../utils/upload-limit'
import { isCompleteRanking, isRankingType } from '../../../../shared/ranking'
import { parseDocumentSafelyIsolated } from '../../../utils/resume-parser'
import { createRateLimiter } from '../../../utils/rateLimit'
import { pipelineStagesByKey } from '../../../utils/pipelineStages'
import { visibleQuestionIds, type ConditionAnswer } from '../../../../shared/question-conditions'
import { ANSWER_TEXT_HARD_LIMIT, isAnswerBlank, overlongAnswerLength, answerMaxLength } from '../../../../shared/question-answers'
import {
  diffApplicationSnapshot, WITHDRAWAL_REASON_MAX, type AnswerValue, type ApplicationRevisionChange,
} from '../../../../shared/application-revisions'

/**
 * Generous on purpose: a candidate fixing a typo may save several times in a
 * minute, and the bucket key is an IP that a whole office can share. The token
 * is what actually limits who can write.
 */
const updateRateLimit = createRateLimiter({
  windowMs: 60 * 60 * 1000,
  maxRequests: 60,
  message: 'Too many updates. Please try again later.',
})

/** Link requests send email, so they get a much smaller budget per IP. */
const linkRequestLimit = createRateLimiter({
  windowMs: 60 * 60 * 1000,
  maxRequests: 10,
  message: 'Too many requests. Please try again later.',
})

const linkRequestSchema = z.union([
  z.object({ email: z.string().trim().email().max(254) }),
  z.object({ resend: z.literal(true) }),
])

const withdrawSchema = z.object({
  withdraw: z.literal(true),
  reason: z.string().trim().max(WITHDRAWAL_REASON_MAX).optional(),
})

const answerValueSchema = z.union([
  z.string().max(ANSWER_TEXT_HARD_LIMIT),
  z.array(z.string().max(500)).max(50),
  z.number(),
  z.boolean(),
  z.null(),
])

const fieldsSchema = z.object({
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().min(1).max(100),
  phone: z.string().trim().max(50).optional(),
  coverLetterText: z.string().trim().max(10_000).optional(),
  /** Every editable question, blank or not: a missing id means "no answer". */
  responses: z.record(z.string().min(1).max(100), answerValueSchema).default({}),
})

function fail(statusCode: number, statusMessage: string, data: Record<string, unknown>): never {
  throw createError({ statusCode, statusMessage, data })
}

/**
 * POST /api/public/applications/:token
 *
 * Two jobs on one route, told apart by content type. One route rather than
 * three keeps Nitro's typed route table inside TypeScript's depth limit — see
 * the PR notes.
 *
 *  - multipart: the applicant saves changes. Text fields as parts,
 *    `responses` as a JSON object (questionId → value), and an optional
 *    `resume` file that replaces the current one. The old résumé is kept, and
 *    the change list is stored as a revision the recruiter can read.
 *  - JSON `{ withdraw: true, reason? }`: the applicant withdraws (see
 *    withdrawApplication). Only before a decision; 409 otherwise.
 *  - JSON: ask for fresh links. `/find` with `{ email }` is "find my
 *    application"; `/<expired token>` with `{ resend: true }` is "email me a
 *    new link". Always `{ ok: true }`, whatever happened.
 */
export default defineEventHandler(async (event) => {
  setResponseHeader(event, 'Cache-Control', 'no-store')
  const { token } = await getValidatedRouterParams(event, z.object({ token: z.string().min(4).max(2000) }).parse)

  if ((getHeader(event, 'content-type') ?? '').includes('application/json')) {
    const json = await readBody(event)
    if (json && typeof json === 'object' && 'withdraw' in json) {
      await updateRateLimit(event)
      const parsed = withdrawSchema.safeParse(json)
      if (!parsed.success) fail(400, 'Invalid request', { code: 'field_invalid' })
      const ctx = await resolveManageToken(token)
      await assertApplicationOrgWritable(ctx.application.organizationId)
      await withdrawApplication(ctx, parsed.data.reason || null)
      return { withdrawn: true }
    }
    await linkRequestLimit(event)
    const linkRequest = linkRequestSchema.safeParse(json)
    if (!linkRequest.success) fail(400, 'Invalid request', { code: 'field_invalid' })
    const body = linkRequest.data
    if ('email' in body && token === FIND_APPLICATION_SEGMENT) requestManageLinks({ email: body.email })
    else if ('resend' in body && token !== FIND_APPLICATION_SEGMENT) requestManageLinks({ expiredToken: token })
    return { ok: true }
  }

  await updateRateLimit(event)
  const ctx = await resolveManageToken(token)
  await assertApplicationOrgWritable(ctx.application.organizationId)

  if (ctx.editBlock !== null) {
    fail(409, 'This application can no longer be changed.', { code: 'not_editable', reason: ctx.editBlock })
  }

  // ── Parse ──
  const parts = await readMultipartFormData(event)
  if (!parts) fail(400, 'No form data received', { code: 'no_form_data' })

  const raw: Record<string, string> = {}
  let resumeUpload: { data: Buffer, filename: string } | null = null
  for (const part of parts) {
    if (!part.name) continue
    if (part.name === 'resume') {
      if (part.data?.length && part.filename) resumeUpload = { data: Buffer.from(part.data), filename: part.filename }
    }
    else {
      raw[part.name] = part.data.toString()
    }
  }

  let rawResponses: unknown = {}
  if (raw.responses) {
    try {
      rawResponses = JSON.parse(raw.responses)
    }
    catch {
      fail(400, 'Invalid responses format', { code: 'invalid_responses_format' })
    }
  }

  const parsed = fieldsSchema.safeParse({
    firstName: raw.firstName ?? '',
    lastName: raw.lastName ?? '',
    phone: raw.phone,
    coverLetterText: raw.coverLetterText,
    responses: rawResponses,
  })
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    const field = String(issue?.path[0] ?? '')
    fail(400, `Invalid ${field || 'input'}`, {
      code: issue?.code === 'too_small' ? 'field_required' : 'field_invalid',
      field,
    })
  }
  const body = parsed.data

  // ── Validate against the job's form ──
  const { job } = ctx
  if (job.phoneRequirement === 'required' && !body.phone) {
    fail(400, 'Phone is required', { code: 'field_required', field: 'phone' })
  }
  if (job.requireCoverLetter && !body.coverLetterText) {
    fail(400, 'A cover letter is required', { code: 'cover_letter_required', field: 'coverLetter' })
  }

  // Branching: answers that hide a question clear it, exactly as on apply.
  const visibleIds = visibleQuestionIds(ctx.questions, body.responses as Record<string, ConditionAnswer>)
  const answers: Record<string, AnswerValue | null> = {}
  for (const q of ctx.questions) {
    if (!visibleIds.has(q.id)) {
      answers[q.id] = null
      continue
    }
    const value = (body.responses[q.id] ?? null) as AnswerValue | null
    const length = overlongAnswerLength(q.type, value ?? undefined)
    if (length !== null) {
      fail(400, 'Answer too long', { code: 'answer_too_long', questionId: q.id, max: answerMaxLength(q.type) })
    }
    if (isRankingType(q.type) && !isAnswerBlank(value ?? undefined) && !isCompleteRanking(value, q.options)) {
      fail(400, 'Rank every item once', { code: 'invalid_ranking', questionId: q.id })
    }
    if (q.required) {
      const missing = q.type === 'checkbox' ? value !== true : isAnswerBlank(value ?? undefined)
      if (missing) fail(400, 'Please answer all required questions', { code: 'required_question_missing', questionId: q.id })
    }
    answers[q.id] = value
  }

  // ── Validate the résumé before touching anything ──
  let resumeMime: string | null = null
  if (resumeUpload) {
    if (job.resumeRequirement === 'hidden') resumeUpload = null
  }
  if (resumeUpload) {
    const uploadLimit = await resolveApplicantUploadLimit(ctx.application.organizationId)
    if (resumeUpload.data.length > uploadLimit.bytes) {
      fail(413, `File too large. Maximum size is ${uploadLimit.mb} MB`, {
        code: 'file_too_large', maxMb: uploadLimit.mb, field: 'resume',
      })
    }
    resumeMime = await detectAllowedDocumentMime(resumeUpload.data)
    if (!resumeMime) {
      fail(400, 'Invalid file type for resume. Allowed: PDF, DOC, DOCX', { code: 'invalid_resume_file_type', field: 'resume' })
    }
    const docCount = await db.$count(document, eq(document.candidateId, ctx.candidate.id))
    if (docCount >= MAX_DOCUMENTS_PER_CANDIDATE) {
      fail(409, `Document limit reached. Maximum ${MAX_DOCUMENTS_PER_CANDIDATE} documents per candidate`, {
        code: 'document_limit_reached', max: MAX_DOCUMENTS_PER_CANDIDATE,
      })
    }
  }
  else if (job.resumeRequirement === 'required' && !ctx.resume) {
    fail(400, 'A resume is required', { code: 'field_required', field: 'resume' })
  }

  // ── What changed ──
  const changes: ApplicationRevisionChange[] = diffApplicationSnapshot(
    {
      fields: {
        firstName: ctx.candidate.firstName,
        lastName: ctx.candidate.lastName,
        phone: ctx.candidate.phone,
        coverLetterText: ctx.application.coverLetterText,
      },
      answers: ctx.answers,
    },
    {
      fields: {
        firstName: body.firstName,
        lastName: body.lastName,
        ...(job.phoneRequirement !== 'hidden' ? { phone: body.phone ?? null } : {}),
        ...(job.requireCoverLetter ? { coverLetterText: body.coverLetterText ?? null } : {}),
      },
      answers,
    },
    ctx.questions,
  )

  if (changes.length === 0 && !resumeUpload) {
    return { changed: false }
  }

  // ── Upload the new résumé first, so a storage failure changes nothing ──
  let newResume: { id: string, storageKey: string, filename: string } | null = null
  if (resumeUpload && resumeMime) {
    const docId = crypto.randomUUID()
    const storageKey = `${ctx.application.organizationId}/${ctx.candidate.id}/${docId}.${MIME_TO_EXTENSION[resumeMime] ?? 'bin'}`
    try {
      await uploadToS3(storageKey, resumeUpload.data, resumeMime)
    }
    catch (err) {
      logError('application.manage_resume_upload_failed', {
        application_id: ctx.application.id,
        error_message: err instanceof Error ? err.message : String(err),
      })
      fail(502, 'Failed to upload your resume. Please try again.', { code: 'resume_upload_failed', field: 'resume' })
    }
    newResume = { id: docId, storageKey, filename: sanitizeFilename(resumeUpload.filename) }
    changes.push({
      kind: 'resume',
      beforeDocumentId: ctx.resume?.id ?? null,
      beforeFilename: ctx.resume?.filename ?? null,
      afterDocumentId: docId,
      afterFilename: newResume.filename,
    })
  }

  const parsedContent = newResume && resumeUpload && resumeMime
    ? await parseDocumentSafelyIsolated(resumeUpload.data, resumeMime)
    : null

  const now = new Date()
  const orgId = ctx.application.organizationId
  const decidedStageKeys = [...(await pipelineStagesByKey(orgId)).values()]
    .filter(stage => stage.category === 'hired' || stage.category === 'rejected')
    .map(stage => stage.key)
  const changedQuestionIds = changes.flatMap(c => (c.kind === 'answer' ? [c.questionId] : []))

  let revisionId: string
  try {
    revisionId = await db.transaction(async (tx) => {
      const fieldChanges = new Set(changes.flatMap(c => (c.kind === 'field' ? [c.field] : [])))

      if (fieldChanges.has('firstName') || fieldChanges.has('lastName') || fieldChanges.has('phone')) {
        await tx.update(candidate).set({
          firstName: body.firstName,
          lastName: body.lastName,
          ...(job.phoneRequirement !== 'hidden' ? { phone: body.phone || null } : {}),
          updatedAt: now,
        }).where(eq(candidate.id, ctx.candidate.id))
      }

      // The edit window was checked before the upload. If a recruiter hired or
      // rejected the applicant in the meantime, refuse, and the transaction
      // rolls back everything above. Moves between review stages are fine.
      const touched = await tx.update(application).set({
        ...(fieldChanges.has('coverLetterText') ? { coverLetterText: body.coverLetterText || null } : {}),
        updatedAt: now,
      }).where(and(
        eq(application.id, ctx.application.id),
        ...(decidedStageKeys.length > 0 ? [notInArray(application.status, decidedStageKeys)] : []),
      ))
        .returning({ id: application.id })
      if (touched.length === 0) {
        fail(409, 'This application can no longer be changed.', { code: 'not_editable', reason: 'decided' })
      }

      if (changedQuestionIds.length > 0) {
        await tx.delete(questionResponse).where(and(
          eq(questionResponse.applicationId, ctx.application.id),
          inArray(questionResponse.questionId, changedQuestionIds),
        ))
        const rows = changedQuestionIds
          .map(id => ({ id, value: answers[id] }))
          .filter((r): r is { id: string, value: AnswerValue } => r.value !== null && !isAnswerBlank(r.value))
          .map(r => ({
            organizationId: orgId,
            applicationId: ctx.application.id,
            questionId: r.id,
            value: typeof r.value === 'string' ? r.value.trim() : r.value,
          }))
        if (rows.length > 0) await tx.insert(questionResponse).values(rows)
      }

      if (newResume) {
        await tx.insert(document).values({
          id: newResume.id,
          organizationId: orgId,
          candidateId: ctx.candidate.id,
          type: 'resume',
          storageKey: newResume.storageKey,
          originalFilename: newResume.filename,
          mimeType: resumeMime!,
          sizeBytes: resumeUpload!.data.length,
          parsedContent: parsedContent as any,
        })
      }

      const [revision] = await tx.insert(applicationRevision).values({
        organizationId: orgId,
        applicationId: ctx.application.id,
        source: 'candidate',
        changes,
      }).returning({ id: applicationRevision.id })
      return revision!.id
    })
  }
  catch (err) {
    if (newResume) {
      await deleteFromS3(newResume.storageKey).catch(() => {})
    }
    throw err
  }

  recordActivity({
    organizationId: orgId,
    actorId: null,
    action: 'updated',
    resourceType: 'application',
    resourceId: ctx.application.id,
    metadata: {
      source: 'candidate',
      revisionId,
      changed: [...new Set(changes.map(c => (c.kind === 'answer' ? 'answers' : c.kind === 'field' ? c.field : 'resume')))],
    },
  })

  logApiRequest(event, null, 'application.candidate_updated', {
    application_id: ctx.application.id,
    change_count: changes.length,
    resume_replaced: !!newResume,
  })

  return { changed: true, changeCount: changes.length }
})
