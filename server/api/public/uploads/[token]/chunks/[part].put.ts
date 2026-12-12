import { z } from 'zod'
import { findApplicantUpload, putApplicantUploadChunk } from '../../../../../utils/applicant-uploads'
import { UPLOAD_CHUNK_BYTES } from '../../../../../../shared/applicant-file-kinds'

/** 100 MB is 13 chunks; this leaves room for retries on a bad line. */
const chunkLimit = createRateLimiter({
  windowMs: 60 * 60 * 1000,
  maxRequests: 3000,
  message: 'Too many uploads. Please try again later.',
})

/**
 * PUT /api/public/uploads/:token/chunks/:part  (raw bytes)
 *
 * One piece of a chunked upload. Pieces can arrive in any order and be sent
 * again; the last write of a piece wins.
 */
export default defineEventHandler(async (event) => {
  setResponseHeader(event, 'Cache-Control', 'no-store')
  await chunkLimit(event)
  const { token, part } = await getValidatedRouterParams(event, z.object({
    token: z.string().min(1).max(100),
    part: z.coerce.number().int().min(1).max(10_000),
  }).parse)

  const declared = Number(getHeader(event, 'content-length'))
  if (Number.isFinite(declared) && declared > UPLOAD_CHUNK_BYTES) {
    throw createError({ statusCode: 413, statusMessage: 'Chunk too large', data: { code: 'invalid_chunk' } })
  }

  const row = await findApplicantUpload(token)
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Upload not found', data: { code: 'upload_missing' } })

  const chunks: Buffer[] = []
  let received = 0
  for await (const chunk of event.node.req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    received += buffer.length
    if (received > UPLOAD_CHUNK_BYTES) {
      setHeader(event, 'Connection', 'close')
      throw createError({ statusCode: 413, statusMessage: 'Chunk too large', data: { code: 'invalid_chunk' } })
    }
    chunks.push(buffer)
  }

  await putApplicantUploadChunk(row, part, Buffer.concat(chunks, received))
  return { ok: true, part }
})
