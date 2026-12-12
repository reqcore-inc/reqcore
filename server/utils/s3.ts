import {
  S3Client,
  PutObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  CreateBucketCommand,
  DeleteBucketPolicyCommand,
  ListObjectsV2Command,
  DeleteObjectsCommand,
  CreateMultipartUploadCommand,
  UploadPartCommand,
  CompleteMultipartUploadCommand,
  AbortMultipartUploadCommand,
  CopyObjectCommand,
  HeadObjectCommand,
} from '@aws-sdk/client-s3'

// ─────────────────────────────────────────────
// S3-compatible client for document storage
// ─────────────────────────────────────────────

let _s3Client: S3Client | undefined

/**
 * Lazily-initialized S3-compatible client for MinIO (local dev) or Railway Buckets (production).
 * The client is created on first access — not at import time — so build-time
 * prerendering doesn't crash when S3 env vars aren't available.
 *
 * `forcePathStyle` is controlled by `S3_FORCE_PATH_STYLE` env var:
 * - `true` (default) — required for MinIO (path-style URLs)
 * - `false` — required for Railway Buckets / AWS S3 (virtual-hosted-style URLs)
 */
export function getS3Client(): S3Client {
  if (!_s3Client) {
    _s3Client = new S3Client({
      endpoint: env.S3_ENDPOINT,
      region: env.S3_REGION,
      credentials: {
        accessKeyId: env.S3_ACCESS_KEY,
        secretAccessKey: env.S3_SECRET_KEY,
      },
      forcePathStyle: env.S3_FORCE_PATH_STYLE,
    })
  }
  return _s3Client
}

/** @deprecated Use `getS3Client()` — kept for backward compatibility */
export const s3Client = new Proxy({} as S3Client, {
  get(_, prop: string | symbol) {
    const instance = getS3Client()
    const value = (instance as unknown as Record<string | symbol, unknown>)[prop]
    return typeof value === 'function' ? (value as Function).bind(instance) : value
  },
})

/**
 * Upload a file to S3/MinIO.
 *
 * @param key - Server-generated storage key (e.g. `{orgId}/{candidateId}/{docId}.pdf`)
 * @param body - File content as Buffer or Uint8Array
 * @param contentType - Validated MIME type of the file
 */
export async function uploadToS3(
  key: string,
  body: Buffer | Uint8Array,
  contentType: string,
): Promise<void> {
  await getS3Client().send(
    new PutObjectCommand({
      Bucket: env.S3_BUCKET,
      Key: key,
      Body: body,
      ContentType: contentType,
    }),
  )
}

/**
 * Download a file from S3/MinIO and return the raw bytes.
 *
 * @param key - The storage key of the object to download
 * @returns File content as a Buffer
 */
export async function downloadFromS3(key: string): Promise<Buffer> {
  const response = await getS3Client().send(
    new GetObjectCommand({
      Bucket: env.S3_BUCKET,
      Key: key,
    }),
  )

  if (!response.Body) {
    throw new Error(`S3 object body is empty: ${key}`)
  }

  const bytes = await response.Body.transformToByteArray()
  return Buffer.from(bytes)
}

/**
 * The first `bytes` of an object — enough to tell a file's type from its
 * signature without pulling a 100 MB video into memory.
 */
export async function downloadHeadFromS3(key: string, bytes: number): Promise<Buffer> {
  const response = await getS3Client().send(
    new GetObjectCommand({ Bucket: env.S3_BUCKET, Key: key, Range: `bytes=0-${Math.max(0, bytes - 1)}` }),
  )
  if (!response.Body) return Buffer.alloc(0)
  return Buffer.from(await response.Body.transformToByteArray())
}

/** The stored size of an object, or null when it does not exist. */
export async function objectSizeInS3(key: string): Promise<number | null> {
  try {
    const head = await getS3Client().send(new HeadObjectCommand({ Bucket: env.S3_BUCKET, Key: key }))
    return head.ContentLength ?? null
  }
  catch {
    return null
  }
}

/** Server-side copy within the bucket. Nothing passes through the app. */
export async function copyInS3(sourceKey: string, targetKey: string, contentType: string): Promise<void> {
  await getS3Client().send(new CopyObjectCommand({
    Bucket: env.S3_BUCKET,
    Key: targetKey,
    CopySource: `${env.S3_BUCKET}/${sourceKey.split('/').map(encodeURIComponent).join('/')}`,
    ContentType: contentType,
    MetadataDirective: 'REPLACE',
  }))
}

// ─── Multipart uploads (chunked applicant files) ─────────────────────────────

export async function startMultipartUpload(key: string): Promise<string> {
  const res = await getS3Client().send(new CreateMultipartUploadCommand({
    Bucket: env.S3_BUCKET,
    Key: key,
    ContentType: 'application/octet-stream',
  }))
  if (!res.UploadId) throw new Error('Storage did not return an upload id')
  return res.UploadId
}

export async function uploadMultipartPart(key: string, uploadId: string, partNumber: number, body: Buffer): Promise<string> {
  const res = await getS3Client().send(new UploadPartCommand({
    Bucket: env.S3_BUCKET,
    Key: key,
    UploadId: uploadId,
    PartNumber: partNumber,
    Body: body,
    ContentLength: body.length,
  }))
  if (!res.ETag) throw new Error('Storage did not return a part tag')
  return res.ETag
}

export async function completeMultipartUpload(key: string, uploadId: string, parts: { partNumber: number, etag: string }[]): Promise<void> {
  await getS3Client().send(new CompleteMultipartUploadCommand({
    Bucket: env.S3_BUCKET,
    Key: key,
    UploadId: uploadId,
    MultipartUpload: {
      Parts: [...parts].sort((a, b) => a.partNumber - b.partNumber).map(p => ({ PartNumber: p.partNumber, ETag: p.etag })),
    },
  }))
}

export async function abortMultipartUpload(key: string, uploadId: string): Promise<void> {
  await getS3Client().send(new AbortMultipartUploadCommand({ Bucket: env.S3_BUCKET, Key: key, UploadId: uploadId }))
}

/**
 * Delete a file from S3/MinIO.
 * Silently succeeds if the object doesn't exist (S3 convention).
 *
 * @param key - The storage key of the object to delete
 */
export async function deleteFromS3(key: string): Promise<void> {
  await getS3Client().send(
    new DeleteObjectCommand({
      Bucket: env.S3_BUCKET,
      Key: key,
    }),
  )
}

/**
 * Delete every object under a key prefix, paging through the listing.
 *
 * Used for whole-organization erasure: an org's rows disappear by FK cascade,
 * which takes `document.storageKey` — the only handle on the object — with
 * them, so the S3 objects must be removed by prefix instead. Prefixes are
 * server-generated and always start with the org id (`{orgId}/…`) or
 * `career-page/{orgId}/`, so this can never reach another tenant's data.
 *
 * @param prefix - Key prefix to delete under. Must be non-empty; a blank
 *   prefix would match the whole bucket and is rejected.
 * @returns Number of objects deleted, and any keys the store refused.
 */
export async function deleteS3Prefix(prefix: string): Promise<{ deleted: number, failedKeys: string[] }> {
  if (!prefix || prefix.trim() === '') {
    throw new Error('deleteS3Prefix requires a non-empty prefix')
  }

  const client = getS3Client()
  let continuationToken: string | undefined
  let deleted = 0
  const failedKeys: string[] = []

  do {
    const listed = await client.send(new ListObjectsV2Command({
      Bucket: env.S3_BUCKET,
      Prefix: prefix,
      ContinuationToken: continuationToken,
    }))

    const keys = (listed.Contents ?? [])
      .map(object => object.Key)
      .filter((key): key is string => typeof key === 'string' && key.startsWith(prefix))

    // DeleteObjects caps at 1000 keys per call, which is also ListObjectsV2's
    // default page size — but chunk anyway rather than depend on that.
    for (let i = 0; i < keys.length; i += 1000) {
      const batch = keys.slice(i, i + 1000)
      const result = await client.send(new DeleteObjectsCommand({
        Bucket: env.S3_BUCKET,
        Delete: { Objects: batch.map(Key => ({ Key })), Quiet: true },
      }))
      for (const error of result.Errors ?? []) {
        if (error.Key) failedKeys.push(error.Key)
      }
      deleted += batch.length - (result.Errors?.length ?? 0)
    }

    continuationToken = listed.IsTruncated ? listed.NextContinuationToken : undefined
  } while (continuationToken)

  return { deleted, failedKeys }
}

/**
 * Check if the configured bucket exists.
 * @returns true if the bucket exists and is accessible
 */
export async function bucketExists(): Promise<boolean> {
  try {
    await getS3Client().send(new HeadBucketCommand({ Bucket: env.S3_BUCKET }))
    return true
  } catch {
    return false
  }
}

/**
 * Create the configured bucket if it doesn't exist, then enforce
 * private access by deleting any public policy. Idempotent — safe
 * to call repeatedly.
 *
 * Security: MinIO buckets without a policy are private by default.
 * We delete any existing policy to ensure no accidental public access.
 */
export async function ensureBucketExists(): Promise<void> {
  if (!(await bucketExists())) {
    await getS3Client().send(new CreateBucketCommand({ Bucket: env.S3_BUCKET }))
  }

  // Always enforce private policy (idempotent)
  await enforcePrivateBucketPolicy()
}

/**
 * Set the bucket to private by removing any public policy.
 * MinIO buckets are private by default — this ensures no public
 * policy was added manually via the MinIO console.
 *
 * Note: We delete the bucket policy rather than setting a Deny rule
 * because MinIO doesn't support AWS-specific condition keys like
 * `aws:PrincipalType`. A bucket with no policy is private by default.
 */
async function enforcePrivateBucketPolicy(): Promise<void> {
  try {
    await getS3Client().send(
      new DeleteBucketPolicyCommand({ Bucket: env.S3_BUCKET }),
    )
  } catch (error: unknown) {
    // Ignore "no policy exists" errors — that's the desired state
    if (error instanceof Error && 'name' in error && error.name === 'NoSuchBucketPolicy') {
      return
    }
    throw error
  }
}
