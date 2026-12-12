import type { H3Event } from 'h3'
import type { ZodType } from 'zod'

/**
 * Validate query-string params against a zod schema, failing with a 400.
 *
 * `getValidatedQuery(event, schema.parse)` lets a raw ZodError escape, which
 * surfaces as an unhandled server exception (and a PostHog `$exception`)
 * whenever a client sends a malformed value, e.g. a non-UUID `applicationId`.
 * Bad client input is a 400, not a server error.
 */
export async function getValidatedQuerySafe<T>(event: H3Event, schema: ZodType<T>): Promise<T> {
  return getValidatedQuery(event, (raw) => {
    const result = schema.safeParse(raw)
    if (result.success) return result.data

    const issue = result.error.issues[0]
    const field = issue?.path?.join('.')
    throw createError({
      statusCode: 400,
      statusMessage: field ? `Invalid ${field}: ${issue?.message}` : (issue?.message ?? 'Invalid query parameters'),
      data: { issues: result.error.issues.map(i => ({ path: i.path.join('.'), message: i.message })) },
    })
  })
}
