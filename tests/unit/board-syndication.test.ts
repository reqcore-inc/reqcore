import { afterEach, describe, expect, it, vi } from 'vitest'
import { boardSyndicationBlock, isThrowawayHost } from '../../shared/board-syndication'
import { checkDeploymentEligibility, checkFeedEligibility } from '../../server/utils/jobFeed'

/**
 * A role syndicated from a preview or a laptop is a real listing on Jooble and
 * Adzuna pointing at a URL that stops resolving — and the boards cannot be
 * asked to take it back. These are the signals that stop it happening.
 */

const PRODUCTION = {
  NODE_ENV: 'production',
  BETTER_AUTH_URL: 'https://app.reqcore.com',
  RAILWAY_ENVIRONMENT_NAME: 'production',
  RAILWAY_PUBLIC_DOMAIN: 'app.reqcore.com',
}

describe('board syndication is confined to real deployments', () => {
  it('lets production through', () => {
    expect(boardSyndicationBlock(PRODUCTION)).toBeNull()
    // An unrecognised environment — a self-hosted install — is not a preview.
    expect(boardSyndicationBlock({ NODE_ENV: 'production', BETTER_AUTH_URL: 'https://jobs.example.no' })).toBeNull()
  })

  it('stops a developer machine, however it is being run', () => {
    expect(boardSyndicationBlock({ ...PRODUCTION, NODE_ENV: 'development' })).toBe('development')
    // A production build served locally: NODE_ENV says nothing, the URL does.
    expect(boardSyndicationBlock({
      NODE_ENV: 'production',
      BETTER_AUTH_URL: 'http://localhost:3000',
    })).toBe('localhost')
  })

  it('stops a Railway PR environment by any of the three signals it gives off', () => {
    // The PR number is injected only in preview environments — the most
    // reliable of the three, since a preview may be named after its branch.
    expect(boardSyndicationBlock({ ...PRODUCTION, RAILWAY_GIT_PR_NUMBER: '42' })).toBe('preview')
    expect(boardSyndicationBlock({ ...PRODUCTION, RAILWAY_ENVIRONMENT_NAME: 'pr-42' })).toBe('preview')
    expect(boardSyndicationBlock({
      NODE_ENV: 'production',
      RAILWAY_ENVIRONMENT_NAME: 'feat-career-page',
      RAILWAY_PUBLIC_DOMAIN: 'reqcore-pr-42.up.railway.app',
    })).toBe('preview')
  })

  it('judges a host the same way the browser has to', () => {
    expect(isThrowawayHost('localhost:3000')).toBe('localhost')
    expect(isThrowawayHost('127.0.0.1:3000')).toBe('localhost')
    expect(isThrowawayHost('reqcore-pr-7.up.railway.app')).toBe('preview')
    expect(isThrowawayHost('app.reqcore.com')).toBeNull()
    // Not every '-pr-' is a pull request: a real domain must survive.
    expect(isThrowawayHost('jobs.pr-agency.no')).toBeNull()
  })
})

describe('the feed refuses before it looks at the job', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  const NOW = new Date('2026-09-05T10:00:00Z')
  const org = { isDemo: false, ownerEmailVerified: true }
  const perfectJob = {
    status: 'open',
    isTest: false,
    visibility: 'public',
    distributeToBoards: true,
    description: 'x'.repeat(400),
    locationCountry: 'NO',
    remoteStatus: null,
    validThrough: null,
  }

  it('reports an unfixable reason a recruiter is not asked to act on', () => {
    vi.stubEnv('NODE_ENV', 'development')
    const blocked = checkDeploymentEligibility()
    expect(blocked?.code).toBe('non_production')
    expect(blocked?.fixable).toBe(false)
  })

  it('outranks every job-level reason, so no one is told to fix a listing going nowhere', () => {
    vi.stubEnv('NODE_ENV', 'development')
    expect(checkFeedEligibility(perfectJob, org, NOW)?.code).toBe('non_production')
    // A draft would normally report `not_open`; here the deployment is the answer.
    expect(checkFeedEligibility({ ...perfectJob, status: 'draft' }, org, NOW)?.code).toBe('non_production')
  })

  it('is out of the way once the deployment is a real one', () => {
    vi.stubEnv('NODE_ENV', 'production')
    expect(checkDeploymentEligibility()).toBeNull()
    expect(checkFeedEligibility(perfectJob, org, NOW)).toBeNull()
  })
})
