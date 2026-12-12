import { describe, expect, it } from 'vitest'
import { INVITE_CONTEXT_TYPES, inviteContextCopy, inviteContextLandingPath } from '../../shared/invite-context'

/**
 * Contextual invitations: an org invitation sent from a job, candidate or
 * interview page names that thing in the email and lands the invitee on it.
 * The landing route and the email copy are the two things every surface
 * shares, so they are pinned here.
 */
describe('invite context', () => {
  it('lands the invitee on the thing they were invited to', () => {
    expect(inviteContextLandingPath({ resourceType: 'job', resourceId: 'j1' })).toBe('/dashboard/jobs/j1')
    expect(inviteContextLandingPath({ resourceType: 'candidate', resourceId: 'c1' })).toBe('/dashboard/candidates/c1')
    expect(inviteContextLandingPath({ resourceType: 'interview', resourceId: 'i1' })).toBe('/dashboard/interviews/i1')
  })

  it('has copy for every context type', () => {
    for (const resourceType of INVITE_CONTEXT_TYPES) {
      const copy = inviteContextCopy({ resourceType, inviterName: 'Kari', organizationName: 'Acme', label: 'X' })
      expect(copy.subject).toContain('Kari')
      expect(copy.subject).toContain('Acme')
      expect(copy.sentence).toContain('X')
      expect(copy.cta).not.toBe('')
    }
  })

  it('names the role a candidate applied for when there is one', () => {
    const base = { resourceType: 'candidate' as const, inviterName: 'Kari', organizationName: 'Acme', label: 'Ola Nordmann' }
    expect(inviteContextCopy({ ...base, jobTitle: 'Backend Engineer' }).sentence)
      .toBe('Kari would like your opinion on Ola Nordmann, who applied for Backend Engineer at Acme.')
    expect(inviteContextCopy({ ...base, jobTitle: null }).sentence)
      .toBe('Kari would like your opinion on Ola Nordmann at Acme.')
  })

  it('tells a panellist which interview and when', () => {
    const copy = inviteContextCopy({
      resourceType: 'interview',
      inviterName: 'Kari',
      organizationName: 'Acme',
      label: 'Technical interview',
      jobTitle: 'Backend Engineer',
      when: 'Monday 14 September 2026 at 10:00',
    })
    expect(copy.sentence).toBe('Kari invited you to join the interview "Technical interview" for Backend Engineer on Monday 14 September 2026 at 10:00 at Acme.')
    expect(copy.cta).toBe('Open the interview')
  })

  it('keeps the job invitation about the role', () => {
    const copy = inviteContextCopy({ resourceType: 'job', inviterName: 'Kari', organizationName: 'Acme', label: 'Backend Engineer' })
    expect(copy.subject).toBe('Kari wants your help hiring Backend Engineer at Acme')
    expect(copy.sentence).toBe('Kari invited you to work on the role Backend Engineer at Acme.')
  })
})
