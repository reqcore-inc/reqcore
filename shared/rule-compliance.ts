/**
 * ─────────────────────────────────────────────
 * Automation rules — protected-trait warnings
 * ─────────────────────────────────────────────
 *
 * An automation rule turns an answer into a status change with no human in
 * between. That is what makes a question wired into a rule different from the
 * same question sitting on the form: answering it is no longer just something
 * the employer knows, it is something the software acts on.
 *
 * When the trait is protected, that action is the discrimination itself, and
 * the burden of proof is shared — likestillings- og diskrimineringsloven § 37
 * asks the applicant only for circumstances giving reason to believe, then
 * makes the employer disprove it. A stored rule reading "reject if answer to
 * 'Har du barn?' is yes" is not a circumstance giving reason to believe; it is
 * the decision, in writing, with a timestamp.
 *
 * So this warns rather than blocks — see shared/protected-traits.ts for why the
 * exceptions make blocking wrong — but the server records that it warned. The
 * point of the record is the case where the recruiter proceeds anyway.
 */

import type { ApplicationRuleInput, RuleCondition } from './application-rules'
import { automationSensitivityOf, type ProtectedTraitCategory } from './protected-traits'

/** The question text a rule condition points at. */
export interface RuleQuestionText {
  id: string
  label: string
  description?: string | null
}

export interface RuleProtectedTraitWarning {
  ruleName: string
  questionId: string
  questionLabel: string
  /**
   * Named traits, in dictionary order. Empty when only the broad automation
   * words matched — the warning stays generic rather than naming a trait the
   * question may not actually ask about.
   */
  categories: ProtectedTraitCategory[]
  /** The rule's target stage is one the organization treats as a rejection. */
  rejects: boolean
}

type RuleLike = Pick<ApplicationRuleInput, 'name' | 'action' | 'enabled'> & {
  conditions: readonly RuleCondition[]
}

/**
 * Every (rule, question) pair where an enabled rule reads a question that looks
 * like it asks about a protected trait.
 *
 * Only enabled rules: a disabled rule changes nobody's status, and warning
 * about one trains the recruiter to dismiss the warning that matters. Enabling
 * it runs this again.
 *
 * `rejectingActions` is the set of stage keys the organization categorises as a
 * rejection — passed in rather than assumed, because a custom "Not proceeding"
 * stage rejects an applicant exactly as thoroughly as the built-in one.
 */
export function ruleProtectedTraitWarnings(
  rules: readonly RuleLike[],
  questions: readonly RuleQuestionText[],
  rejectingActions: ReadonlySet<string>,
): RuleProtectedTraitWarning[] {
  const questionsById = new Map(questions.map(q => [q.id, q]))
  const warnings: RuleProtectedTraitWarning[] = []

  for (const rule of rules) {
    if (!rule.enabled) continue

    // One warning per question even when several conditions read it, so a rule
    // with three comparisons on one birth-date field warns once.
    const seen = new Set<string>()

    for (const condition of rule.conditions) {
      if (seen.has(condition.questionId)) continue
      const question = questionsById.get(condition.questionId)
      if (!question) continue

      const { sensitive, categories } = automationSensitivityOf(
        `${question.label}\n${question.description ?? ''}`,
      )
      if (!sensitive) continue

      seen.add(condition.questionId)
      warnings.push({
        ruleName: rule.name,
        questionId: question.id,
        questionLabel: question.label,
        categories,
        rejects: rejectingActions.has(rule.action),
      })
    }
  }

  return warnings
}

/** Compact shape for the activity log — the record that a warning was shown. */
export function summarizeRuleWarnings(warnings: readonly RuleProtectedTraitWarning[]) {
  return {
    total: warnings.length,
    rejecting: warnings.filter(w => w.rejects).length,
    categories: [...new Set(warnings.flatMap(w => w.categories))].sort(),
  }
}
