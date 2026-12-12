/**
 * Links that are credentials (an applicant's manage link, talent-bank,
 * referral and invite links) must never reach logs or analytics.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { redactCredentialPath, redactCredentialUrl } from '../../shared/credential-paths'
import { generateApplicationManageToken } from '../../server/utils/application-manage-token'
import { redactRequestPath } from '../../server/utils/logger'

const read = (path: string) => readFileSync(resolve(__dirname, '../..', path), 'utf8')
const token = encodeURIComponent(generateApplicationManageToken('3f2b8e9a-1c4d-4e5f-8a6b-7c8d9e0f1a2b', 'secret'))

describe('redactCredentialPath', () => {
  it.each([
    [`/application/${token}`, '/application/[redacted]'],
    [`/nb/application/${token}`, '/nb/application/[redacted]'],
    [`/talent-bank/${token}`, '/talent-bank/[redacted]'],
    ['/refer/abc.def', '/refer/[redacted]'],
    ['/join/abc123', '/join/[redacted]'],
    [`/api/public/applications/${token}`, '/api/public/applications/[redacted]'],
    [`/api/public/talent-bank/${token}`, '/api/public/talent-bank/[redacted]'],
    ['/api/invite-links/info/xyz', '/api/invite-links/info/[redacted]'],
  ])('redacts %s', (path, expected) => {
    expect(redactCredentialPath(path)).toBe(expected)
    expect(redactCredentialPath(path)).not.toContain('eyJ')
  })

  it.each(['/application', '/jobs/product-designer/apply', '/dashboard/applications/3f2b8e9a-1c4d-4e5f-8a6b-7c8d9e0f1a2b'])(
    'leaves %s alone',
    path => expect(redactCredentialPath(path)).toBe(path),
  )

  it('redacts full URLs and keeps the host', () => {
    expect(redactCredentialUrl(`https://app.reqcore.com/application/${token}`)).toBe('https://app.reqcore.com/application/[redacted]')
  })
})

describe('where the redaction is applied', () => {
  it('server logs no longer carry a manage token', () => {
    // The old backstop only caught long hex segments; this token is base64.hex.
    expect(redactRequestPath(`/api/public/applications/${token}`)).toBe('/api/public/applications/[redacted]')
  })

  it('PostHog redacts in before_send, where the automatic URL properties exist', () => {
    const src = read('app/plugins/posthog-identity.client.ts')
    expect(src).toContain('before_send:')
    expect(src).toContain("'$pathname'")
    expect(src).toContain('redactCredentialUrl(value)')
  })

  it('the manage page sends no referrer, and its API is never cached', () => {
    expect(read('app/pages/application/[token].vue')).toContain("{ name: 'referrer', content: 'no-referrer' }")
    expect(read('server/api/public/applications/[token].get.ts')).toContain("'Cache-Control', 'no-store'")
    expect(read('server/api/public/applications/[token].post.ts')).toContain("'Cache-Control', 'no-store'")
  })

  it('a save refuses an application hired or rejected while it was in flight', () => {
    const src = read('server/api/public/applications/[token].post.ts')
    expect(src).toContain('notInArray(application.status, decidedStageKeys)')
    expect(src).toContain('if (touched.length === 0)')
  })

  it('the per-address link limiter cannot grow without bound', () => {
    expect(read('server/utils/application-manage.ts')).toContain('MAX_TRACKED_EMAILS')
  })
})
