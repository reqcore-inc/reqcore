import { describe, expect, it } from 'vitest'
import {
  assignCriterionKeys,
  compareScorecards,
  scorecardCriterionKey,
  scorecardScaleLabels,
  scorecardSplitThreshold,
  scorecardVisibility,
  scorecardsAreVisible,
  SCORECARD_DEFAULT_SCALE_LABELS,
} from '../../shared/scorecards'
import type { ScorecardCriterionSnapshot, ScorecardLike } from '../../shared/scorecards'

const criteria: ScorecardCriterionSnapshot[] = [
  { key: 'competence', title: 'Role competence', description: null },
  { key: 'communication', title: 'Communication', description: null },
]

function card(over: Partial<ScorecardLike> & Pick<ScorecardLike, 'id' | 'userId'>): ScorecardLike {
  return { status: 'submitted', recommendation: null, ratings: [], ...over }
}

describe('the blind', () => {
  it('hides the panel from someone who still owes a scorecard', () => {
    const visibility = scorecardVisibility({
      viewerScorecard: { status: 'pending' },
      revealedAt: null,
    })
    expect(visibility).toBe('blind')
    expect(scorecardsAreVisible(visibility)).toBe(false)
  })

  it('opens the panel the moment they submit', () => {
    const visibility = scorecardVisibility({
      viewerScorecard: { status: 'submitted' },
      revealedAt: null,
    })
    expect(visibility).toBe('submitted_own')
    expect(scorecardsAreVisible(visibility)).toBe(true)
  })

  it('lets someone who is not on the panel read freely — they have no opinion to bias', () => {
    const visibility = scorecardVisibility({ viewerScorecard: null, revealedAt: null })
    expect(visibility).toBe('not_on_panel')
    expect(scorecardsAreVisible(visibility)).toBe(true)
  })

  it('an explicit reveal overrides an outstanding scorecard', () => {
    const visibility = scorecardVisibility({
      viewerScorecard: { status: 'pending' },
      revealedAt: new Date(),
    })
    expect(visibility).toBe('revealed')
    expect(scorecardsAreVisible(visibility)).toBe(true)
  })
})

describe('comparing a panel', () => {
  it('averages only submitted scorecards and counts the rest as outstanding', () => {
    const result = compareScorecards(criteria, [
      card({ id: '1', userId: 'a', recommendation: 'yes', ratings: [{ criterionKey: 'competence', score: 4 }] }),
      card({ id: '2', userId: 'b', status: 'pending', ratings: [{ criterionKey: 'competence', score: 1 }] }),
    ], 4)

    expect(result.submitted).toBe(1)
    expect(result.pending).toBe(1)
    expect(result.complete).toBe(false)
    // The pending 1 must not drag the average down: a draft is not an opinion.
    expect(result.criteria[0]!.average).toBe(4)
    expect(result.criteria[0]!.scores).toHaveLength(1)
  })

  it('flags a criterion the panel is split on', () => {
    const result = compareScorecards(criteria, [
      card({ id: '1', userId: 'a', ratings: [{ criterionKey: 'competence', score: 4 }] }),
      card({ id: '2', userId: 'b', ratings: [{ criterionKey: 'competence', score: 2 }] }),
    ], 4)

    const competence = result.criteria.find(c => c.key === 'competence')!
    expect(competence.spread).toBe(2)
    expect(competence.split).toBe(true)
    expect(competence.average).toBe(3)
    expect(result.splitCriteria).toEqual(['competence'])
  })

  it('does not flag a one-point difference as a split', () => {
    const result = compareScorecards(criteria, [
      card({ id: '1', userId: 'a', ratings: [{ criterionKey: 'competence', score: 3 }] }),
      card({ id: '2', userId: 'b', ratings: [{ criterionKey: 'competence', score: 4 }] }),
    ], 4)

    expect(result.criteria[0]!.split).toBe(false)
    expect(result.splitCriteria).toEqual([])
  })

  it('treats a null score as not assessed rather than as a zero', () => {
    const result = compareScorecards(criteria, [
      card({ id: '1', userId: 'a', ratings: [{ criterionKey: 'competence', score: null }] }),
      card({ id: '2', userId: 'b', ratings: [{ criterionKey: 'competence', score: 3 }] }),
    ], 4)

    const competence = result.criteria[0]!
    expect(competence.scores).toHaveLength(1)
    expect(competence.average).toBe(3)
  })

  it('reports a criterion nobody assessed as empty, not as a zero average', () => {
    const result = compareScorecards(criteria, [
      card({ id: '1', userId: 'a', ratings: [{ criterionKey: 'competence', score: 3 }] }),
    ], 4)

    const communication = result.criteria.find(c => c.key === 'communication')!
    expect(communication.average).toBeNull()
    expect(communication.spread).toBeNull()
    expect(communication.split).toBe(false)
  })

  it('calls a panel unanimous only when everyone lands on the same side of the line', () => {
    const agreed = compareScorecards(criteria, [
      card({ id: '1', userId: 'a', recommendation: 'yes' }),
      card({ id: '2', userId: 'b', recommendation: 'strong_yes' }),
    ], 4)
    expect(agreed.unanimous).toBe(true)
    expect(agreed.recommendations).toMatchObject({ yes: 1, strong_yes: 1 })

    const divided = compareScorecards(criteria, [
      card({ id: '1', userId: 'a', recommendation: 'yes' }),
      card({ id: '2', userId: 'b', recommendation: 'no' }),
    ], 4)
    expect(divided.unanimous).toBe(false)
  })

  it('is not unanimous when nobody has given a recommendation', () => {
    const result = compareScorecards(criteria, [card({ id: '1', userId: 'a' })], 4)
    expect(result.unanimous).toBe(false)
  })

  it('orders split criteria by how far apart the panel is', () => {
    const result = compareScorecards([
      { key: 'a', title: 'A', description: null },
      { key: 'b', title: 'B', description: null },
    ], [
      card({ id: '1', userId: 'x', ratings: [{ criterionKey: 'a', score: 1 }, { criterionKey: 'b', score: 2 }] }),
      card({ id: '2', userId: 'y', ratings: [{ criterionKey: 'a', score: 4 }, { criterionKey: 'b', score: 4 }] }),
    ], 4)

    expect(result.splitCriteria).toEqual(['a', 'b'])
  })
})

describe('the split threshold scales with the rubric', () => {
  it.each([
    [4, 2],
    [5, 2],
    [10, 4],
  ])('a 1–%i scale splits at %i points apart', (scaleMax, expected) => {
    expect(scorecardSplitThreshold(scaleMax)).toBe(expected)
  })
})

describe('criterion keys', () => {
  it('slugifies Norwegian titles into stable ASCII keys', () => {
    expect(scorecardCriterionKey('Faglig tyngde')).toBe('faglig_tyngde')
    expect(scorecardCriterionKey('Samarbeid og påvirkning')).toBe('samarbeid_og_pavirkning')
    expect(scorecardCriterionKey('Måloppnåelse')).toBe('maloppnaelse')
  })

  it('falls back rather than producing an empty key', () => {
    expect(scorecardCriterionKey('!!!')).toBe('criterion')
  })

  it('keeps two identically named criteria apart', () => {
    const keys = assignCriterionKeys([
      { title: 'Communication' },
      { title: 'Communication' },
    ]).map(c => c.key)
    expect(keys).toEqual(['communication', 'communication_2'])
  })

  it('preserves a key that already exists, so stored ratings survive a rename', () => {
    const [renamed] = assignCriterionKeys([{ key: 'competence', title: 'Role competence, revised' }])
    expect(renamed!.key).toBe('competence')
  })
})

describe('scale labels', () => {
  it('uses the authored labels when there is one per point', () => {
    expect(scorecardScaleLabels(3, ['Low', 'Mid', 'High'])).toEqual(['Low', 'Mid', 'High'])
  })

  it('ignores a partial set rather than showing a half-labelled scale', () => {
    expect(scorecardScaleLabels(4, ['Low', ''])).toEqual(SCORECARD_DEFAULT_SCALE_LABELS)
  })

  it('falls back to bare numbers for an unlabelled non-default scale', () => {
    expect(scorecardScaleLabels(3, null)).toEqual(['1', '2', '3'])
  })
})
