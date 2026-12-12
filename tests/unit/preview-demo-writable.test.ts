/**
 * The seeded demo workspace is editable in Railway PR environments — so a PR
 * can be tested on demo data — and read-only everywhere else.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { getConfiguredDemoSlugs, getWriteGuardedDemoSlugs } from '../../server/utils/demoOrg'

const read = (path: string) => readFileSync(resolve(__dirname, '../..', path), 'utf8')

afterEach(() => vi.unstubAllGlobals())

describe('getWriteGuardedDemoSlugs', () => {
  it('unlocks the demo in a Railway PR environment, with no setup', () => {
    vi.stubGlobal('env', { RAILWAY_ENVIRONMENT_NAME: 'reqcore-pr-339', RAILWAY_GIT_PR_NUMBER: '339' })
    expect(getWriteGuardedDemoSlugs().slugs).toEqual([])
  })

  it('unlocks it even when DEMO_ORG_SLUG was copied from production', () => {
    vi.stubGlobal('env', { RAILWAY_GIT_PR_NUMBER: '339', DEMO_ORG_SLUG: 'reqcore-demo' })
    expect(getWriteGuardedDemoSlugs().slugs).toEqual([])
  })

  it('keeps it locked in production', () => {
    vi.stubGlobal('env', { RAILWAY_ENVIRONMENT_NAME: 'production', DEMO_ORG_SLUG: 'reqcore-demo' })
    expect(getWriteGuardedDemoSlugs().slugs).toEqual(['reqcore-demo'])
  })

  it('keeps it locked off Railway (self-hosted, local)', () => {
    vi.stubGlobal('env', { DEMO_ORG_SLUG: 'reqcore-demo' })
    expect(getWriteGuardedDemoSlugs().slugs).toEqual(['reqcore-demo'])
  })

  it.each(['preview', 'prod-eu', 'pre-release', 'staging-preview', 'reqcore-pr-339'])(
    'keeps it locked in an environment named "%s" without a PR number',
    (name) => {
      vi.stubGlobal('env', { RAILWAY_ENVIRONMENT_NAME: name, DEMO_ORG_SLUG: 'reqcore-demo' })
      expect(getWriteGuardedDemoSlugs().slugs).toContain('reqcore-demo')
    },
  )

  it('leaves the demo identified as the demo for everything else', () => {
    vi.stubGlobal('env', { RAILWAY_ENVIRONMENT_NAME: 'reqcore-pr-339', RAILWAY_GIT_PR_NUMBER: '339' })
    // Analytics tagging, job-feed exclusion and org pinning still see it.
    expect(getConfiguredDemoSlugs().slugs).toEqual(['reqcore-demo'])
  })
})

describe('demo guard wiring', () => {
  it('the write guard reads the PR-aware list', () => {
    expect(read('server/middleware/demo-guard.ts')).toContain('getWriteGuardedDemoSlugs()')
  })

  it('the Norwegian prospect login stays locked by email, PR environment or not', () => {
    expect(read('server/middleware/demo-guard.ts')).toContain('isReadOnlyDemoAccountEmail(session.user.email)')
  })

  it('there is no switch left that could unlock the demo elsewhere', () => {
    for (const file of ['server/utils/env.ts', 'server/utils/demoOrg.ts', 'server/middleware/demo-guard.ts']) {
      expect(read(file), file).not.toContain('PREVIEW_DEMO_WRITABLE')
    }
  })
})
