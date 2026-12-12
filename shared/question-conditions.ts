/**
 * ─────────────────────────────────────────────
 * Conditional (branching) questions
 * ─────────────────────────────────────────────
 *
 * A question can be shown only when an earlier answer calls for it: "Describe
 * your partner organisation" only after "Are you applying with a partner?" was
 * answered Yes; the budget breakdown only for the large-grant tier. Grant
 * programmes ask for this first because one long form for every applicant is
 * what makes small community groups give up half way.
 *
 * The rule is deliberately small: one trigger question, and the set of its
 * answers that reveal the question. The trigger must be a single select, a
 * multi select or a checkbox, because those are the only answers that can be
 * compared without guessing what free text "means".
 *
 * Imported by both sides. The form uses `visibleQuestionIds` to decide what to
 * render and what to validate; the apply and manage endpoints use the very same
 * function so a hidden required question can never block a submission, and an
 * answer to a hidden question is never stored (it would otherwise show up in
 * the dashboard, in exports and in AI screening as something the applicant was
 * actually asked).
 */

/** The answer types a condition can read. */
export const CONDITION_TRIGGER_TYPES = ['single_select', 'multi_select', 'checkbox'] as const

/** Stand-in "option" for a ticked checkbox, since a checkbox has no options. */
export const CHECKBOX_CHECKED = '__checked__'
/** Stand-in "option" for an unticked checkbox. */
export const CHECKBOX_UNCHECKED = '__unchecked__'

/** Show this question only when `questionId` was answered with one of `values`. */
export type QuestionCondition = {
  questionId: string
  values: string[]
}

export type ConditionalQuestion = {
  id: string
  type: string
  showIf?: QuestionCondition | null
}

export type ConditionAnswer = string | string[] | number | boolean | null | undefined

export function isConditionTriggerType(type: string | null | undefined): boolean {
  return (CONDITION_TRIGGER_TYPES as readonly string[]).includes(type ?? '')
}

/** Whether one answer satisfies one condition, given the trigger's type. */
export function answerMatchesCondition(
  triggerType: string,
  answer: ConditionAnswer,
  condition: QuestionCondition,
): boolean {
  const wanted = new Set(condition.values)
  if (triggerType === 'checkbox') {
    return wanted.has(answer === true ? CHECKBOX_CHECKED : CHECKBOX_UNCHECKED)
  }
  if (Array.isArray(answer)) return answer.some(value => wanted.has(value))
  if (typeof answer === 'string') return wanted.has(answer)
  return false
}

/**
 * The ids of the questions an applicant should see, given what they answered.
 *
 * A question whose trigger is itself hidden is hidden too: "partner budget"
 * hangs off "partner name", which hangs off "applying with a partner?", and
 * unticking the first must collapse the whole branch.
 *
 * Fails open: a condition that points at a question that no longer exists, at
 * a type that cannot be a trigger, or that loops back on itself shows the
 * question. Asking one question too many is recoverable; silently skipping a
 * required one is not.
 */
export function visibleQuestionIds(
  questions: readonly ConditionalQuestion[],
  answers: Readonly<Record<string, ConditionAnswer>>,
): Set<string> {
  const byId = new Map(questions.map(q => [q.id, q]))
  const memo = new Map<string, boolean>()

  function visible(id: string, path: Set<string>): boolean {
    const cached = memo.get(id)
    if (cached !== undefined) return cached
    const question = byId.get(id)
    if (!question) return true

    const condition = question.showIf
    let result = true
    if (condition && condition.values.length > 0) {
      const trigger = byId.get(condition.questionId)
      if (trigger && isConditionTriggerType(trigger.type) && !path.has(trigger.id)) {
        path.add(id)
        result = visible(trigger.id, path)
          && answerMatchesCondition(trigger.type, answers[trigger.id], condition)
        path.delete(id)
      }
    }
    memo.set(id, result)
    return result
  }

  const out = new Set<string>()
  for (const q of questions) {
    if (visible(q.id, new Set())) out.add(q.id)
  }
  return out
}

/**
 * Whether making `questionId` depend on `triggerId` would close a loop
 * (A shows when B, B shows when A). Checked when a condition is saved.
 */
export function conditionCreatesCycle(
  questions: readonly ConditionalQuestion[],
  questionId: string,
  triggerId: string,
): boolean {
  if (questionId === triggerId) return true
  const byId = new Map(questions.map(q => [q.id, q]))
  const seen = new Set<string>()
  let current: string | undefined = triggerId
  while (current && !seen.has(current)) {
    if (current === questionId) return true
    seen.add(current)
    current = byId.get(current)?.showIf?.questionId
  }
  return false
}

/**
 * The answer labels a recruiter can pick for a trigger: its options, or
 * ticked / not ticked for a checkbox. Values are what is stored on the rule.
 */
export function conditionValueChoices(
  trigger: { type: string; options?: string[] | null },
): { value: string; isCheckbox: boolean }[] {
  if (trigger.type === 'checkbox') {
    return [
      { value: CHECKBOX_CHECKED, isCheckbox: true },
      { value: CHECKBOX_UNCHECKED, isCheckbox: true },
    ]
  }
  return (trigger.options ?? []).map(value => ({ value, isCheckbox: false }))
}

/**
 * Drop conditions that can no longer be met after the form was edited: the
 * trigger was removed, stopped being a choice / checkbox question, or lost
 * the options the rule waited for. Used by the builder on every edit so the
 * draft never holds a rule the server would refuse or prune on save.
 */
export function pruneStaleConditions<Q extends ConditionalQuestion & { options?: string[] | null }>(
  questions: readonly Q[],
): Q[] {
  const byId = new Map(questions.map(q => [q.id, q]))
  return questions.map((q) => {
    if (!q.showIf) return q
    const trigger = byId.get(q.showIf.questionId)
    if (!trigger || trigger.id === q.id || !isConditionTriggerType(trigger.type)) return { ...q, showIf: null }
    const allowed = new Set(conditionValueChoices(trigger).map(choice => choice.value))
    const values = q.showIf.values.filter(value => allowed.has(value))
    if (values.length === q.showIf.values.length) return q
    return { ...q, showIf: values.length ? { questionId: trigger.id, values } : null }
  })
}
