import { describe, expect, it } from 'vitest'
import { JOB_VISIBILITIES, JOB_VISIBILITY_LABELS, isJobPubliclyReachable } from '../../shared/job-types'
import { checkFeedEligibility } from '../../server/utils/jobFeed'
import { createJobSchema, updateJobSchema } from '../../server/utils/schemas/job'

const NOW = new Date('2026-09-05T10:00:00Z')

describe('internal job visibility', () => {
  it('is a third visibility with a label', () => {
    expect(JOB_VISIBILITIES).toContain('internal')
    expect(JOB_VISIBILITY_LABELS.internal).toBeTruthy()
  })

  it('is the only visibility without a public page', () => {
    expect(isJobPubliclyReachable({ visibility: 'public' })).toBe(true)
    expect(isJobPubliclyReachable({ visibility: 'unlisted' })).toBe(true)
    expect(isJobPubliclyReachable({ visibility: 'internal' })).toBe(false)
  })

  it('is accepted by the create and update schemas', () => {
    expect(updateJobSchema.parse({ visibility: 'internal' }).visibility).toBe('internal')
    const created = createJobSchema.safeParse({ title: 'Evergreen designer', visibility: 'internal' })
    expect(created.success ? created.data.visibility : created.error).toBe('internal')
  })

  it('has its own feed ineligibility reason, ahead of the opt-out flag', () => {
    const job = {
      status: 'open',
      isTest: false,
      visibility: 'internal',
      distributeToBoards: false,
      description: 'x'.repeat(400),
      locationCountry: 'NO',
      remoteStatus: null,
      validThrough: null,
    }
    const org = { isDemo: false, ownerEmailVerified: true }
    expect(checkFeedEligibility(job, org, NOW)?.code).toBe('internal')
    expect(checkFeedEligibility({ ...job, visibility: 'unlisted' }, org, NOW)?.code).toBe('unlisted')
  })
})
