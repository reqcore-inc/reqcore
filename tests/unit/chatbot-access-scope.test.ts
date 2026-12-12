import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * The assistant must not be a way around the row-level access layer.
 *
 * `requireChatbotAccess` only asks for `job:read`, `candidate:read`,
 * `application:read` and `document:read` — a set `interviewer` and
 * `hiringManager` both hold, and both of those roles are scoped by design
 * (shared/access.ts). An organization-scoped conversation is therefore not an
 * org-wide read: every tool that touches ATS rows has to compose the member's
 * `AccessContext` into its query, exactly as the REST list routes do
 * (tests/unit/route-access-guard.test.ts covers those).
 *
 * This is the source-level twin of that guard: it fails the build when a tool
 * is added — or an existing one is edited back — to filter on `organizationId`
 * alone.
 */

const source = readFileSync(join(process.cwd(), 'server/utils/ai/chatTools.ts'), 'utf8')

/** Tools that read organization data and so must be scoped. */
const DATA_TOOLS = [
  'list_pipeline_stages',
  'list_jobs',
  'get_job',
  'list_applications',
  'search_candidates',
  'get_candidate',
  'read_resume',
  'get_application_scores',
]

/** Tools that only echo back what the user attached to the current message. */
const ATTACHMENT_TOOLS = ['list_attachments', 'read_attachment']

const SCOPE_PATTERNS = [
  /jobScopeCondition\(/,
  /jobScopeFilter\(/,
  /applicationScopeCondition\(/,
  /candidateScopeCondition\(/,
  /visibleJobIdsSubquery\(/,
  // Itself built from candidateScopeCondition — asserted separately below.
  /visibleCandidateIds\b/,
]

/** The body of one `<name>: tool({ … })` entry, up to the next tool. */
function toolBlock(name: string): string {
  const start = source.indexOf(`    ${name}: tool({`)
  expect(start, `tool ${name} not found in chatTools.ts`).toBeGreaterThan(-1)
  const rest = source.slice(start + 1)
  const next = rest.search(/\n {4}[a-z_]+: tool\(\{/)
  return next === -1 ? rest : rest.slice(0, next)
}

describe('chatbot tools honour the row-level access layer', () => {
  it('carries the AccessContext rather than just an org id', () => {
    expect(source).toMatch(/export interface ChatbotToolContext[\s\S]*?access: AccessContext/)
  })

  it('narrows reachable candidates with candidateScopeCondition', () => {
    expect(source).toMatch(
      /const visibleCandidateIds = [\s\S]{0,400}?candidateScopeCondition\(ctx\.access\)/,
    )
  })

  it('narrows the job filter with jobScopeCondition', () => {
    expect(source).toMatch(/function jobScopeFilter\([\s\S]{0,400}?jobScopeCondition\(ctx\.access\)/)
  })

  it('never leaves an organizationId-only candidate query behind', () => {
    // The one place candidates are looked up without candidateScopeCondition is
    // `visibleCandidateIds` itself, which *is* the scope.
    const lookups = source.match(/db\.query\.candidate\.find\w+\(\{[\s\S]*?\}\)/g) ?? []
    expect(lookups.length).toBeGreaterThan(0)
    for (const lookup of lookups) {
      expect(lookup, `a candidate lookup skips candidateScopeCondition:\n${lookup}`)
        .toMatch(/candidateScopeCondition\(ctx\.access\)/)
    }
  })

  it('gates the pipeline a job-scoped conversation exposes', () => {
    // `view` on a job is not the whole pipeline: a panel-only interviewer
    // reaches only the applications they interview for.
    expect(toolBlock('list_applications')).toMatch(/applicationScopeCondition\(ctx\.access\)/)
  })

  it('gates parsed CV text behind access to the document\'s candidate', () => {
    expect(toolBlock('read_resume')).toMatch(/visibleCandidateIds/)
  })

  for (const name of DATA_TOOLS) {
    it(`${name} composes an access condition`, () => {
      const block = toolBlock(name)
      expect(
        SCOPE_PATTERNS.some(p => p.test(block)),
        `${name} reads organization data but never composes the member's AccessContext. `
        + 'Filtering on organizationId alone lets an interviewer read the whole org.',
      ).toBe(true)
    })
  }

  for (const name of ATTACHMENT_TOOLS) {
    it(`${name} reads no database rows`, () => {
      expect(toolBlock(name)).not.toMatch(/\bdb\./)
    })
  }

  it('every tool defined in the file is classified above', () => {
    const defined = [...source.matchAll(/\n {4}([a-z_]+): tool\(\{/g)].map(m => m[1])
    expect(defined.sort()).toEqual([...DATA_TOOLS, ...ATTACHMENT_TOOLS].sort())
  })
})
