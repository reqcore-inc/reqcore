import { randomBytes } from 'node:crypto'
import { and, eq, lt, sql } from 'drizzle-orm'
import { fileTypeFromBuffer } from 'file-type'
import { applicantUpload } from '../database/schema'
import {
  isAllowedMime,
  textFormatsFor,
  UPLOAD_CHUNK_BYTES,
  UPLOAD_MAX_CHUNKS,
  extensionList,
  type ApplicantFileKind,
} from '../../shared/applicant-file-kinds'
import {
  abortMultipartUpload,
  completeMultipartUpload,
  deleteFromS3,
  downloadHeadFromS3,
  objectSizeInS3,
  startMultipartUpload,
  uploadMultipartPart,
} from './s3'
import { sanitizeFilename } from './schemas/document'

/**
 * Applicant files beyond the CV: the type check, and the chunked upload that
 * gets a 100 MB file into storage over a slow connection.
 *
 * The check is the one rule for every way a file reaches a question — sent
 * with the form, kept with a draft, or uploaded in chunks — so a question that
 * allows "images" accepts the same files whichever path they took.
 */

const OLE2_MAGIC = Buffer.from([0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1])

/** Enough of a file to identify it, including Office files whose markers sit inside the zip. */
export const SNIFF_BYTES = 4 * 1024 * 1024

function looksLikeText(head: Buffer): boolean {
  const sample = head.subarray(0, 64 * 1024)
  if (sample.length === 0) return false
  if (sample.includes(0)) return false
  // Valid UTF-8 (or plain ASCII) decodes without replacement characters.
  const decoded = new TextDecoder('utf-8', { fatal: false }).decode(sample)
  return !decoded.includes('�')
}

/**
 * The MIME type of an applicant file, decided from its bytes, or null when the
 * question does not accept it. `head` may be the whole file or its first
 * {@link SNIFF_BYTES}.
 */
export async function detectApplicantFileMime(
  head: Buffer,
  filename: string,
  kinds: readonly ApplicantFileKind[] | null | undefined,
): Promise<string | null> {
  const ext = filename.split('.').pop()?.toLowerCase() ?? ''
  let mime = (await fileTypeFromBuffer(head))?.mime as string | undefined

  // Old binary Office files (.doc, .xls) share one container format.
  if (!mime || mime === 'application/x-cfb') {
    if (head.length >= 8 && Buffer.compare(head.subarray(0, 8), OLE2_MAGIC) === 0) {
      mime = ext === 'xls' ? 'application/vnd.ms-excel' : 'application/msword'
    }
  }
  // file-type reports some audio by container; an .m4a is audio, not a video.
  if (mime === 'video/mp4' && ext === 'm4a') mime = 'audio/x-m4a'

  if (!mime) {
    const textMime = textFormatsFor(kinds).get(ext)
    if (textMime && looksLikeText(head)) mime = textMime
  }
  if (!mime || !isAllowedMime(mime, kinds)) return null
  return mime
}

export function invalidFileTypeError(kinds: readonly ApplicantFileKind[] | null | undefined, data: Record<string, unknown>) {
  return createError({
    statusCode: 400,
    statusMessage: `Invalid file type. Allowed: ${extensionList(kinds)}`,
    data: { code: 'invalid_file_type', allowed: extensionList(kinds), ...data },
  })
}

// ─── Chunked uploads ───────────────────────────────────────────────

export type ApplicantUploadRow = typeof applicantUpload.$inferSelect

export async function startApplicantUpload(params: {
  organizationId: string
  jobId: string
  questionId: string
  filename: string
  sizeBytes: number
}): Promise<{ token: string, chunkBytes: number, chunks: number }> {
  const chunks = Math.max(1, Math.ceil(params.sizeBytes / UPLOAD_CHUNK_BYTES))
  if (chunks > UPLOAD_MAX_CHUNKS) {
    throw createError({ statusCode: 413, statusMessage: 'File is too large', data: { code: 'file_too_large' } })
  }
  const id = crypto.randomUUID()
  const storageKey = `${params.organizationId}/uploads/${id}`
  const uploadId = await startMultipartUpload(storageKey)
  const token = randomBytes(24).toString('base64url')
  await db.insert(applicantUpload).values({
    id,
    token,
    organizationId: params.organizationId,
    jobId: params.jobId,
    questionId: params.questionId,
    filename: sanitizeFilename(params.filename),
    sizeBytes: params.sizeBytes,
    storageKey,
    s3UploadId: uploadId,
  })
  return { token, chunkBytes: UPLOAD_CHUNK_BYTES, chunks }
}

export async function findApplicantUpload(token: string): Promise<ApplicantUploadRow | null> {
  if (!/^[\w-]{20,64}$/.test(token)) return null
  const row = await db.query.applicantUpload.findFirst({ where: eq(applicantUpload.token, token) })
  return row ?? null
}

/** Store one chunk. Re-sending a chunk that already arrived replaces it, so retries are safe. */
export async function putApplicantUploadChunk(row: ApplicantUploadRow, partNumber: number, body: Buffer): Promise<void> {
  if (row.status !== 'uploading' || !row.s3UploadId) {
    throw createError({ statusCode: 409, statusMessage: 'This upload is already finished', data: { code: 'upload_finished' } })
  }
  const chunks = Math.max(1, Math.ceil(row.sizeBytes / UPLOAD_CHUNK_BYTES))
  if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > chunks) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid chunk number', data: { code: 'invalid_chunk' } })
  }
  const expected = partNumber < chunks ? UPLOAD_CHUNK_BYTES : row.sizeBytes - UPLOAD_CHUNK_BYTES * (chunks - 1)
  if (body.length !== expected) {
    throw createError({ statusCode: 400, statusMessage: 'Chunk has the wrong size', data: { code: 'invalid_chunk' } })
  }
  const etag = await uploadMultipartPart(row.storageKey, row.s3UploadId, partNumber, body)
  // One atomic merge per chunk, so chunks arriving in parallel never drop each other.
  await db.update(applicantUpload)
    .set({ parts: sql`${applicantUpload.parts} || ${JSON.stringify({ [String(partNumber)]: etag })}::jsonb` })
    .where(eq(applicantUpload.id, row.id))
}

/**
 * Join the chunks and check what arrived. A file of the wrong type is deleted
 * at once, so nothing the question does not accept stays in storage.
 */
export async function completeApplicantUpload(
  row: ApplicantUploadRow,
  kinds: readonly ApplicantFileKind[] | null | undefined,
): Promise<{ filename: string, size: number, mimeType: string }> {
  if (row.status === 'complete' && row.mimeType) {
    return { filename: row.filename, size: row.sizeBytes, mimeType: row.mimeType }
  }
  if (!row.s3UploadId) throw createError({ statusCode: 409, statusMessage: 'Upload not found', data: { code: 'upload_missing' } })

  const chunks = Math.max(1, Math.ceil(row.sizeBytes / UPLOAD_CHUNK_BYTES))
  const parts = Object.entries(row.parts).map(([n, etag]) => ({ partNumber: Number(n), etag }))
  if (parts.length !== chunks) {
    throw createError({
      statusCode: 409,
      statusMessage: 'Some parts of the file have not arrived yet',
      data: { code: 'upload_incomplete', missing: Array.from({ length: chunks }, (_, i) => i + 1).filter(n => !row.parts[String(n)]) },
    })
  }

  await completeMultipartUpload(row.storageKey, row.s3UploadId, parts)
  const storedSize = await objectSizeInS3(row.storageKey)
  const head = await downloadHeadFromS3(row.storageKey, SNIFF_BYTES)
  const mimeType = storedSize === row.sizeBytes ? await detectApplicantFileMime(head, row.filename, kinds) : null
  if (!mimeType) {
    await deleteFromS3(row.storageKey).catch(() => {})
    await db.delete(applicantUpload).where(eq(applicantUpload.id, row.id))
    throw invalidFileTypeError(kinds, { questionId: row.questionId })
  }
  await db.update(applicantUpload)
    .set({ status: 'complete', mimeType, s3UploadId: null, completedAt: new Date() })
    .where(eq(applicantUpload.id, row.id))
  return { filename: row.filename, size: row.sizeBytes, mimeType }
}

/** A finished upload for this job and question, or null. */
export async function claimableUpload(token: string, jobId: string, questionId: string): Promise<ApplicantUploadRow | null> {
  const row = await findApplicantUpload(token)
  if (!row || row.status !== 'complete' || !row.mimeType) return null
  if (row.jobId !== jobId || row.questionId !== questionId) return null
  return row
}

/** Forget an upload once its object has been copied where it belongs. */
export async function releaseApplicantUpload(row: { id: string | null, storageKey: string }): Promise<void> {
  // A draft's own file (no upload row) is removed with the draft.
  if (!row.id) return
  await db.delete(applicantUpload).where(eq(applicantUpload.id, row.id))
  await deleteFromS3(row.storageKey).catch((error) => {
    logWarn('applicant_upload.cleanup_failed', {
      storage_key: row.storageKey,
      error_message: error instanceof Error ? error.message : String(error),
    })
  })
}

/** Uploads nobody submitted within two days: abort or delete them. */
export async function sweepStaleApplicantUploads(now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000)
  const stale = await db.select().from(applicantUpload).where(lt(applicantUpload.createdAt, cutoff)).limit(500)
  for (const row of stale) {
    if (row.s3UploadId) await abortMultipartUpload(row.storageKey, row.s3UploadId).catch(() => {})
    else await deleteFromS3(row.storageKey).catch(() => {})
    await db.delete(applicantUpload).where(and(eq(applicantUpload.id, row.id)))
  }
  return stale.length
}
