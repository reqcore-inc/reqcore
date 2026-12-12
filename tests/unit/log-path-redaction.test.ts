import { describe, it, expect } from 'vitest'

const { redactRequestPath } = await import('../../server/utils/logger')

/**
 * The invite-link token is a bearer credential, valid for up to 30 days and
 * able to carry the `admin` role, and /join/<token> fetches it on every page
 * load. Before this, the API tracking middleware shipped the whole path to
 * PostHog Logs, so anyone with project read access could lift a live token and
 * walk into a customer workspace.
 */
describe('redactRequestPath', () => {
  const TOKEN = 'a'.repeat(64)

  it('strips the token from an invite-link info path', () => {
    expect(redactRequestPath(`/api/invite-links/info/${TOKEN}`))
      .toBe('/api/invite-links/info/[redacted]')
  })

  it('keeps the route shape so logs stay searchable', () => {
    expect(redactRequestPath(`/api/invite-links/info/${TOKEN}`))
      .toContain('/api/invite-links/info/')
  })

  it('redacts token-shaped segments on routes not on the list', () => {
    expect(redactRequestPath(`/api/something/new/${TOKEN}/detail`))
      .toBe('/api/something/new/[redacted]/detail')
  })

  it('leaves hyphenated UUID identifiers alone', () => {
    const uuid = '3f1b2c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d'
    expect(redactRequestPath(`/api/jobs/${uuid}/candidates`))
      .toBe(`/api/jobs/${uuid}/candidates`)
  })

  it('leaves ordinary paths untouched', () => {
    expect(redactRequestPath('/api/applications')).toBe('/api/applications')
  })
})
