/**
 * Send an applicant's file in pieces, each retried on its own.
 *
 * A 100 MB video over a slow or patchy connection is the case this exists
 * for: one request for the whole file either times out at a proxy or, when the
 * line drops at 90 %, makes the applicant start again. Here a dropped piece is
 * re-sent after a short wait (up to a minute between tries), progress is
 * reported as bytes go out, and only when every piece has arrived does the
 * server join them and check the type. The result is a token the form submits
 * in place of the file. See server/utils/applicant-uploads.ts.
 */

export class ChunkedUploadError extends Error {
  constructor(public code: string, message?: string) {
    super(message ?? code)
  }
}

interface StartResponse { token: string, chunkBytes: number, chunks: number }

const MAX_ATTEMPTS = 8

function wait(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

/** Status codes worth trying again: the network, a timeout, a busy server. */
function retryable(status: number): boolean {
  return status === 0 || status === 408 || status === 429 || status >= 500
}

function sendChunk(url: string, body: Blob, onProgress: (sent: number) => void): Promise<{ status: number, code?: string }> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest()
    xhr.open('PUT', url)
    xhr.setRequestHeader('Content-Type', 'application/octet-stream')
    // No overall timeout: on a slow line one 8 MB piece can take minutes, and
    // progress events show it is still moving.
    xhr.upload.onprogress = e => onProgress(e.loaded)
    xhr.onload = () => {
      let code: string | undefined
      try { code = JSON.parse(xhr.responseText)?.data?.code } catch { /* not JSON */ }
      resolve({ status: xhr.status, code })
    }
    xhr.onerror = () => resolve({ status: 0 })
    xhr.onabort = () => resolve({ status: 0, code: 'aborted' })
    xhr.send(body)
  })
}

async function withRetries<T>(run: () => Promise<T>, isRetryable: (err: unknown) => boolean): Promise<T> {
  let attempt = 0
  for (;;) {
    try {
      return await run()
    }
    catch (err) {
      attempt++
      if (attempt >= MAX_ATTEMPTS || !isRetryable(err)) throw err
      await wait(Math.min(60_000, 1000 * 2 ** (attempt - 1)))
    }
  }
}

function fetchErrorRetryable(err: unknown): boolean {
  const status = (err as { status?: number, statusCode?: number })?.statusCode ?? (err as { status?: number })?.status ?? 0
  return retryable(status)
}

function fetchErrorCode(err: unknown, fallback: string): string {
  return ((err as { data?: { data?: { code?: string } } })?.data?.data?.code) ?? fallback
}

export async function uploadFileInChunks(params: {
  jobSlug: string
  questionId: string
  file: File
  /** 0..1 */
  onProgress?: (fraction: number) => void
}): Promise<{ token: string, filename: string, size: number }> {
  const { file } = params
  let start: StartResponse
  try {
    start = await withRetries(
      () => $fetch<StartResponse>(`/api/public/jobs/${encodeURIComponent(params.jobSlug)}/uploads`, {
        method: 'POST',
        body: { questionId: params.questionId, filename: file.name, size: file.size },
      }),
      fetchErrorRetryable,
    )
  }
  catch (err) {
    throw new ChunkedUploadError(fetchErrorCode(err, 'upload_failed'))
  }

  const base = `/api/public/uploads/${encodeURIComponent(start.token)}`
  const doneBytes = new Array<number>(start.chunks).fill(0)
  const report = () => params.onProgress?.(Math.min(1, doneBytes.reduce((a, b) => a + b, 0) / Math.max(1, file.size)))

  async function sendPart(part: number) {
    const from = (part - 1) * start.chunkBytes
    const blob = file.slice(from, Math.min(file.size, from + start.chunkBytes))
    let attempt = 0
    for (;;) {
      const res = await sendChunk(`${base}/chunks/${part}`, blob, (sent) => {
        doneBytes[part - 1] = sent
        report()
      })
      if (res.status >= 200 && res.status < 300) {
        doneBytes[part - 1] = blob.size
        report()
        return
      }
      doneBytes[part - 1] = 0
      attempt++
      if (!retryable(res.status) || attempt >= MAX_ATTEMPTS) {
        throw new ChunkedUploadError(res.code ?? 'upload_failed')
      }
      await wait(Math.min(60_000, 1000 * 2 ** (attempt - 1)))
    }
  }

  for (let part = 1; part <= start.chunks; part++) await sendPart(part)

  try {
    return await withRetries(async () => {
      try {
        return await $fetch<{ token: string, filename: string, size: number }>(`${base}/complete`, { method: 'POST' })
      }
      catch (err) {
        // A piece the server never stored (a reply lost on the way back):
        // send just those again, then finish.
        const missing = (err as { data?: { data?: { code?: string, missing?: number[] } } })?.data?.data
        if (missing?.code === 'upload_incomplete' && missing.missing?.length) {
          for (const part of missing.missing) await sendPart(part)
          throw Object.assign(new Error('retry'), { statusCode: 503 })
        }
        throw err
      }
    }, fetchErrorRetryable)
  }
  catch (err) {
    throw new ChunkedUploadError(fetchErrorCode(err, 'upload_failed'))
  }
}
