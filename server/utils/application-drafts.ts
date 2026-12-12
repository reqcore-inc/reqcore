import { and, eq } from 'drizzle-orm'
import { applicationDraft, job, jobQuestion, organization } from '../database/schema'
import {
  DRAFT_LINK_RESEND_MIN_MS,
  type DraftData, type DraftFile, type DraftFileSummary,
} from '../../shared/application-drafts'
import { isJobPubliclyReachable } from '../../shared/job-types'
import { generateApplicationDraftToken, verifyApplicationDraftToken } from './application-draft-token'
import { appBaseUrl } from './appUrl'
import { sendApplicationDraftEmail } from './email'
import { orgContentLanguage } from './emails/org-language'
import { jobAcceptsApplications } from './jobAvailability'
import { copyInS3, deleteFromS3, deleteS3Prefix, downloadFromS3, uploadToS3 } from './s3'
import { DRAFT_RESUME_KEY } from '../../shared/application-drafts'
import { extensionForMime, normalizeFileKinds, type ApplicantFileKind } from '../../shared/applicant-file-kinds'
import { claimableUpload, detectApplicantFileMime, invalidFileTypeError, releaseApplicantUpload } from './applicant-uploads'
import { detectAllowedDocumentMime } from './document-mime'
import { MIME_TO_EXTENSION, sanitizeFilename } from './schemas/document'
import { applicantFileTooLarge, resolveApplicantUploadLimit } from './upload-limit'

/**
 * Server side of "save and continue later" — see shared/application-drafts.ts.
 *
 * The draft is reached two ways only: by the signed token (mailed, and kept
 * in the browser that created it), or, without a token, by asking for the
 * link to be mailed to the address. Knowing someone's email never lets you
 * read or overwrite their draft: a save without a token for an address that
 * already has one only re-sends the link to that address.
 */

export type DraftRow = typeof applicationDraft.$inferSelect

/** A file already in storage: a finished chunked upload (`id`), or a draft's file (`id` null). */
export interface StoredApplicantFile {
  id: string | null
  storageKey: string
  sizeBytes: number
  mimeType: string | null
  filename: string
}

export interface DraftSubmitFile {
  data: Buffer
  filename: string
  type?: string
  staged?: StoredApplicantFile
}

export function applicationDraftUrl(jobSlug: string, draftId: string): string {
  const token = generateApplicationDraftToken(draftId, env.BETTER_AUTH_SECRET)
  return `${appBaseUrl()}/jobs/${encodeURIComponent(jobSlug)}/apply?draft=${encodeURIComponent(token)}`
}

/** Public job lookup shared by the draft endpoints: open, public, by slug. */
export async function findDraftableJob(slug: string) {
  const row = await db.query.job.findFirst({
    where: eq(job.slug, slug),
    columns: {
      id: true, organizationId: true, slug: true, title: true, status: true, validThrough: true, visibility: true,
    },
  })
  if (!row || !isJobPubliclyReachable(row) || !jobAcceptsApplications(row)) {
    throw createError({ statusCode: 404, statusMessage: 'Not accepting applications', data: { code: 'job_not_open' } })
  }
  return row
}

/** Resolve a draft token to the draft and its programme; 400/404 with a code the form understands. */
export async function resolveDraftToken(token: string) {
  const result = verifyApplicationDraftToken(token, env.BETTER_AUTH_SECRET)
  if (!result.ok) {
    throw createError({
      statusCode: 400,
      statusMessage: result.reason === 'expired' ? 'This link has expired.' : 'This link is invalid.',
      data: { code: result.reason === 'expired' ? 'draft_link_expired' : 'draft_link_invalid' },
    })
  }
  const draft = await db.query.applicationDraft.findFirst({ where: eq(applicationDraft.id, result.draftId) })
  if (!draft) {
    throw createError({ statusCode: 404, statusMessage: 'This draft no longer exists.', data: { code: 'draft_not_found' } })
  }
  const jobRow = await db.query.job.findFirst({
    where: eq(job.id, draft.jobId),
    columns: { id: true, slug: true, title: true, status: true, validThrough: true, visibility: true, organizationId: true },
  })
  if (!jobRow) {
    throw createError({ statusCode: 404, statusMessage: 'This draft no longer exists.', data: { code: 'draft_not_found' } })
  }
  return { draft, job: jobRow, accepting: jobAcceptsApplications(jobRow) && isJobPubliclyReachable(jobRow) }
}

/** Refuse writes once the programme stopped taking applications. */
export function assertDraftWritable(accepting: boolean): void {
  if (!accepting) {
    throw createError({ statusCode: 409, statusMessage: 'Applications for this programme have closed.', data: { code: 'job_not_open' } })
  }
}

export function summarizeDraftFiles(files: Record<string, DraftFile>): Record<string, DraftFileSummary> {
  return Object.fromEntries(Object.entries(files).map(([key, file]) => [key, { filename: file.filename, size: file.size }]))
}

async function mailDraftLink(draft: Pick<DraftRow, 'id' | 'organizationId' | 'email'>, jobRow: { slug: string, title: string }) {
  const org = await db.query.organization.findFirst({
    where: eq(organization.id, draft.organizationId),
    columns: { name: true },
  })
  await sendApplicationDraftEmail({
    to: draft.email,
    organizationName: org?.name ?? '',
    jobTitle: jobRow.title,
    resumeUrl: applicationDraftUrl(jobRow.slug, draft.id),
    language: await orgContentLanguage(draft.organizationId),
  })
}

/**
 * "Save and continue later" without a token yet.
 *
 * - No draft for this programme and address: create it with what was typed,
 *   mail the link, and hand the token back so this browser can autosave.
 * - One already exists: leave it untouched and mail its link again (at most
 *   every couple of minutes). No token comes back — whoever typed the address
 *   has to prove they own it by opening the email.
 */
export async function startDraft(params: {
  jobRow: { id: string, organizationId: string, slug: string, title: string }
  email: string
  data: DraftData
}): Promise<{ created: true, token: string } | { created: false }> {
  const email = params.email.trim().toLowerCase()
  const now = new Date()

  const [created] = await db.insert(applicationDraft).values({
    organizationId: params.jobRow.organizationId,
    jobId: params.jobRow.id,
    email,
    data: params.data,
    files: {},
    linkSentAt: now,
  }).onConflictDoNothing().returning({ id: applicationDraft.id, organizationId: applicationDraft.organizationId, email: applicationDraft.email })

  if (created) {
    mailInBackground(() => mailDraftLink(created, params.jobRow), created.id)
    return { created: true, token: generateApplicationDraftToken(created.id, env.BETTER_AUTH_SECRET) }
  }

  const existing = await db.query.applicationDraft.findFirst({
    where: and(eq(applicationDraft.jobId, params.jobRow.id), eq(applicationDraft.email, email)),
  })
  if (existing && (!existing.linkSentAt || now.getTime() - existing.linkSentAt.getTime() >= DRAFT_LINK_RESEND_MIN_MS)) {
    await db.update(applicationDraft).set({ linkSentAt: now }).where(eq(applicationDraft.id, existing.id))
    mailInBackground(() => mailDraftLink(existing, params.jobRow), existing.id)
  }
  return { created: false }
}

function mailInBackground(send: () => Promise<unknown>, draftId: string) {
  void send().catch((err) => {
    logWarn('application_draft.link_email_failed', {
      draft_id: draftId,
      error_message: err instanceof Error ? err.message : String(err),
    })
  })
}

/** The kinds of file a draft slot accepts: the CV is always PDF/Word; a question says its own. */
async function draftSlotKinds(draft: DraftRow, key: string): Promise<ApplicantFileKind[] | null> {
  if (key === DRAFT_RESUME_KEY) return null
  const question = await db.query.jobQuestion.findFirst({
    where: and(eq(jobQuestion.id, key), eq(jobQuestion.jobId, draft.jobId)),
    columns: { fileKinds: true },
  })
  return normalizeFileKinds(question?.fileKinds)
}

/** Store a file against a draft (a question id, or the CV), replacing any earlier one. */
export async function putDraftFile(draft: DraftRow, key: string, upload: { data: Buffer, filename: string }): Promise<DraftFileSummary> {
  const uploadLimit = await resolveApplicantUploadLimit(draft.organizationId)
  if (upload.data.length > uploadLimit.bytes) throw applicantFileTooLarge(uploadLimit.mb, { key })
  const kinds = await draftSlotKinds(draft, key)
  const mime = key === DRAFT_RESUME_KEY
    ? await detectAllowedDocumentMime(upload.data)
    : await detectApplicantFileMime(upload.data, upload.filename, kinds)
  if (!mime) throw invalidFileTypeError(kinds, { key })
  const storageKey = `drafts/${draft.organizationId}/${draft.id}/${crypto.randomUUID()}.${MIME_TO_EXTENSION[mime] ?? extensionForMime(mime)}`
  await uploadToS3(storageKey, upload.data, mime)

  const file: DraftFile = { storageKey, filename: sanitizeFilename(upload.filename), mime, size: upload.data.length }
  return await recordDraftFile(draft, key, file)
}

/**
 * Keep a file that was uploaded in chunks with the draft. The bytes are copied
 * inside storage, never through the app, so a 100 MB video costs nothing here.
 */
export async function attachUploadToDraft(draft: DraftRow, key: string, uploadToken: string): Promise<DraftFileSummary> {
  const upload = await claimableUpload(uploadToken, draft.jobId, key)
  if (!upload) throw createError({ statusCode: 400, statusMessage: 'The file was not received. Please attach it again.', data: { code: 'upload_missing', key } })
  const storageKey = `drafts/${draft.organizationId}/${draft.id}/${crypto.randomUUID()}.${extensionForMime(upload.mimeType!)}`
  await copyInS3(upload.storageKey, storageKey, upload.mimeType!)
  await releaseApplicantUpload(upload)
  return await recordDraftFile(draft, key, { storageKey, filename: upload.filename, mime: upload.mimeType!, size: upload.sizeBytes })
}

async function recordDraftFile(draft: DraftRow, key: string, file: DraftFile): Promise<DraftFileSummary> {
  const previous = draft.files[key]
  await db.update(applicationDraft)
    .set({ files: { ...draft.files, [key]: file }, updatedAt: new Date() })
    .where(eq(applicationDraft.id, draft.id))
  if (previous) await deleteFromS3(previous.storageKey).catch(() => {})
  return { filename: file.filename, size: file.size }
}

export async function removeDraftFile(draft: DraftRow, key: string): Promise<void> {
  const previous = draft.files[key]
  if (!previous) return
  const { [key]: _removed, ...rest } = draft.files
  await db.update(applicationDraft).set({ files: rest, updatedAt: new Date() }).where(eq(applicationDraft.id, draft.id))
  await deleteFromS3(previous.storageKey).catch(() => {})
}

/**
 * On submit: the files kept with the draft, for every upload slot the
 * submission did not fill itself. Returned as ordinary uploads so the apply
 * endpoint validates and stores them exactly like files sent with the form.
 * A token for another programme's draft is ignored.
 */
export async function loadDraftFilesForSubmit(token: string | undefined, jobId: string): Promise<{
  draftId: string | null
  files: Map<string, DraftSubmitFile>
}> {
  const files = new Map<string, DraftSubmitFile>()
  if (!token) return { draftId: null, files }
  const result = verifyApplicationDraftToken(token, env.BETTER_AUTH_SECRET)
  if (!result.ok) return { draftId: null, files }
  const draft = await db.query.applicationDraft.findFirst({ where: eq(applicationDraft.id, result.draftId) })
  if (!draft || draft.jobId !== jobId) return { draftId: null, files }
  for (const [key, file] of Object.entries(draft.files)) {
    // A question's file stays where it is and is copied on submit (it may be
    // a large video); the CV is read, as it always was, for parsing.
    if (key !== DRAFT_RESUME_KEY) {
      files.set(key, {
        data: Buffer.alloc(0),
        filename: file.filename,
        type: file.mime,
        staged: { id: null, storageKey: file.storageKey, sizeBytes: file.size, mimeType: file.mime, filename: file.filename },
      })
      continue
    }
    try {
      files.set(key, { data: await downloadFromS3(file.storageKey), filename: file.filename, type: file.mime })
    }
    catch (err) {
      logWarn('application_draft.file_download_failed', {
        draft_id: draft.id,
        error_message: err instanceof Error ? err.message : String(err),
      })
    }
  }
  return { draftId: draft.id, files }
}

/** Delete a draft and its files. Best effort on storage: the row goes regardless. */
export async function deleteDraft(draft: Pick<DraftRow, 'id' | 'organizationId'>): Promise<void> {
  await db.delete(applicationDraft).where(eq(applicationDraft.id, draft.id))
  await deleteS3Prefix(`drafts/${draft.organizationId}/${draft.id}/`).catch((err) => {
    logWarn('application_draft.file_cleanup_failed', {
      draft_id: draft.id,
      error_message: err instanceof Error ? err.message : String(err),
    })
  })
}

/** Erasure: every draft an address holds with an organization. */
export async function deleteDraftsForEmail(organizationId: string, email: string): Promise<number> {
  const rows = await db.select({ id: applicationDraft.id, organizationId: applicationDraft.organizationId })
    .from(applicationDraft)
    .where(and(eq(applicationDraft.organizationId, organizationId), eq(applicationDraft.email, email.trim().toLowerCase())))
  for (const row of rows) await deleteDraft(row)
  return rows.length
}
