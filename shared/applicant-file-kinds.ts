/**
 * ─────────────────────────────────────────────
 * Which files a file-upload question accepts
 * ─────────────────────────────────────────────
 *
 * A grant application asks for more than a CV: a budget spreadsheet, photos of
 * past work, a recorded pitch. Staff choose per question which kinds of file
 * are allowed. A question that never chose (`fileKinds` null) keeps the
 * original rule — PDF and Word only — so existing forms behave exactly as
 * before.
 *
 * The type is always decided from the file's bytes on the server, never from
 * its name or the browser's Content-Type. Formats without a signature (plain
 * text, CSV) are accepted only when the bytes really are text and the name
 * carries the matching extension.
 *
 * Imported by the builder (checkboxes), the form (the `accept` attribute and
 * the help line) and the server (the check), so the three never disagree.
 */

export const APPLICANT_FILE_KINDS = ['documents', 'spreadsheets', 'images', 'audio', 'video'] as const
export type ApplicantFileKind = typeof APPLICANT_FILE_KINDS[number]

export interface FileFormat {
  mime: string
  /** Stored extension, and the first entry offered in the picker. */
  ext: string
  /** Extra extensions the file picker should offer for this format. */
  aliases?: string[]
  /** No magic bytes: accepted when the content is text and the name matches. */
  text?: boolean
}

/** The original, pre-choice rule. Also what every CV upload is held to. */
export const LEGACY_DOCUMENT_FORMATS: readonly FileFormat[] = [
  { mime: 'application/pdf', ext: 'pdf' },
  { mime: 'application/msword', ext: 'doc' },
  { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', ext: 'docx' },
]

export const FILE_KIND_FORMATS: Readonly<Record<ApplicantFileKind, readonly FileFormat[]>> = {
  documents: [
    ...LEGACY_DOCUMENT_FORMATS,
    { mime: 'application/vnd.oasis.opendocument.text', ext: 'odt' },
    { mime: 'application/rtf', ext: 'rtf' },
    { mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', ext: 'pptx' },
    { mime: 'text/plain', ext: 'txt', text: true },
  ],
  spreadsheets: [
    { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ext: 'xlsx' },
    { mime: 'application/vnd.ms-excel', ext: 'xls' },
    { mime: 'application/vnd.oasis.opendocument.spreadsheet', ext: 'ods' },
    { mime: 'text/csv', ext: 'csv', text: true },
  ],
  images: [
    { mime: 'image/jpeg', ext: 'jpg', aliases: ['jpeg'] },
    { mime: 'image/png', ext: 'png' },
    { mime: 'image/gif', ext: 'gif' },
    { mime: 'image/webp', ext: 'webp' },
    { mime: 'image/heic', ext: 'heic' },
    { mime: 'image/tiff', ext: 'tif', aliases: ['tiff'] },
  ],
  audio: [
    { mime: 'audio/mpeg', ext: 'mp3' },
    { mime: 'audio/wav', ext: 'wav' },
    { mime: 'audio/x-m4a', ext: 'm4a' },
    { mime: 'audio/mp4', ext: 'm4a' },
    { mime: 'audio/aac', ext: 'aac' },
    { mime: 'audio/ogg', ext: 'ogg' },
    { mime: 'audio/flac', ext: 'flac' },
  ],
  video: [
    { mime: 'video/mp4', ext: 'mp4' },
    { mime: 'video/quicktime', ext: 'mov' },
    { mime: 'video/webm', ext: 'webm' },
    { mime: 'video/x-msvideo', ext: 'avi' },
    { mime: 'video/vnd.avi', ext: 'avi' },
    { mime: 'video/x-matroska', ext: 'mkv' },
    { mime: 'video/x-m4v', ext: 'm4v' },
  ],
}

/** Normalize a stored/posted kind list: known kinds only, in canonical order, null when empty. */
export function normalizeFileKinds(kinds: readonly unknown[] | null | undefined): ApplicantFileKind[] | null {
  if (!kinds || !Array.isArray(kinds)) return null
  const set = new Set(kinds.filter((k): k is ApplicantFileKind => (APPLICANT_FILE_KINDS as readonly unknown[]).includes(k)))
  const list = APPLICANT_FILE_KINDS.filter(k => set.has(k))
  return list.length ? list : null
}

/** Every format a question accepts. */
export function formatsForKinds(kinds: readonly ApplicantFileKind[] | null | undefined): FileFormat[] {
  const normalized = normalizeFileKinds(kinds ?? null)
  if (!normalized) return [...LEGACY_DOCUMENT_FORMATS]
  return normalized.flatMap(k => FILE_KIND_FORMATS[k])
}

/** The `accept` attribute for the question's file input. */
export function acceptAttribute(kinds: readonly ApplicantFileKind[] | null | undefined): string {
  const exts = new Set<string>()
  for (const f of formatsForKinds(kinds)) {
    exts.add(`.${f.ext}`)
    for (const a of f.aliases ?? []) exts.add(`.${a}`)
  }
  return [...exts].join(',')
}

/** "PDF, DOC, DOCX" — for help text and error messages. */
export function extensionList(kinds: readonly ApplicantFileKind[] | null | undefined): string {
  return [...new Set(formatsForKinds(kinds).map(f => f.ext.toUpperCase()))].join(', ')
}

/** Is `mime` one of the formats the question accepts? */
export function isAllowedMime(mime: string, kinds: readonly ApplicantFileKind[] | null | undefined): boolean {
  return formatsForKinds(kinds).some(f => f.mime === mime)
}

/** The extension to store a file of `mime` under. */
export function extensionForMime(mime: string): string {
  for (const formats of Object.values(FILE_KIND_FORMATS)) {
    const hit = formats.find(f => f.mime === mime)
    if (hit) return hit.ext
  }
  return 'bin'
}

/** The text formats (no signature) a question accepts, keyed by extension. */
export function textFormatsFor(kinds: readonly ApplicantFileKind[] | null | undefined): Map<string, string> {
  const map = new Map<string, string>()
  for (const f of formatsForKinds(kinds)) if (f.text) map.set(f.ext, f.mime)
  return map
}

/** Browser-side check before uploading, so a wrong file fails at once rather than after 100 MB. */
export function extensionAllowed(filename: string, kinds: readonly ApplicantFileKind[] | null | undefined): boolean {
  const ext = filename.split('.').pop()?.toLowerCase() ?? ''
  return formatsForKinds(kinds).some(f => f.ext === ext || f.aliases?.includes(ext))
}

// ─── Chunked uploads ───────────────────────────────────────────────

/**
 * Files on an application form are sent in pieces of this size, each retried
 * on its own. A dropped connection on a slow line costs one piece, not the
 * whole 100 MB, and no single request runs long enough to hit a proxy
 * timeout. 8 MiB stays above S3's 5 MiB minimum part size.
 */
export const UPLOAD_CHUNK_BYTES = 8 * 1024 * 1024
/** S3 allows 10 000 parts; 100 MB needs 13. */
export const UPLOAD_MAX_CHUNKS = 64
