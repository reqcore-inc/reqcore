import { fileTypeFromBuffer } from 'file-type'
import { ALLOWED_MIME_TYPES } from './schemas/document'

const OLE2_MAGIC = Buffer.from([0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1])

/**
 * The MIME type of an uploaded document, detected from its bytes (never from
 * the client's Content-Type), or null when it is not an allowed type.
 *
 * Same rule as the apply endpoint: file-type reports old binary .doc files as
 * `application/x-cfb` (or nothing), so an OLE2 header is mapped to
 * `application/msword` before the allow-list check.
 */
export async function detectAllowedDocumentMime(data: Buffer): Promise<string | null> {
  let mimeType = (await fileTypeFromBuffer(data))?.mime as string | undefined
  if (!mimeType || mimeType === 'application/x-cfb') {
    if (data.length >= 8 && Buffer.compare(data.subarray(0, 8), OLE2_MAGIC) === 0) {
      mimeType = 'application/msword'
    }
  }
  if (!mimeType || !ALLOWED_MIME_TYPES.includes(mimeType as typeof ALLOWED_MIME_TYPES[number])) return null
  return mimeType
}
