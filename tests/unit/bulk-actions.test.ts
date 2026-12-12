import { describe, it, expect } from 'vitest'
import {
  BULK_EMAIL_MAX_RECIPIENTS,
  BULK_STAGE_MOVE_MAX,
  bulkEmailVariablesFor,
  countSkipsByReason,
  idsBetween,
  isBatchStoppingReason,
  renderBulkEmailTemplate,
  type BulkSkip,
} from '~~/shared/bulk-actions'

describe('idsBetween', () => {
  const rows = ['a', 'b', 'c', 'd', 'e']

  it('returns the inclusive range between two rows', () => {
    expect(idsBetween(rows, 'b', 'd')).toEqual(['b', 'c', 'd'])
  })

  it('is direction-agnostic — shift-clicking upwards selects the same run', () => {
    expect(idsBetween(rows, 'd', 'b')).toEqual(['b', 'c', 'd'])
  })

  it('returns the single row when anchor and target are the same', () => {
    expect(idsBetween(rows, 'c', 'c')).toEqual(['c'])
  })

  it('falls back to the target when the anchor has been filtered away', () => {
    expect(idsBetween(rows, 'zz', 'c')).toEqual(['c'])
  })

  it('selects nothing when the target itself is gone', () => {
    expect(idsBetween(rows, 'a', 'zz')).toEqual([])
  })
})

describe('countSkipsByReason', () => {
  it('tallies reasons in declaration order and drops empty ones', () => {
    const skipped: BulkSkip[] = [
      { applicationId: '1', reason: 'unchanged' },
      { applicationId: '2', reason: 'not_found' },
      { applicationId: '3', reason: 'unchanged' },
    ]
    expect(countSkipsByReason(skipped)).toEqual([
      { reason: 'not_found', count: 1 },
      { reason: 'unchanged', count: 2 },
    ])
  })

  it('reports nothing for an empty batch', () => {
    expect(countSkipsByReason([])).toEqual([])
  })
})

describe('isBatchStoppingReason', () => {
  it('treats org-wide ceilings as stopping the batch', () => {
    expect(isBatchStoppingReason('plan_limit')).toBe(true)
    expect(isBatchStoppingReason('rate_limited')).toBe(true)
  })

  it('lets a per-recipient problem continue the batch', () => {
    expect(isBatchStoppingReason('send_failed')).toBe(false)
    expect(isBatchStoppingReason('no_email')).toBe(false)
    expect(isBatchStoppingReason('not_found')).toBe(false)
  })
})

describe('renderBulkEmailTemplate', () => {
  const variables = bulkEmailVariablesFor({
    candidateFirstName: 'Ada',
    candidateLastName: 'Lovelace',
    jobTitle: 'Backend Engineer',
    organizationName: 'Reqcore',
  })

  it('fills in every known placeholder', () => {
    expect(renderBulkEmailTemplate(
      'Hi {{candidateFirstName}}, about {{jobTitle}} at {{organizationName}}',
      variables,
    )).toBe('Hi Ada, about Backend Engineer at Reqcore')
  })

  it('builds the full name from its parts', () => {
    expect(renderBulkEmailTemplate('{{candidateName}}', variables)).toBe('Ada Lovelace')
  })

  it('leaves an unknown placeholder verbatim rather than emptying it', () => {
    expect(renderBulkEmailTemplate('Salary: {{salary}}', variables)).toBe('Salary: {{salary}}')
  })

  it('replaces every occurrence', () => {
    expect(renderBulkEmailTemplate('{{candidateFirstName}} {{candidateFirstName}}', variables))
      .toBe('Ada Ada')
  })

  it('does not treat a candidate-supplied value as a template', () => {
    const injected = bulkEmailVariablesFor({
      candidateFirstName: '{{organizationName}}',
      candidateLastName: '',
      jobTitle: 'Backend Engineer',
      organizationName: 'Reqcore',
    })
    expect(renderBulkEmailTemplate('Hi {{candidateFirstName}}', injected)).toBe('Hi {{organizationName}}')
  })

  it('trims a missing last name out of the full name', () => {
    const single = bulkEmailVariablesFor({
      candidateFirstName: 'Prince',
      candidateLastName: '',
      jobTitle: 'Vocalist',
      organizationName: 'Reqcore',
    })
    expect(renderBulkEmailTemplate('{{candidateName}}', single)).toBe('Prince')
  })
})

describe('batch caps', () => {
  it('keeps email batches well inside the hourly outbound abuse cap', async () => {
    const { OUTBOUND_LIMITS } = await import('~~/shared/abuse-limits')
    expect(BULK_EMAIL_MAX_RECIPIENTS).toBeLessThan(OUTBOUND_LIMITS.outboundMessagesPerHour)
  })

  it('covers a full page of the applications table in one move', () => {
    // The table's largest page size — a stage move must never need two passes
    // over one page of results.
    expect(BULK_STAGE_MOVE_MAX).toBeGreaterThanOrEqual(100)
  })
})
