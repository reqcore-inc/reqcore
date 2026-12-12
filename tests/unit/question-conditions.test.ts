import { describe, it, expect } from 'vitest'
import {
  CHECKBOX_CHECKED, CHECKBOX_UNCHECKED, conditionCreatesCycle, pruneStaleConditions, visibleQuestionIds,
} from '../../shared/question-conditions'
import { canApplicantWithdraw } from '../../shared/application-revisions'

const partner = { id: 'partner', type: 'single_select', options: ['Yes', 'No'], showIf: null }
const partnerName = { id: 'partnerName', type: 'short_text', options: null, showIf: { questionId: 'partner', values: ['Yes'] } }
const tier = { id: 'tier', type: 'multi_select', options: ['Small', 'Large'], showIf: null }
const budget = { id: 'budget', type: 'file_upload', options: null, showIf: { questionId: 'tier', values: ['Large'] } }
const consent = { id: 'consent', type: 'checkbox', options: null, showIf: null }
const why = { id: 'why', type: 'long_text', options: null, showIf: { questionId: 'consent', values: [CHECKBOX_UNCHECKED] } }

describe('visibleQuestionIds', () => {
  it('shows unconditional questions and hides a branch until its answer is given', () => {
    const visible = visibleQuestionIds([partner, partnerName], {})
    expect([...visible]).toEqual(['partner'])
    expect(visibleQuestionIds([partner, partnerName], { partner: 'Yes' }).has('partnerName')).toBe(true)
    expect(visibleQuestionIds([partner, partnerName], { partner: 'No' }).has('partnerName')).toBe(false)
  })

  it('matches any selected option on a multi select', () => {
    expect(visibleQuestionIds([tier, budget], { tier: ['Small', 'Large'] }).has('budget')).toBe(true)
    expect(visibleQuestionIds([tier, budget], { tier: ['Small'] }).has('budget')).toBe(false)
  })

  it('reads a checkbox as ticked / not ticked', () => {
    expect(visibleQuestionIds([consent, why], { consent: false }).has('why')).toBe(true)
    expect(visibleQuestionIds([consent, why], {}).has('why')).toBe(true)
    expect(visibleQuestionIds([consent, why], { consent: true }).has('why')).toBe(false)
  })

  it('collapses a whole branch when the first answer changes', () => {
    const partnerType = { id: 'partnerType', type: 'single_select', options: ['Charity'], showIf: { questionId: 'partner', values: ['Yes'] } }
    const charityNo = { id: 'charityNo', type: 'short_text', options: null, showIf: { questionId: 'partnerType', values: ['Charity'] } }
    const questions = [partner, partnerType, charityNo]
    expect(visibleQuestionIds(questions, { partner: 'Yes', partnerType: 'Charity' }).has('charityNo')).toBe(true)
    // The stale "Charity" answer must not keep the grandchild visible.
    expect(visibleQuestionIds(questions, { partner: 'No', partnerType: 'Charity' }).has('charityNo')).toBe(false)
  })

  it('fails open on a missing trigger, a non-choice trigger, or a loop', () => {
    const orphan = { id: 'orphan', type: 'short_text', showIf: { questionId: 'gone', values: ['x'] } }
    const freeTextTrigger = { id: 'ft', type: 'short_text', showIf: { questionId: 'partnerName', values: ['x'] } }
    const a = { id: 'a', type: 'single_select', showIf: { questionId: 'b', values: ['x'] } }
    const b = { id: 'b', type: 'single_select', showIf: { questionId: 'a', values: ['x'] } }
    const visible = visibleQuestionIds([orphan, partnerName, freeTextTrigger, a, b], {})
    expect(visible.has('orphan')).toBe(true)
    expect(visible.has('ft')).toBe(true)
    expect(visible.has('a') || visible.has('b')).toBe(true)
  })
})

describe('conditionCreatesCycle', () => {
  it('refuses self-reference and loops through other questions', () => {
    expect(conditionCreatesCycle([partner], 'partner', 'partner')).toBe(true)
    const a = { id: 'a', type: 'single_select', showIf: null }
    const b = { id: 'b', type: 'single_select', showIf: { questionId: 'a', values: ['x'] } }
    expect(conditionCreatesCycle([a, b], 'a', 'b')).toBe(true)
    expect(conditionCreatesCycle([a, b], 'b', 'a')).toBe(false)
  })
})

describe('pruneStaleConditions', () => {
  it('drops answers that no longer exist and rules whose trigger is gone or changed type', () => {
    const renamed = { ...tier, options: ['Small', 'Medium'] }
    const [, prunedBudget] = pruneStaleConditions([renamed, budget])
    expect(prunedBudget!.showIf).toBeNull()

    const partial = { ...partnerName, showIf: { questionId: 'partner', values: ['Yes', 'Maybe'] } }
    expect(pruneStaleConditions([partner, partial])[1]!.showIf).toEqual({ questionId: 'partner', values: ['Yes'] })

    expect(pruneStaleConditions([partnerName])[0]!.showIf).toBeNull()
    expect(pruneStaleConditions([{ ...partner, type: 'short_text' }, partnerName])[1]!.showIf).toBeNull()
    expect(pruneStaleConditions([consent, { ...why, showIf: { questionId: 'consent', values: [CHECKBOX_CHECKED] } }])[1]!.showIf)
      .toEqual({ questionId: 'consent', values: [CHECKBOX_CHECKED] })
  })
})

describe('canApplicantWithdraw', () => {
  it('is open until a decision is made', () => {
    expect(canApplicantWithdraw('new')).toBe(true)
    expect(canApplicantWithdraw('in_progress')).toBe(true)
    expect(canApplicantWithdraw('hired')).toBe(false)
    expect(canApplicantWithdraw('rejected')).toBe(false)
    expect(canApplicantWithdraw(null)).toBe(false)
  })
})
