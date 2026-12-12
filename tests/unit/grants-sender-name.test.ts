import { afterEach, describe, expect, it, vi } from 'vitest'
import { candidateMessageSenderName } from '../../server/utils/workspace'
import { formatCandidateMessageSender } from '../../server/utils/email'

/** `db.select().from().leftJoin().where().limit()` resolving to `rows`. */
function stubDb(rows: unknown[]) {
  const chain = { from: () => chain, leftJoin: () => chain, where: () => chain, limit: () => Promise.resolve(rows) }
  vi.stubGlobal('db', { select: () => chain })
}

describe('who messages to applicants come from', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('is the organization in a grants workspace, for single and bulk messages alike', async () => {
    stubDb([{ mode: 'grants', orgName: 'The Calyx Institute' }])
    const name = await candidateMessageSenderName('org-1', { name: 'Joachim Kolle', email: 'joachim@example.com' })
    expect(name).toBe('The Calyx Institute')
    expect(formatCandidateMessageSender(name, 'Reqcore <messages@reqcore.com>')).toBe('The Calyx Institute <messages@reqcore.com>')
  })

  it('stays the person in a recruiting workspace', async () => {
    stubDb([{ mode: 'recruiting', orgName: 'Acme' }])
    expect(await candidateMessageSenderName('org-1', { name: 'Kari Nordmann', email: 'kari@acme.no' })).toBe('Kari Nordmann')
  })

  it('falls back to the sender when settings were never saved', async () => {
    stubDb([{ mode: null, orgName: 'Acme' }])
    expect(await candidateMessageSenderName('org-1', { name: null, email: 'kari@acme.no' })).toBe('kari@acme.no')
  })
})
