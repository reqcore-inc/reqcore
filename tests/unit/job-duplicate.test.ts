import { describe, expect, it } from 'vitest'
import { DUPLICATED_JOB_FIELDS, duplicateJobValues, remapDuplicatedRules } from '../../shared/job-duplicate'

function sourceJob() {
  const base = Object.fromEntries(DUPLICATED_JOB_FIELDS.map(field => [field, `${field}-value`]))
  return {
    ...base,
    id: 'job-1',
    slug: 'shop-assistant-abcd1234',
    status: 'open',
    validThrough: new Date('2026-06-30'),
    startDate: '2026-07-01',
    isTest: true,
    hasCustomPipeline: true,
    publishedAt: new Date('2026-05-01'),
    lastIncludedInFeedAt: new Date('2026-05-02'),
    shareCopy: { channels: {}, generatedAt: 'x' },
    createdAt: new Date('2026-04-01'),
  } as any
}

describe('duplicateJobValues', () => {
  it('copies the role and resets the posting lifecycle', () => {
    const values = duplicateJobValues(sourceJob())

    for (const field of DUPLICATED_JOB_FIELDS) {
      expect(values[field]).toBe(`${field}-value`)
    }
    expect(values.status).toBe('draft')
    expect(values.validThrough).toBeNull()
    expect(values.startDate).toBeNull()
    expect(values.isTest).toBe(false)
    expect(values.hasCustomPipeline).toBe(false)
    expect(values.publishedAt).toBeNull()
    expect(values.lastIncludedInFeedAt).toBeNull()
    expect(values.shareCopy).toBeNull()
  })

  it('never carries the identity columns across', () => {
    const values = duplicateJobValues(sourceJob()) as Record<string, unknown>
    expect(values).not.toHaveProperty('id')
    expect(values).not.toHaveProperty('slug')
    expect(values).not.toHaveProperty('createdAt')
  })
})

describe('remapDuplicatedRules', () => {
  const questionIdMap = new Map([['q-old-1', 'q-new-1'], ['q-old-2', 'q-new-2']])
  const stages = new Set(['screening', 'rejected'])

  it('rewrites every condition through the question map', () => {
    const result = remapDuplicatedRules([{
      name: 'Knockout',
      matchType: 'all' as const,
      action: 'rejected',
      enabled: true,
      conditions: [
        { questionId: 'q-old-1', operator: 'is_one_of', value: ['Less than 1 year'] },
        { questionId: 'q-old-2', operator: 'is_unanswered' },
      ],
    }], questionIdMap, stages)

    expect(result.rules).toHaveLength(1)
    expect(result.rules[0]!.conditions.map(c => c.questionId)).toEqual(['q-new-1', 'q-new-2'])
    // The rest of the condition is untouched.
    expect(result.rules[0]!.conditions[0]!.value).toEqual(['Less than 1 year'])
    expect(result.droppedForMissingQuestion).toBe(0)
    expect(result.droppedForMissingStage).toBe(0)
  })

  it('drops a rule that points at a question the source no longer has', () => {
    const result = remapDuplicatedRules([{
      name: 'Dangling',
      matchType: 'any' as const,
      action: 'rejected',
      enabled: true,
      conditions: [{ questionId: 'q-deleted', operator: 'is_answered' }],
    }], questionIdMap, stages)

    expect(result.rules).toHaveLength(0)
    expect(result.droppedForMissingQuestion).toBe(1)
  })

  it('drops a rule whose stage the copy cannot reach', () => {
    // The source ran its own pipeline with a stage the shared one lacks.
    const result = remapDuplicatedRules([{
      name: 'Fast track',
      matchType: 'all' as const,
      action: 'interview-2',
      enabled: true,
      conditions: [{ questionId: 'q-old-1', operator: 'is_answered' }],
    }], questionIdMap, stages)

    expect(result.rules).toHaveLength(0)
    expect(result.droppedForMissingStage).toBe(1)
  })
})
