import { eq, and, asc, sql } from 'drizzle-orm'
import { fileTypeFromBuffer } from 'file-type'
import { job, candidate, application, applicationPrivacyNotice, jobQuestion, questionResponse, document, organization, orgSettings, applicationSource, trackingLink } from '../../../../database/schema'
import { openJobCondition } from '../../../../utils/jobAvailability'
import { attributeReferralOnApply } from '../../../../utils/referrals'
import { parsePublicApplication, publicJobSlugSchema } from '../../../../utils/schemas/publicApplication'
import { answerMaxLength, isAnswerBlank, overlongAnswerLength } from '../../../../../shared/question-answers'
import { visibleQuestionIds, type ConditionAnswer } from '../../../../../shared/question-conditions'
import { DRAFT_RESUME_KEY } from '../../../../../shared/application-drafts'
import { deleteDraft, loadDraftFilesForSubmit, type StoredApplicantFile } from '../../../../utils/application-drafts'
import { createPreviewReadOnlyError } from '../../../../utils/previewReadOnly'
import { autoScoreApplication } from '../../../../utils/ai/autoScore'
import { isAiFreeMode } from '../../../../utils/ai/aiFreeMode'
import { applicantFileTooLarge, resolveApplicantUploadLimit } from '../../../../utils/upload-limit'
import { isCompleteRanking, isRankingType } from '../../../../../shared/ranking'
import { parseDocumentSafelyIsolated } from '../../../../utils/resume-parser'
import {
  claimableUpload, detectApplicantFileMime, invalidFileTypeError, releaseApplicantUpload,
} from '../../../../utils/applicant-uploads'
import { extensionForMime, isAllowedMime, normalizeFileKinds } from '../../../../../shared/applicant-file-kinds'
import { copyInS3, downloadFromS3 } from '../../../../utils/s3'
import {
  ALLOWED_MIME_TYPES,
  MAX_DOCUMENTS_PER_CANDIDATE,
  MIME_TO_EXTENSION,
  sanitizeFilename,
} from '../../../../utils/schemas/document'
import { restoreCandidateForPublicApplication } from '../../../../utils/candidate-retention'
import { enqueueNotification } from '../../../../utils/notifications/enqueue'
import { applyRulesToApplication } from '../../../../utils/rules/applyRules'
import { pipelineStagesByKey } from '../../../../utils/pipelineStages'
import { CANDIDATE_PRIVACY_NOTICE_VERSION } from '../../../../../shared/legal'
import { isJobPubliclyReachable } from '../../../../../shared/job-types'
import { acceptTalentBankOptIn, getTalentBankSettings } from '../../../../utils/talent-bank'
import { sendOpenApplicationAcknowledgement } from '../../../../utils/open-application'
import { OPEN_APPLICATION_QUESTION_KEYS } from '../../../../../shared/open-application'
import { sendApplicationReceipt } from '../../../../utils/application-manage'

/**
 * Rate limit: max 30 *completed* applications per IP per hour.
 *
 * Counts successes only (`countMode: 'successes'`), so a candidate who trips
 * five validation errors — wrong file type, missing answer, oversized resume —
 * still has their full budget once they get the form right.
 *
 * The ceiling is deliberately generous because the bucket key is a client IP:
 * mobile carrier CGNAT and agency offices put many genuine applicants behind
 * one address, and blocking a real applicant costs far more than admitting a
 * bot. Abuse is caught by the honeypot below, the global 80 writes/min
 * limiter, and the one-application-per-candidate-per-job check.
 */
const applyRateLimit = createRateLimiter({
  windowMs: 60 * 60 * 1000,
  maxRequests: 30,
  countMode: 'successes',
  message: 'Too many applications submitted. Please try again later.',
})

/**
 * POST /api/public/jobs/:slug/apply
 * Public application submission endpoint. No auth required.
 *
 * Supports two content types:
 *   - `application/json` — standard form submission (no files)
 *   - `multipart/form-data` — form with file uploads
 *
 * Security:
 *   - IP-based rate limiting (30 completed applications per hour)
 *   - Honeypot field for basic bot detection
 *
 * Flow:
 * 1. Enforce rate limit
 * 2. Validate the job exists and is open (resolve by slug)
 * 3. Parse request body (JSON or multipart)
 * 4. Validate all required custom questions are answered
 * 5. Upsert candidate (deduplicate by email within the org)
 * 6. Create application linking candidate → job
 * 7. Store question responses
 * 8. Upload files to S3 and create document records
 */
export default defineEventHandler(async (event) => {
  // Enforce rate limit before any processing.
  // Skipped outside production and in CI so local dev and E2E test environments
  // are not throttled. NODE_ENV is set explicitly by the deployment environment.
  const rateLimited = process.env.NODE_ENV === 'production' && !process.env.CI && !process.env.GITHUB_ACTIONS
  if (rateLimited) {
    await applyRateLimit(event)
  }

  const { slug } = await getValidatedRouterParams(event, publicJobSlugSchema.parse)

  // ─────────────────────────────────────────────
  // 1. Detect content type and parse request
  // ─────────────────────────────────────────────

  const contentType = getHeader(event, 'content-type') ?? ''
  const isMultipart = contentType.includes('multipart/form-data')

  let firstName: string
  let lastName: string
  let email: string
  let phone: string | undefined
  let website: string | undefined
  let responseArray: { questionId: string; value: string | string[] | number | boolean }[] = []
  let coverLetterText: string | undefined
  let sourceRef: string | undefined
  let utmSource: string | undefined
  let utmMedium: string | undefined
  let utmCampaign: string | undefined
  let utmTerm: string | undefined
  let utmContent: string | undefined
  let talentBankOptIn = false
  let draftToken: string | undefined
  // `staged` = a file that arrived earlier in chunks (see applicant-uploads.ts):
  // its bytes are already in storage and `data` stays empty.
  const uploadedFiles: Map<string, { data: Buffer; filename: string; type?: string; staged?: StoredApplicantFile }> = new Map()
  const stagedUploadTokens: Map<string, string> = new Map()
  let resumeUpload: { data: Buffer; filename: string; type?: string } | null = null

  if (isMultipart) {
    // Parse multipart form data
    const formData = await readMultipartFormData(event)
    if (!formData) {
      throw createError({
        statusCode: 400,
        statusMessage: 'No form data received',
        data: { code: 'no_form_data' },
      })
    }

    const fields: Record<string, string> = {}

    for (const part of formData) {
      if (!part.name) continue

      if (part.name === 'resume') {
        // Built-in resume file
        if (part.data && part.filename) {
          resumeUpload = { data: Buffer.from(part.data), filename: part.filename, type: part.type }
        }
      } else if (part.name.startsWith('file:')) {
        // File field: "file:<questionId>"
        const questionId = part.name.slice(5)
        if (part.data && part.filename) {
          uploadedFiles.set(questionId, {
            data: Buffer.from(part.data),
            filename: part.filename,
            type: part.type,
          })
        }
      } else if (part.name.startsWith('upload:')) {
        // A chunked upload's token: "upload:<questionId>"
        const token = part.data.toString().trim()
        if (token) stagedUploadTokens.set(part.name.slice(7), token)
      } else {
        // Text field
        fields[part.name] = part.data.toString()
      }
    }

    // Parse responses from JSON string before validation
    let rawResponses: unknown[] = []
    if (fields.responses) {
      try {
        rawResponses = JSON.parse(fields.responses)
      } catch {
        throw createError({
          statusCode: 400,
          statusMessage: 'Invalid responses format',
          data: { code: 'invalid_responses_format' },
        })
      }
    }

    // Validate all multipart text fields through the same validator as JSON, so
    // a bad field is a 400 naming the field on both paths rather than a 500 here
    const validated = parsePublicApplication({
      firstName: fields.firstName?.trim() ?? '',
      lastName: fields.lastName?.trim() ?? '',
      email: fields.email?.trim() ?? '',
      phone: fields.phone?.trim() || undefined,
      website: fields.website || undefined,
      coverLetterText: fields.coverLetterText?.trim() || undefined,
      responses: rawResponses,
      privacyAccepted: fields.privacyAccepted,
      talentBankOptIn: fields.talentBankOptIn,
      ref: fields.ref || undefined,
      utmSource: fields.utmSource || undefined,
      utmMedium: fields.utmMedium || undefined,
      utmCampaign: fields.utmCampaign || undefined,
      utmTerm: fields.utmTerm || undefined,
      utmContent: fields.utmContent || undefined,
      draftToken: fields.draftToken || undefined,
    })

    firstName = validated.firstName
    lastName = validated.lastName
    email = validated.email
    phone = validated.phone
    website = validated.website
    coverLetterText = validated.coverLetterText
    responseArray = validated.responses
    sourceRef = validated.ref
    utmSource = validated.utmSource
    utmMedium = validated.utmMedium
    utmCampaign = validated.utmCampaign
    utmTerm = validated.utmTerm
    utmContent = validated.utmContent
    talentBankOptIn = validated.talentBankOptIn
    draftToken = validated.draftToken
  } else {
    // Standard JSON body
    const body = parsePublicApplication(await readBody(event))
    firstName = body.firstName
    lastName = body.lastName
    email = body.email
    phone = body.phone
    website = body.website
    coverLetterText = body.coverLetterText
    responseArray = body.responses
    sourceRef = body.ref
    utmSource = body.utmSource
    utmMedium = body.utmMedium
    utmCampaign = body.utmCampaign
    utmTerm = body.utmTerm
    utmContent = body.utmContent
    talentBankOptIn = body.talentBankOptIn
    draftToken = body.draftToken
  }

  // Honeypot check — the hidden field is filled, so nothing is stored.
  //
  // Refused openly rather than with a fake success: the field is offscreen,
  // not absent, and a browser autofilling it for a real candidate used to
  // send them to the confirmation page with nothing saved. The form clears
  // the field on this error and the retry goes through. Still counted
  // against the limit, since for a bot this is the whole submission.
  if (website) {
    if (rateLimited) applyRateLimit.record(event)
    throw createError({
      statusCode: 422,
      statusMessage: 'The form could not be submitted. Please try again.',
      data: { code: 'submission_rejected', field: 'website' },
    })
  }

  // ─────────────────────────────────────────────
  // 2. Fetch the job by slug and verify it's open and within its deadline
  // ─────────────────────────────────────────────

  const existingJob = await db.query.job.findFirst({
    where: and(eq(job.slug, slug), openJobCondition()),
    columns: {
      id: true,
      organizationId: true,
      title: true,
      visibility: true,
      phoneRequirement: true,
      resumeRequirement: true,
      requireCoverLetter: true,
      autoScoreOnApply: true,
      // Decides whether the keep-me-on-file box is a courtesy or the lawful
      // basis for accepting the submission at all.
      kind: true,
    },
  })

  // An internal role has no apply link: the pipeline is filled from the
  // dashboard only. Same 404 as a missing job so the slug leaks nothing.
  if (existingJob && !isJobPubliclyReachable(existingJob)) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Job not found or not accepting applications',
      data: { code: 'job_not_open' },
    })
  }

  if (!existingJob) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Job not found or not accepting applications',
      data: { code: 'job_not_open' },
    })
  }

  // A saved draft's files fill the upload slots this submission left empty,
  // then go through exactly the same checks as files sent with the form.
  const fromDraft = await loadDraftFilesForSubmit(draftToken, existingJob.id)
  for (const [key, file] of fromDraft.files) {
    if (key === DRAFT_RESUME_KEY) {
      if (!resumeUpload) resumeUpload = file
    }
    else if (!uploadedFiles.has(key)) {
      uploadedFiles.set(key, file)
    }
  }

  // AI-Free mode overrides the job's own switch: the applicant is not told
  // about AI screening, and none is recorded or run.
  if (existingJob.autoScoreOnApply && await isAiFreeMode(existingJob.organizationId)) {
    existingJob.autoScoreOnApply = false
  }

  // The recruiter configures automated analysis for the job. Snapshot that
  // authoritative setting with the notice shown to this applicant; request
  // fields cannot opt an application in or out. Applications submitted while
  // the setting is off remain ineligible if the job is changed later.
  //
  // Deliberately a notice, not a consent gate: consent is not freely given
  // when it stands between someone and a job application (Art. 7(4)), so the
  // basis is Art. 6(1)(f) plus the Art. 13 notice on the apply page. This
  // holds only while no model output drives status, stage, or a ranking
  // cutoff — see ~/notes/reqcore-decision-ai-screening-notice-not-consent.md.
  const recordedAiScreeningChoice = existingJob.autoScoreOnApply
    ? 'allow' as const
    : 'human_only' as const

  if (existingJob.phoneRequirement === 'required' && !phone?.trim()) {
    throw createError({
      statusCode: 422,
      statusMessage: 'Phone number is required for this position',
      data: { code: 'phone_required', field: 'phone' },
    })
  }
  if (existingJob.phoneRequirement === 'hidden') {
    phone = undefined
  }

  // The CV, against the three states of `resumeRequirement`. A form that never
  // showed the field must not keep a file posted at it either — the org asked
  // not to collect one.
  if (existingJob.resumeRequirement === 'required' && !resumeUpload) {
    throw createError({
      statusCode: 422,
      statusMessage: 'Resume/CV is required for this position',
      data: { code: 'resume_required', field: 'resume' },
    })
  }
  if (existingJob.resumeRequirement === 'hidden') {
    resumeUpload = null
  }

  // Validate required cover letter
  if (existingJob.requireCoverLetter && !coverLetterText?.trim()) {
    throw createError({
      statusCode: 422,
      statusMessage: 'Cover letter is required for this position',
      data: { code: 'cover_letter_required', field: 'coverLetter' },
    })
  }

  const orgId = existingJob.organizationId
  const jobId = existingJob.id

  // ── Open application: the opt-in is the lawful basis, so it is required ──
  //
  // Everywhere else the "keep me on file" box is optional and unticked, because
  // consent that stands between someone and a job application is not freely
  // given (Art. 7(4)) — the application itself rests on Art. 6(1)(b), taking
  // pre-contractual steps at the candidate's request.
  //
  // An open application has no such step behind it: there is no vacancy, and
  // nothing to be pre-contractual about. Consent is the only basis available,
  // so it is not an extra here — it is the thing that makes accepting the CV
  // lawful at all. Refusing to consent is not a candidate losing an
  // opportunity; it is a candidate declining the only thing on offer.
  //
  // Checked on the server, not just as a `required` attribute, for the same
  // reason the privacy acknowledgement is: this is a public endpoint.
  const isOpenApplication = existingJob.kind === 'open_application'
  if (isOpenApplication) {
    const talentBank = await getTalentBankSettings(orgId)
    if (!talentBank.enabled) {
      // Provisioning switches the bank on, so this means an admin turned it
      // off afterwards and left the form up. Refuse rather than quietly keep
      // the CV with no basis and no expiry date on it.
      throw createError({
        statusCode: 503,
        statusMessage: 'This employer is not accepting open applications at the moment.',
        data: { code: 'open_applications_closed' },
      })
    }
    if (!talentBankOptIn) {
      throw createError({
        statusCode: 422,
        statusMessage: 'An open application can only be kept with your agreement, so this box has to be ticked.',
        data: { code: 'talent_bank_opt_in_required', field: 'talentBankOptIn' },
      })
    }
  }

  // Demo org is strictly read-only (defense in depth; middleware also blocks this route)
  if (env.DEMO_ORG_SLUG) {
    const [demoOrg] = await db
      .select({ id: organization.id })
      .from(organization)
      .where(eq(organization.slug, env.DEMO_ORG_SLUG))
      .limit(1)

    if (demoOrg?.id === orgId) {
      throw createPreviewReadOnlyError()
    }
  }

  // ─────────────────────────────────────────────
  // 3. Fetch questions and validate responses
  // ─────────────────────────────────────────────

  const questions = await db.query.jobQuestion.findMany({
    where: and(eq(jobQuestion.jobId, jobId), eq(jobQuestion.organizationId, orgId)),
    orderBy: [asc(jobQuestion.displayOrder)],
  })

  // Branching: a question the applicant's own answers hid was never asked, so
  // it can neither be required nor keep an answer. Same function the form uses.
  // Files uploaded in chunks before submit. A token that does not resolve to a
  // finished upload for this programme and question is refused by name, so
  // the applicant is asked to attach that file again rather than losing it.
  for (const [questionId, token] of stagedUploadTokens) {
    const question = questions.find(q => q.id === questionId)
    if (!question || question.type !== 'file_upload' || uploadedFiles.has(questionId)) continue
    const row = await claimableUpload(token, jobId, questionId)
    if (!row) {
      throw createError({
        statusCode: 400,
        statusMessage: `The file for "${question.label}" was not received. Please attach it again.`,
        data: { code: 'upload_missing', questionId },
      })
    }
    uploadedFiles.set(questionId, { data: Buffer.alloc(0), filename: row.filename, type: row.mimeType!, staged: row })
  }

  const answersById: Record<string, ConditionAnswer> = {}
  for (const r of responseArray) answersById[r.questionId] = r.value
  const visibleIds = visibleQuestionIds(questions, answersById)
  responseArray = responseArray.filter((r) => visibleIds.has(r.questionId))
  for (const questionId of [...uploadedFiles.keys()]) {
    if (!visibleIds.has(questionId)) uploadedFiles.delete(questionId)
  }

  const requiredQuestionIds = questions
    .filter((q) => q.required && visibleIds.has(q.id))
    .map((q) => q.id)

  const questionsById = new Map(questions.map((q) => [q.id, q]))

  // Now the question types are known, so the per-type cap can be applied on top
  // of the hard limit the body schema already enforced. Checked before the
  // required-answer pass so an over-long answer is named as over-long rather
  // than being dropped as blank and reported as missing.
  for (const response of responseArray) {
    const question = questionsById.get(response.questionId)
    if (!question) continue

    const length = overlongAnswerLength(question.type, response.value)
    if (length === null) continue

    const max = answerMaxLength(question.type)
    throw createError({
      statusCode: 422,
      statusMessage: `Answer too long for "${question.label}": ${length} characters, maximum is ${max}`,
      data: { code: 'question_answer_too_long', question: question.label, max, questionId: question.id },
    })
  }

  // A ranking answer must put every listed item in order exactly once. The
  // form only ever sends a complete one; anything else was hand-rolled.
  for (const response of responseArray) {
    const question = questionsById.get(response.questionId)
    if (!question || !isRankingType(question.type) || isAnswerBlank(response.value)) continue
    if (!isCompleteRanking(response.value, question.options as string[] | null)) {
      throw createError({
        statusCode: 422,
        statusMessage: `Rank every item once for "${question.label}"`,
        data: { code: 'invalid_ranking', question: question.label, questionId: question.id },
      })
    }
  }

  // Check required non-file questions are answered. Whitespace is not an
  // answer: `"   "` used to satisfy both the browser check and this one, which
  // made every required question skippable with the space bar.
  const answeredIds = new Set(
    responseArray.filter((r) => !isAnswerBlank(r.value)).map((r) => r.questionId),
  )

  // For file_upload questions, check if files were provided
  const fileQuestions = questions.filter((q) => q.type === 'file_upload')
  const fileQuestionIds = new Set(fileQuestions.map((q) => q.id))

  // A required checkbox is answered by ticking it: the form always sends a
  // boolean for the box, and `false` is a response but not an answer.
  const checkboxQuestionIds = new Set(questions.filter((q) => q.type === 'checkbox').map((q) => q.id))
  const ticked = new Set(responseArray.filter((r) => r.value === true).map((r) => r.questionId))

  const unanswered = requiredQuestionIds.filter((id) => {
    if (fileQuestionIds.has(id)) {
      return !uploadedFiles.has(id)
    }
    if (checkboxQuestionIds.has(id)) {
      return !ticked.has(id)
    }
    return !answeredIds.has(id)
  })

  if (unanswered.length > 0) {
    const unansweredLabels = questions
      .filter((q) => unanswered.includes(q.id))
      .map((q) => q.label)

    throw createError({
      statusCode: 422,
      statusMessage: `Missing required answers: ${unansweredLabels.join(', ')}`,
      data: { code: 'missing_required_answers', questions: unansweredLabels.join(', ') },
    })
  }

  // Keep responses that belong to this job and actually carry something — a
  // blank answer is not a recorded "no", and storing it would show up in the
  // dashboard, in exports and in AI screening as though the candidate replied.
  const validResponses = responseArray.filter(
    (r) => questionsById.has(r.questionId) && !isAnswerBlank(r.value),
  )

  // ─────────────────────────────────────────────
  // 4. Validate uploaded files (MIME via magic bytes, size)
  // ─────────────────────────────────────────────

  // The org's own cap: 10 MB on Free, up to 100 MB where the plan allows it.
  const uploadLimit = await resolveApplicantUploadLimit(orgId)

  for (const [questionId, file] of uploadedFiles) {
    // Only accept files for valid file_upload questions
    if (!fileQuestionIds.has(questionId)) {
      uploadedFiles.delete(questionId)
      continue
    }

    // Check file size
    const size = file.staged ? file.staged.sizeBytes : file.data.length
    if (size > uploadLimit.bytes) {
      throw applicantFileTooLarge(uploadLimit.mb, { questionId })
    }

    // Validate MIME from magic bytes (not the Content-Type header), against
    // the kinds of file this question accepts. A staged upload was checked
    // from its stored bytes when it finished; the question may have changed
    // since, so its type is checked against the question again.
    const kinds = normalizeFileKinds(questionsById.get(questionId)?.fileKinds)
    const mimeType = file.staged
      ? (isAllowedMime(file.staged.mimeType!, kinds) ? file.staged.mimeType! : null)
      : await detectApplicantFileMime(file.data, file.filename, kinds)

    if (!mimeType) throw invalidFileTypeError(kinds, { questionId })

    // Store the validated MIME type back on the file object
    file.type = mimeType
  }

  // ─────────────────────────────────────────────
  // 5. Validate resume MIME type early (before any DB writes)
  // ─────────────────────────────────────────────

  let resumeMimeType: string | undefined
  if (resumeUpload) {
    if (resumeUpload.data.length > uploadLimit.bytes) {
      throw applicantFileTooLarge(uploadLimit.mb, { field: 'resume' })
    }

    const detectedType = await fileTypeFromBuffer(resumeUpload.data)
    resumeMimeType = detectedType?.mime

    if (!resumeMimeType || resumeMimeType === 'application/x-cfb') {
      const OLE2_MAGIC = Buffer.from([0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1])
      if (resumeUpload.data.length >= 8 && Buffer.compare(resumeUpload.data.subarray(0, 8), OLE2_MAGIC) === 0) {
        resumeMimeType = 'application/msword'
      }
    }

    if (!resumeMimeType || !ALLOWED_MIME_TYPES.includes(resumeMimeType as typeof ALLOWED_MIME_TYPES[number])) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Invalid file type for resume. Allowed: PDF, DOC, DOCX',
        data: { code: 'invalid_resume_file_type', field: 'resume' },
      })
    }
  }

  // ─────────────────────────────────────────────
  // 6. Upsert candidate — deduplicate by email within this org
  // ─────────────────────────────────────────────

  let existingCandidate = await db.query.candidate.findFirst({
    where: and(
      eq(candidate.organizationId, orgId),
      eq(candidate.email, email.toLowerCase()),
    ),
    columns: {
      id: true,
      firstName: true,
      lastName: true,
      phone: true,
      quarantinedAt: true,
    },
  })

  let candidateId: string
  let restoreFromQuarantine = false

  if (existingCandidate) {
    restoreFromQuarantine = existingCandidate.quarantinedAt !== null
    const updates: Record<string, unknown> = { updatedAt: new Date() }
    if (!existingCandidate.firstName) updates.firstName = firstName
    if (!existingCandidate.lastName) updates.lastName = lastName
    if (!existingCandidate.phone && phone) updates.phone = phone

    const [updated] = await db.update(candidate)
      .set(updates)
      .where(eq(candidate.id, existingCandidate.id))
      .returning({ id: candidate.id })

    candidateId = updated!.id
  } else {
    const [created] = await db.insert(candidate).values({
      organizationId: orgId,
      firstName,
      lastName,
      email: email.toLowerCase(),
      phone,
    }).returning({ id: candidate.id })

    candidateId = created!.id
  }

  // ─────────────────────────────────────────────
  // 7. Check for duplicate application
  // ─────────────────────────────────────────────

  const existingApplication = await db.query.application.findFirst({
    where: and(
      eq(application.organizationId, orgId),
      eq(application.candidateId, candidateId),
      eq(application.jobId, jobId),
    ),
    columns: { id: true },
  })

  if (existingApplication) {
    throw createError({
      statusCode: 409,
      statusMessage: 'You have already applied to this position',
      data: { code: 'already_applied' },
    })
  }

  if (restoreFromQuarantine) {
    await restoreCandidateForPublicApplication(orgId, candidateId)
  }

  // ─────────────────────────────────────────────
  // 7a. Document limit — before the application exists
  // ─────────────────────────────────────────────
  //
  // Checked here, not when the files are stored: this used to run after the
  // application row was inserted, so a candidate who hit the limit saw an
  // error, fixed nothing (there was nothing to fix), retried, and was told
  // they had already applied.
  const builtInFileCount = resumeUpload ? 1 : 0
  const totalNewFiles = uploadedFiles.size + builtInFileCount
  if (totalNewFiles > 0) {
    const existingDocCount = await db.$count(
      document,
      and(
        eq(document.candidateId, candidateId),
        eq(document.organizationId, orgId),
      ),
    )

    if (existingDocCount + totalNewFiles > MAX_DOCUMENTS_PER_CANDIDATE) {
      throw createError({
        statusCode: 409,
        statusMessage: `Document limit reached. Maximum ${MAX_DOCUMENTS_PER_CANDIDATE} documents per candidate`,
        data: { code: 'document_limit_reached', max: MAX_DOCUMENTS_PER_CANDIDATE },
      })
    }
  }

  // ─────────────────────────────────────────────
  // 8. Create application
  // ─────────────────────────────────────────────

  // Snapshot the notice this applicant was actually shown. Read here rather than
  // referenced from org_settings later: those fields are editable, and an org
  // rewriting its notice next year must not rewrite what past applicants saw.
  const noticeSettings = await db.query.orgSettings.findFirst({
    where: eq(orgSettings.organizationId, orgId),
    columns: { privacyPolicyText: true, privacyPolicyUrl: true },
  })

  const [newApplication] = await db.transaction(async (tx) => {
    const inserted = await tx.insert(application).values({
      organizationId: orgId,
      candidateId,
      jobId,
      status: 'new',
      coverLetterText: coverLetterText || null,
    }).returning({ id: application.id })

    // Same transaction as the application, not a best-effort insert afterwards:
    // an application we cannot show was informed is the exact gap this closes,
    // so if the record cannot be written the application must not exist either.
    await tx.insert(applicationPrivacyNotice).values({
      organizationId: orgId,
      applicationId: inserted[0]!.id,
      candidateId,
      noticeVersion: CANDIDATE_PRIVACY_NOTICE_VERSION,
      policyText: noticeSettings?.privacyPolicyText ?? null,
      policyUrl: noticeSettings?.privacyPolicyUrl ?? null,
      aiScreeningDisclosed: existingJob.autoScoreOnApply,
      aiScreeningChoice: recordedAiScreeningChoice,
      ipAddress: getRequestIP(event, { xForwardedFor: true }) ?? null,
      userAgent: getHeader(event, 'user-agent')?.slice(0, 512) ?? null,
    })

    return inserted
  })

  // ─────────────────────────────────────────────
  // 8a. Talent bank opt-in
  // ─────────────────────────────────────────────
  //
  // After the application exists, not inside its transaction: the consent is
  // an extra the candidate offered, and a hiccup recording it must not cost
  // them the application they came to submit. The helper checks the org has
  // the bank switched on, so a stray `true` from an old form is ignored.
  let talentBankExpiresAt: Date | null = null
  if (newApplication && talentBankOptIn) {
    try {
      const granted = await acceptTalentBankOptIn({
        organizationId: orgId,
        organizationName: (await db.query.organization.findFirst({
          where: eq(organization.id, orgId),
          columns: { name: true },
        }))?.name ?? null,
        candidateId,
        candidateName: `${firstName} ${lastName}`.trim(),
        candidateEmail: email.toLowerCase(),
        applicationId: newApplication.id,
        jobTitle: existingJob.title,
        ipAddress: getRequestIP(event, { xForwardedFor: true }) ?? null,
        userAgent: getHeader(event, 'user-agent') ?? null,
      })
      talentBankExpiresAt = granted?.expiresAt ?? null
    }
    catch (err) {
      logError('talent_bank.opt_in_failed', {
        org_id: orgId,
        candidate_id: candidateId,
        error_message: err instanceof Error ? err.message : String(err),
      })
    }
  }

  if (newApplication) {
    await enqueueNotification({
      organizationId: orgId,
      type: 'application_created',
      dedupeKey: `application_created:${newApplication.id}`,
      candidateId,
      payload: {
        applicationId: newApplication.id,
        candidateName: `${firstName} ${lastName}`.trim(),
        jobTitle: existingJob.title,
      },
    })
  }

  // ─────────────────────────────────────────────
  // 8b. Record source attribution
  // ─────────────────────────────────────────────

  try {
    const refererHeader = getHeader(event, 'referer') || getHeader(event, 'referrer')
    const referrerDomain = refererHeader ? extractDomain(refererHeader) : null

    // Resolve tracking link from ?ref= code
    let resolvedLink: { id: string; channel: typeof trackingLink.$inferSelect['channel']; referrerId: string | null } | null = null
    if (sourceRef) {
      const found = await db.query.trackingLink.findFirst({
        where: and(eq(trackingLink.code, sourceRef), eq(trackingLink.organizationId, orgId)),
        columns: { id: true, channel: true, referrerId: true },
      })
      if (found) {
        resolvedLink = found
        // Increment application counter on tracking link
        await db.update(trackingLink)
          .set({ applicationCount: sql`${trackingLink.applicationCount} + 1` })
          .where(eq(trackingLink.id, found.id))
      }
    }

    // Credit an employee referral, from either the personal link this applicant
    // arrived through or an invite the employee sent them by name. Returns the
    // employee to attribute the application to, if there is one.
    const { referrerId } = await attributeReferralOnApply({
      organizationId: orgId,
      jobId: existingJob.id,
      applicationId: newApplication!.id,
      candidateId,
      candidateFirstName: firstName,
      candidateLastName: lastName,
      candidateEmail: email,
      candidatePhone: phone ?? null,
      linkReferrerId: resolvedLink?.referrerId ?? null,
    })

    // Determine channel: open application > employee referral > tracking link
    // > utm_source mapping > referrer mapping > direct
    //
    // The open application wins outright, ahead of even a referral link. Which
    // page someone arrived from is a guess about attribution; *which form they
    // filled in* is a fact, and the commercial case for the whole feature is
    // being able to count the hires that came through it.
    const channel = (isOpenApplication ? 'open_application' : null)
      ?? (referrerId ? 'referral' : null)
      ?? resolvedLink?.channel
      ?? mapUtmToChannel(utmSource)
      ?? mapReferrerToChannel(referrerDomain)
      ?? 'direct'

    await db.insert(applicationSource).values({
      organizationId: orgId,
      applicationId: newApplication!.id,
      channel: channel as typeof applicationSource.$inferInsert.channel,
      trackingLinkId: resolvedLink?.id ?? null,
      referrerId,
      utmSource: utmSource ?? null,
      utmMedium: utmMedium ?? null,
      utmCampaign: utmCampaign ?? null,
      utmTerm: utmTerm ?? null,
      utmContent: utmContent ?? null,
      referrerDomain,
    })
  } catch (sourceErr) {
    // Source tracking is best-effort — never fail an application for attribution
    logWarn('application.source_tracking_failed', {
      application_id: newApplication?.id,
      error_message: sourceErr instanceof Error ? sourceErr.message : String(sourceErr),
    })
  }

  // ─────────────────────────────────────────────
  // 9. Store question responses
  // ─────────────────────────────────────────────

  if (validResponses.length > 0) {
    await db.insert(questionResponse).values(
      validResponses.map((r) => ({
        organizationId: orgId,
        applicationId: newApplication!.id,
        questionId: r.questionId,
        value: r.value,
      })),
    )
  }

  // ─────────────────────────────────────────────
  // 10. Upload files to S3 and create document records
  // ─────────────────────────────────────────────

  const uploadedDocIds: string[] = []

  for (const [questionId, file] of uploadedFiles) {
    const docId = crypto.randomUUID()
    const mimeType = file.type!
    const extension = MIME_TO_EXTENSION[mimeType] ?? extensionForMime(mimeType)
    const storageKey = `${orgId}/${candidateId}/${docId}.${extension}`

    // Determine document type from question label heuristics
    const question = questions.find((q) => q.id === questionId)
    const label = question?.label?.toLowerCase() ?? ''
    let docType: 'resume' | 'cover_letter' | 'other' = 'other'
    if (label.includes('resume') || label.includes('cv')) {
      docType = 'resume'
    } else if (label.includes('cover letter')) {
      docType = 'cover_letter'
    }

    try {
      let parsedContent: unknown = null
      if (file.staged) {
        // Already in storage: copy it under the applicant, server-side. Only
        // text documents are read back, for search and screening; a video is
        // never pulled through the app.
        await copyInS3(file.staged.storageKey, storageKey, mimeType)
        if (ALLOWED_MIME_TYPES.includes(mimeType as typeof ALLOWED_MIME_TYPES[number]) && file.staged.sizeBytes <= 20 * 1024 * 1024) {
          parsedContent = await parseDocumentSafelyIsolated(await downloadFromS3(storageKey), mimeType)
        }
      }
      else {
        await uploadToS3(storageKey, file.data, mimeType)
        // Parse document content (best-effort — does not block upload)
        if (ALLOWED_MIME_TYPES.includes(mimeType as typeof ALLOWED_MIME_TYPES[number])) {
          parsedContent = await parseDocumentSafelyIsolated(file.data, mimeType)
        }
      }

      const [created] = await db.insert(document).values({
        id: docId,
        organizationId: orgId,
        candidateId,
        type: docType,
        storageKey,
        originalFilename: sanitizeFilename(file.filename),
        mimeType,
        sizeBytes: file.staged ? file.staged.sizeBytes : file.data.length,
        parsedContent: parsedContent as any,
      }).returning({ id: document.id })
      if (file.staged) await releaseApplicantUpload(file.staged)

      uploadedDocIds.push(created!.id)

      // Store a response linking the file_upload question to the document ID
      await db.insert(questionResponse).values({
        organizationId: orgId,
        applicationId: newApplication!.id,
        questionId,
        value: docId,
      })
    } catch (uploadError) {
      // Clean up orphaned S3 object on DB failure
      try {
        await deleteFromS3(storageKey)
      } catch (cleanupError) {
        logWarn('application.s3_orphan_cleanup_failed', {
          storage_key: storageKey,
          error_message: cleanupError instanceof Error ? cleanupError.message : String(cleanupError),
        })
      }
      logError('application.file_upload_failed', {
        job_id: jobId,
        application_id: newApplication?.id,
        question_id: questionId,
        error_message: uploadError instanceof Error ? uploadError.message : String(uploadError),
      })
      // Continue processing — don't fail the entire application for a file upload error
    }
  }

  // ─────────────────────────────────────────────
  // 11. Upload built-in resume file
  // ─────────────────────────────────────────────

  if (resumeUpload) {
    const file = resumeUpload
    const mimeType = resumeMimeType!

    const docId = crypto.randomUUID()
    const extension = MIME_TO_EXTENSION[mimeType] ?? 'bin'
    const storageKey = `${orgId}/${candidateId}/${docId}.${extension}`

    try {
      await uploadToS3(storageKey, file.data, mimeType)

      // Parse resume content (best-effort — does not block upload)
      const parsedContent = await parseDocumentSafelyIsolated(file.data, mimeType)

      await db.insert(document).values({
        id: docId,
        organizationId: orgId,
        candidateId,
        type: 'resume',
        storageKey,
        originalFilename: sanitizeFilename(file.filename),
        mimeType,
        sizeBytes: file.data.length,
        parsedContent: parsedContent as any,
      })
    } catch (uploadError) {
      try {
        await deleteFromS3(storageKey)
      } catch (cleanupError) {
        logWarn('application.s3_orphan_cleanup_failed', {
          storage_key: storageKey,
          error_message: cleanupError instanceof Error ? cleanupError.message : String(cleanupError),
        })
      }
      logError('application.resume_upload_failed', {
        job_id: jobId,
        application_id: newApplication?.id,
        error_message: uploadError instanceof Error ? uploadError.message : String(uploadError),
      })

      // Roll back: delete the application so the user can fix the file and retry
      try {
        // Delete question responses first (FK constraint)
        await db.delete(questionResponse)
          .where(eq(questionResponse.applicationId, newApplication!.id))
        await db.delete(application)
          .where(eq(application.id, newApplication!.id))
      } catch (rollbackError) {
        logError('application.rollback_failed', {
          application_id: newApplication!.id,
          error_message: rollbackError instanceof Error ? rollbackError.message : String(rollbackError),
        })
      }

      throw createError({
        statusCode: 502,
        statusMessage: 'Failed to upload your resume. Please try again.',
        data: { code: 'resume_upload_failed', field: 'resume' },
      })
    }
  }

  // ─────────────────────────────────────────────
  // 12. Apply automation rules (auto-categorize / disqualify)
  // ─────────────────────────────────────────────
  //
  // Runs inline (fast, in-memory comparison) so the recruiter sees the
  // categorized status immediately. Must run AFTER all responses — including
  // file uploads stored in steps 10–11 — so file-based conditions see them.
  // Never throws: applyRulesToApplication swallows its own errors.

  let ruleMatch: Awaited<ReturnType<typeof applyRulesToApplication>> = null
  if (newApplication) {
    ruleMatch = await applyRulesToApplication(newApplication.id, orgId)
  }

  // Whether the rule that fired put the applicant out of the running. Decided by
  // the target stage's category, so an org's custom "Withdrawn"-type stage
  // counts the same as the built-in rejected one.
  let ruleRejected = false
  if (ruleMatch) {
    const stages = await pipelineStagesByKey(orgId)
    ruleRejected = stages.get(ruleMatch.action)?.category === 'rejected'
  }

  // ─────────────────────────────────────────────
  // 13. Fire-and-forget auto AI scoring if enabled
  // ─────────────────────────────────────────────
  //
  // Skip scoring when a rule already disqualified the applicant — no point
  // spending AI budget on a rejected candidate.

  if (existingJob.autoScoreOnApply && recordedAiScreeningChoice === 'allow' && newApplication && !ruleRejected) {
    autoScoreApplication(newApplication.id, orgId).catch((err) => {
      logError('application.auto_score_failed', {
        application_id: newApplication.id,
        job_id: jobId,
        error_message: err instanceof Error ? err.message : String(err),
      })
    })
  }

  // ─────────────────────────────────────────────
  // 13b. Acknowledge an open application
  // ─────────────────────────────────────────────
  //
  // Last, and only after the rules have filed it, so the reply cannot go out
  // for a submission that then failed to land anywhere. Best-effort by design:
  // the application is already accepted and a mail transport failure must not
  // turn a successful submission into an error the candidate sees.
  //
  // This exists because an open application has no closing date and no
  // scheduled decision. Without a reply the candidate cannot tell it from a CV
  // dropped into an inbox — which is exactly the thing the employer bought
  // this to stop doing.
  if (isOpenApplication && newApplication) {
    const areasQuestionId = questions.find(q => q.key === OPEN_APPLICATION_QUESTION_KEYS.areas)?.id
    const chosen = areasQuestionId
      ? validResponses.find(r => r.questionId === areasQuestionId)?.value
      : undefined

    void sendOpenApplicationAcknowledgement({
      organizationId: orgId,
      organizationName: (await db.query.organization.findFirst({
        where: eq(organization.id, orgId),
        columns: { name: true },
      }))?.name ?? 'the employer',
      candidateFirstName: firstName,
      candidateName: `${firstName} ${lastName}`.trim(),
      candidateEmail: email.toLowerCase(),
      areas: Array.isArray(chosen) ? chosen.map(String) : [],
    })
  }

  // ─────────────────────────────────────────────
  // 13c. Receipt with the manage link (living application)
  // ─────────────────────────────────────────────
  //
  // Confirms the application arrived and carries the link to view or update it
  // later. Not for an open application, which already gets its own
  // acknowledgement above, and not when a rule has just decided against the
  // applicant — the link would only open a locked page. Best-effort, like 13b.
  if (newApplication && !isOpenApplication && !ruleRejected) {
    void (async () => sendApplicationReceipt({
      applicationId: newApplication.id,
      organizationId: orgId,
      organizationName: (await db.query.organization.findFirst({
        where: eq(organization.id, orgId),
        columns: { name: true },
      }))?.name ?? 'the employer',
      jobTitle: existingJob.title,
      candidateEmail: email.toLowerCase(),
      candidateName: `${firstName} ${lastName}`.trim(),
    }))().catch(() => {})
  }

  // Track public application on the server side (no auth session)
  trackEvent(event, null, 'application received', {
    job_slug: slug,
    job_id: existingJob.id,
    application_id: newApplication?.id,
    has_resume: !!resumeUpload,
    auto_score_enabled: existingJob.autoScoreOnApply && recordedAiScreeningChoice === 'allow',
    ai_screening_choice: recordedAiScreeningChoice,
  })

  logApiRequest(event, null, 'application.received', {
    job_slug: slug,
    job_id: existingJob.id,
    application_id: newApplication?.id,
    has_resume: !!resumeUpload,
    question_count: validResponses.length,
    file_count: uploadedFiles.size,
    auto_score_enabled: existingJob.autoScoreOnApply && recordedAiScreeningChoice === 'allow',
    ai_screening_choice: recordedAiScreeningChoice,
    is_returning_candidate: !!existingCandidate,
    auto_rule_action: ruleMatch?.action ?? null,
    talent_bank_opt_in: talentBankExpiresAt !== null,
  })

  // Count the application against the IP budget now that it exists — rejected
  // submissions above never reached this line, so they cost the candidate
  // nothing.
  if (rateLimited) applyRateLimit.record(event)

  // The draft has become this application: drop it and its files.
  if (fromDraft.draftId) {
    await deleteDraft({ id: fromDraft.draftId, organizationId: existingJob.organizationId }).catch((err) => {
      logWarn('application_draft.delete_after_submit_failed', {
        draft_id: fromDraft.draftId,
        error_message: err instanceof Error ? err.message : String(err),
      })
    })
  }

  setResponseStatus(event, 201)
  return { success: true }
})

// ─────────────────────────────────────────────
// Source attribution helpers
// ─────────────────────────────────────────────

/** Extract domain from a URL, stripping www. prefix. Returns null on invalid URLs. */
function extractDomain(url: string): string | null {
  try {
    const parsed = new URL(url)
    return parsed.hostname.replace(/^www\./, '')
  } catch {
    return null
  }
}

/** Map common utm_source values to canonical source channels */
function mapUtmToChannel(utmSource: string | undefined): string | null {
  if (!utmSource) return null
  const source = utmSource.toLowerCase().trim()
  const mapping: Record<string, string> = {
    linkedin: 'linkedin',
    indeed: 'indeed',
    glassdoor: 'glassdoor',
    ziprecruiter: 'ziprecruiter',
    monster: 'monster',
    handshake: 'handshake',
    angellist: 'angellist',
    wellfound: 'wellfound',
    dice: 'dice',
    stackoverflow: 'stackoverflow',
    'stack overflow': 'stackoverflow',
    weworkremotely: 'weworkremotely',
    remoteok: 'remoteok',
    'remote ok': 'remoteok',
    builtin: 'builtin',
    hired: 'hired',
    lever: 'lever',
    greenhouse: 'greenhouse_board',
    'google jobs': 'google_jobs',
    google_jobs: 'google_jobs',
    facebook: 'facebook',
    twitter: 'twitter',
    x: 'twitter',
    instagram: 'instagram',
    tiktok: 'tiktok',
    reddit: 'reddit',
    referral: 'referral',
    email: 'email',
    newsletter: 'email',
    event: 'event',
    agency: 'agency',
    whatsapp: 'whatsapp',
    // Aggregators fed by /jobs.xml. These values are the ones the feed stamps
    // into each job URL as utm_source, so they must round-trip exactly.
    jooble: 'jooble',
    adzuna: 'adzuna',
    careerjet: 'careerjet',
    talent_com: 'talent_com',
    'talent.com': 'talent_com',
    jobsora: 'jobsora',
    jora: 'jora',
    whatjobs: 'whatjobs',
  }
  return mapping[source] ?? null
}

/** Map referrer domains to canonical source channels */
function mapReferrerToChannel(domain: string | null): string | null {
  if (!domain) return null
  const d = domain.toLowerCase()
  const mapping: Record<string, string> = {
    'linkedin.com': 'linkedin',
    'indeed.com': 'indeed',
    'glassdoor.com': 'glassdoor',
    'ziprecruiter.com': 'ziprecruiter',
    'monster.com': 'monster',
    'joinhandshake.com': 'handshake',
    'angel.co': 'angellist',
    'wellfound.com': 'wellfound',
    'dice.com': 'dice',
    'stackoverflow.com': 'stackoverflow',
    'weworkremotely.com': 'weworkremotely',
    'remoteok.com': 'remoteok',
    'builtin.com': 'builtin',
    'hired.com': 'hired',
    'lever.co': 'lever',
    'boards.greenhouse.io': 'greenhouse_board',
    'jobs.google.com': 'google_jobs',
    'google.com': 'google_jobs',
    'facebook.com': 'facebook',
    'twitter.com': 'twitter',
    'x.com': 'twitter',
    'instagram.com': 'instagram',
    'tiktok.com': 'tiktok',
    'reddit.com': 'reddit',
    'whatsapp.com': 'whatsapp',
    // Aggregator referrers — a fallback for when a board strips the feed's utm
    // parameters from the outbound link, which several of them do.
    'jooble.org': 'jooble',
    'adzuna.com': 'adzuna',
    'careerjet.com': 'careerjet',
    'talent.com': 'talent_com',
    'jobsora.com': 'jobsora',
    'jora.com': 'jora',
    'whatjobs.com': 'whatjobs',
  }
  // Check for exact match first, then suffix match for subdomains
  if (mapping[d]) return mapping[d]!
  for (const [key, channel] of Object.entries(mapping)) {
    if (d.endsWith(`.${key}`) || d === key) return channel
  }
  return null
}
