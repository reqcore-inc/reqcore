import { describe, it, expect } from 'vitest'
import { envSchema } from '../../server/utils/env'

/**
 * `LEGAL_ACCEPTANCE_REQUIRED` and `OFFLINE_MODE` are the two env flags whose
 * value is a compliance claim rather than a feature toggle: one decides whether
 * the clickwrap gate runs at all, the other is what an air-gapped customer is
 * told about egress and what `reqcorectl doctor` reports.
 *
 * The rest of the file uses the loose house idiom (`val === true || val ===
 * 'true'`), which reads every unrecognised value as false. For these two that
 * means `OFFLINE_MODE=1` leaves egress on while the operator believes the
 * instance is sealed. They parse strictly instead, and this suite exists to
 * stop them drifting back.
 */

const baseEnv = {
  DATABASE_URL: 'postgresql://user:pass@localhost:5432/test',
  BETTER_AUTH_SECRET: 'a'.repeat(32),
  BETTER_AUTH_URL: 'https://app.example.com',
  S3_ENDPOINT: 'https://s3.example.com',
  S3_ACCESS_KEY: 'test-key',
  S3_SECRET_KEY: 'test-secret',
  S3_BUCKET: 'test-bucket',
}

const parse = (extra: Record<string, unknown>) => envSchema.safeParse({ ...baseEnv, ...extra })

/** [flag, fail-safe default when unset] */
const FLAGS = [
  ['LEGAL_ACCEPTANCE_REQUIRED', true],
  ['OFFLINE_MODE', false],
] as const

describe.each(FLAGS)('%s', (flag, safeDefault) => {
  it(`defaults to ${safeDefault} when unset`, () => {
    const result = parse({})

    expect(result.success).toBe(true)
    expect(result.success && result.data[flag]).toBe(safeDefault)
  })

  it(`falls back to ${safeDefault} on an empty string`, () => {
    // Railway and some platforms set variables to "" rather than unsetting them.
    expect(parse({ [flag]: '' }).success && parse({ [flag]: '' }).data?.[flag]).toBe(safeDefault)
  })

  it('accepts the two literal values, and tolerates surrounding whitespace', () => {
    expect(parse({ [flag]: 'true' }).success && parse({ [flag]: 'true' }).data?.[flag]).toBe(true)
    expect(parse({ [flag]: 'false' }).success && parse({ [flag]: 'false' }).data?.[flag]).toBe(false)
    expect(parse({ [flag]: ' false ' }).success && parse({ [flag]: ' false ' }).data?.[flag]).toBe(false)
  })

  // The whole point: an operator who writes any of these believes they set the
  // flag. Reading them as "not true" would hand them a posture they cannot see
  // is wrong, so the instance must refuse to boot instead.
  it.each(['TRUE', 'True', 'FALSE', '1', '0', 'yes', 'no', 'on', 'off', 'enabled'])(
    'rejects %s rather than silently reading it as false',
    (value) => {
      const result = parse({ [flag]: value })

      expect(result.success).toBe(false)
      expect(result.success === false && result.error.issues.some(i => i.path[0] === flag)).toBe(true)
    },
  )

  it('names the variable in the error so the operator can find it', () => {
    const result = parse({ [flag]: 'YES' })

    expect(result.success).toBe(false)
    expect(result.success === false && result.error.issues.find(i => i.path[0] === flag)?.message)
      .toContain(flag)
  })
})
