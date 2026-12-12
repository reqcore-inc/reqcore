import { describe, expect, it } from 'vitest'
import {
  ruleProtectedTraitWarnings,
  summarizeRuleWarnings,
  type RuleQuestionText,
} from '../../shared/rule-compliance'
import type { RuleCondition } from '../../shared/application-rules'

const QUESTIONS: RuleQuestionText[] = [
  { id: 'q-age', label: 'Hva er fødselsdatoen din?' },
  { id: 'q-kids', label: 'Har du barn?' },
  { id: 'q-cert', label: 'Har du fagbrev som elektriker?' },
  { id: 'q-help', label: 'Når kan du starte?', description: 'Oppgi om du er gravid.' },
]

const REJECTING = new Set(['rejected', 'not_proceeding'])

function rule(overrides: Partial<{
  name: string
  action: string
  enabled: boolean
  conditions: RuleCondition[]
}> = {}) {
  return {
    name: 'Rule',
    action: 'rejected',
    enabled: true,
    conditions: [{ questionId: 'q-age', operator: 'is_answered' as const }],
    ...overrides,
  }
}

describe('ruleProtectedTraitWarnings', () => {
  it('warns when a rule reads a protected-trait question', () => {
    const warnings = ruleProtectedTraitWarnings([rule()], QUESTIONS, REJECTING)
    expect(warnings).toEqual([{
      ruleName: 'Rule',
      questionId: 'q-age',
      questionLabel: 'Hva er fødselsdatoen din?',
      categories: ['age'],
      rejects: true,
    }])
  })

  it('stays quiet on a job-related question', () => {
    const warnings = ruleProtectedTraitWarnings(
      [rule({ conditions: [{ questionId: 'q-cert', operator: 'is_answered' }] })],
      QUESTIONS,
      REJECTING,
    )
    expect(warnings).toEqual([])
  })

  it('reads the help text too — a trait asked for there counts the same', () => {
    // The label alone ("Når kan du starte?") is a fair scheduling question; the
    // help text is where this one asks about pregnancy.
    const warnings = ruleProtectedTraitWarnings(
      [rule({ conditions: [{ questionId: 'q-help', operator: 'is_answered' }] })],
      QUESTIONS,
      REJECTING,
    )
    expect(warnings[0]?.categories).toEqual(['sexAndGender'])
  })

  it('marks a custom rejection stage as rejecting, not just the built-in one', () => {
    // An org's own "Not proceeding" stage ends the application exactly as the
    // built-in one does; a warning that only knows `rejected` misses it.
    const warnings = ruleProtectedTraitWarnings(
      [rule({ action: 'not_proceeding' })],
      QUESTIONS,
      REJECTING,
    )
    expect(warnings[0]?.rejects).toBe(true)
  })

  it('still warns — more quietly — when the action is not a rejection', () => {
    const warnings = ruleProtectedTraitWarnings(
      [rule({ action: 'interview' })],
      QUESTIONS,
      REJECTING,
    )
    expect(warnings[0]?.rejects).toBe(false)
  })

  it('ignores disabled rules', () => {
    // A disabled rule changes nobody's status. Warning about one teaches the
    // recruiter to dismiss the warning that matters.
    expect(ruleProtectedTraitWarnings([rule({ enabled: false })], QUESTIONS, REJECTING))
      .toEqual([])
  })

  it('warns once per question however many conditions read it', () => {
    const warnings = ruleProtectedTraitWarnings(
      [rule({
        conditions: [
          { questionId: 'q-age', operator: 'date_after', value: '1990-01-01' },
          { questionId: 'q-age', operator: 'date_before', value: '2000-01-01' },
        ],
      })],
      QUESTIONS,
      REJECTING,
    )
    expect(warnings).toHaveLength(1)
  })

  it('warns separately for each protected-trait question in one rule', () => {
    const warnings = ruleProtectedTraitWarnings(
      [rule({
        conditions: [
          { questionId: 'q-age', operator: 'is_answered' },
          { questionId: 'q-kids', operator: 'is_true' },
          { questionId: 'q-cert', operator: 'is_answered' },
        ],
      })],
      QUESTIONS,
      REJECTING,
    )
    expect(warnings.map(w => w.questionId)).toEqual(['q-age', 'q-kids'])
  })

  it('skips a condition whose question was deleted', () => {
    // The builder already flags these; resolving them here would mean reporting
    // a trait for a label that no longer exists.
    expect(ruleProtectedTraitWarnings(
      [rule({ conditions: [{ questionId: 'gone', operator: 'is_answered' }] })],
      QUESTIONS,
      REJECTING,
    )).toEqual([])
  })
})

describe('summarizeRuleWarnings', () => {
  it('counts the rejecting ones separately — that is the number that matters', () => {
    const warnings = ruleProtectedTraitWarnings(
      [
        rule({ name: 'Reject on age' }),
        rule({ name: 'Move on kids', action: 'interview', conditions: [{ questionId: 'q-kids', operator: 'is_true' }] }),
      ],
      QUESTIONS,
      REJECTING,
    )
    expect(summarizeRuleWarnings(warnings)).toEqual({
      total: 2,
      rejecting: 1,
      categories: ['age', 'familyAndCaregiving'],
    })
  })

  it('is empty for a clean rule set', () => {
    expect(summarizeRuleWarnings([])).toEqual({ total: 0, rejecting: 0, categories: [] })
  })
})
