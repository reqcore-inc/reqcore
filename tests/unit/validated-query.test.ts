import { describe, it, expect, vi } from 'vitest'
import { z } from 'zod'

const getValidatedQuery = vi.fn(async (_e: unknown, fn: (raw: unknown) => unknown) => fn(currentQuery))
let currentQuery: unknown = {}
vi.stubGlobal('getValidatedQuery', getValidatedQuery)
vi.stubGlobal('createError', (o: Record<string, unknown>) => Object.assign(new Error(String(o.statusMessage)), o))

const { getValidatedQuerySafe } = await import('../../server/utils/validatedQuery')
const schema = z.object({ applicationId: z.string().uuid().optional() })

describe('getValidatedQuerySafe', () => {
  it('returns parsed data for valid input', async () => {
    currentQuery = { applicationId: '3f2b8f4e-1c2d-4a5b-8c9d-0e1f2a3b4c5d' }
    expect(await getValidatedQuerySafe({} as never, schema)).toEqual(currentQuery)
  })

  it('throws a 400 instead of a raw ZodError for a malformed uuid', async () => {
    currentQuery = { applicationId: 'undefined' }
    await expect(getValidatedQuerySafe({} as never, schema)).rejects.toMatchObject({ statusCode: 400 })
  })
})
