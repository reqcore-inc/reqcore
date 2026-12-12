import { describe, expect, it } from 'vitest'
import { formatRankingText, isCompleteRanking, moveRankingItem } from '../../shared/ranking'
import { diffApplicationSnapshot } from '../../shared/application-revisions'

const items = ['Salary', 'Remote work', 'Growth']

describe('isCompleteRanking', () => {
  it('accepts every item exactly once, in any order', () => {
    expect(isCompleteRanking(['Growth', 'Salary', 'Remote work'], items)).toBe(true)
  })

  it('rejects skipped items, ties and strangers', () => {
    expect(isCompleteRanking(['Growth', 'Salary'], items)).toBe(false)
    expect(isCompleteRanking(['Growth', 'Growth', 'Salary'], items)).toBe(false)
    expect(isCompleteRanking(['Growth', 'Salary', 'Free lunch'], items)).toBe(false)
    expect(isCompleteRanking('Growth', items)).toBe(false)
    expect(isCompleteRanking(['Growth', 'Salary', 'Remote work'], null)).toBe(false)
  })
})

describe('moveRankingItem', () => {
  it('moves an item and leaves the input untouched', () => {
    expect(moveRankingItem(items, 2, 0)).toEqual(['Growth', 'Salary', 'Remote work'])
    expect(moveRankingItem(items, 0, 1)).toEqual(['Remote work', 'Salary', 'Growth'])
    expect(items).toEqual(['Salary', 'Remote work', 'Growth'])
  })

  it('ignores moves past either end', () => {
    expect(moveRankingItem(items, 0, -1)).toEqual(items)
    expect(moveRankingItem(items, 2, 3)).toEqual(items)
  })
})

describe('formatRankingText', () => {
  it('numbers from 1', () => {
    expect(formatRankingText(['A', 'B'])).toBe('1. A\n2. B')
  })
})

describe('revision diff', () => {
  const questions = [
    { id: 'r', label: 'Priorities', type: 'ranking' },
    { id: 'm', label: 'Skills', type: 'multi_select' },
  ]

  it('records a reordered ranking as a change, with before and after', () => {
    const changes = diffApplicationSnapshot(
      { fields: {}, answers: { r: ['Salary', 'Growth'] } },
      { fields: {}, answers: { r: ['Growth', 'Salary'] } },
      questions,
    )
    expect(changes).toEqual([{
      kind: 'answer', questionId: 'r', label: 'Priorities', type: 'ranking',
      before: ['Salary', 'Growth'], after: ['Growth', 'Salary'],
    }])
  })

  it('still ignores the order of a multi-select', () => {
    const changes = diffApplicationSnapshot(
      { fields: {}, answers: { m: ['a', 'b'] } },
      { fields: {}, answers: { m: ['b', 'a'] } },
      questions,
    )
    expect(changes).toEqual([])
  })
})
