import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { inThisEdition } from '../edition'

/**
 * Every API route that takes a job, application or candidate id must go
 * through the row-level gate (server/utils/requireJobAccess.ts) or scope its
 * query with the access context (server/utils/access.ts). `requirePermission`
 * alone says the role may act; it never says the member reaches *this* row.
 *
 * A route that legitimately needs neither goes in ALLOWLIST with the reason.
 */

const root = process.cwd()

function walk(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) out.push(...walk(full))
    else if (full.endsWith('.ts')) out.push(full)
  }
  return out
}

const ROUTE_DIRS = inThisEdition(['server/api', 'ee/server/api'])

/** Public / provider-authenticated trees: no member session to scope. */
const SKIP_PREFIXES = [
  'server/api/public/',
  'server/api/auth/',
  'server/api/admin/',
  'server/api/webhooks/',
  'ee/server/api/public/',
  'ee/server/api/admin/',
  'ee/server/api/sso/',
]

/** Route file → why it may read a job/application/candidate id without the gate. */
const ALLOWLIST: Record<string, string> = {
  'ee/server/api/referrers/[id].delete.ts':
    'Referral-programme admin (referral:delete is admin-only); reads applicationId only to refuse deleting a referrer with converted referrals.',
}

const ID_PATTERNS = [
  /\bjobId\b/,
  /\bapplicationId\b/,
  /\bcandidateId\b/,
  /\/jobs\/\[id\]/,
  /\/applications\/\[id\]/,
  /\/candidates\/\[id\]/,
  /\/interviews\/\[id\]/,
  /\/interview-booking-requests\/\[id\]/,
]

const GATE_PATTERNS = [
  /requireJobAccess\(/,
  /requireApplicationAccess\(/,
  /requireCandidateAccess\(/,
  /getAccessContext\(/,
  /jobScopeCondition\(/,
  /applicationScopeCondition\(/,
  /candidateScopeCondition\(/,
  /visibleJobIdsSubquery\(/,
  /visibleApplicationIdsSubquery\(/,
]

describe('row-level access guard', () => {
  const files = ROUTE_DIRS.flatMap(dir => walk(join(root, dir)))
    .map(f => relative(root, f))
    .filter(f => !SKIP_PREFIXES.some(p => f.startsWith(p)))

  const scoped = files.filter((file) => {
    const source = readFileSync(join(root, file), 'utf8')
    return ID_PATTERNS.some(p => p.test(file) || p.test(source))
  })

  it('finds the job-scoped routes', () => {
    expect(scoped.length).toBeGreaterThan(40)
  })

  for (const file of scoped) {
    it(`${file} goes through the row-level gate`, () => {
      const source = readFileSync(join(root, file), 'utf8')
      if (ALLOWLIST[file]) return
      expect(
        GATE_PATTERNS.some(p => p.test(source)),
        `${file} reads a job/application/candidate id but never calls requireJobAccess / requireApplicationAccess / requireCandidateAccess or scopes with getAccessContext. Add the gate, or add the file to ALLOWLIST with a reason.`,
      ).toBe(true)
    })
  }

  it('the gates are only defined in one place', () => {
    const helper = readFileSync(join(root, 'server/utils/requireJobAccess.ts'), 'utf8')
    expect(helper).toMatch(/export async function requireJobAccess\(/)
    expect(helper).toMatch(/export async function requireApplicationAccess\(/)
    expect(helper).toMatch(/export async function requireCandidateAccess\(/)
    // 404 for out-of-reach rows so ids do not leak.
    expect(helper).toMatch(/statusCode: 404/)
  })
})
