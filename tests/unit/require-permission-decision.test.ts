import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * Better Auth's `hasPermission` reports a denied permission as
 * `{ error: null, success: false }`. A gate that only looks at `error`
 * lets every role through — which is exactly what happened before this
 * test existed. The decision must be `success === true`, and a throw from
 * Better Auth (no active org, not a member) must read as a denial.
 */
const source = readFileSync(resolve(process.cwd(), 'server/utils/requirePermission.ts'), 'utf8')

describe('requirePermission decides on success, not on the absence of error', () => {
  it('reads the success flag', () => {
    expect(source).toMatch(/result\?\.success === true/)
  })

  it('never treats a missing error as permission', () => {
    expect(source).not.toMatch(/return !error\b/)
    expect(source).not.toMatch(/if \(error\) \{\s*\n\s*throw createError\(\{\s*\n\s*statusCode: 403/)
  })

  it('treats a throw from Better Auth as a denial', () => {
    expect(source).toMatch(/catch \{\s*\n\s*return false/)
  })

  it('routes both the throwing and the boolean gate through one decision', () => {
    expect(source).toMatch(/if \(!\(await holdsPermission\(event, permissions\)\)\)/)
    expect(source).toMatch(/return holdsPermission\(event, permissions\)/)
  })
})
