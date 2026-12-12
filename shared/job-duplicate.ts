/**
 * ─────────────────────────────────────────────
 * Duplicating a job — the pure parts
 * ─────────────────────────────────────────────
 *
 * A repeat hire (the same shop assistant every summer, the same nurse
 * vacancy every quarter) should start from the last posting, not from a blank
 * wizard. This module decides *what* carries over and what does not; the
 * endpoint under /api/jobs/:id/duplicate does the inserting.
 *
 * Kept free of database imports so the rules can be unit-tested.
 */

/** The columns a duplicate copies verbatim from its source. */
export const DUPLICATED_JOB_FIELDS = [
  'title',
  'description',
  'location',
  'type',
  'salaryMin',
  'salaryMax',
  'salaryCurrency',
  'salaryUnit',
  'salaryNegotiable',
  'remoteStatus',
  'experienceLevel',
  'locationCity',
  'locationRegion',
  'locationCountry',
  'locationPostalCode',
  'department',
  'openings',
  'positionPercentage',
  'visibility',
  'distributeToBoards',
  'phoneRequirement',
  'resumeRequirement',
  'requireCoverLetter',
  'pageDesign',
  'heroAssetId',
  'heroPosition',
  'autoScoreOnApply',
  'analysisContext',
] as const

export type DuplicatedJobField = typeof DUPLICATED_JOB_FIELDS[number]

/**
 * What the copy starts life as.
 *
 * Everything about the *role* carries over; everything about the *posting's
 * lifecycle* is reset. A deadline and a start date belong to the previous
 * round of hiring and would be stale or already past, so they are cleared
 * rather than copied — the recruiter sets the new ones on the way to
 * publishing. The copy is always a draft: duplicating must never put a role
 * live, and a draft does not count against the active-role cap.
 */
export function duplicateJobValues<T extends Record<DuplicatedJobField, unknown>>(source: T): Pick<T, DuplicatedJobField> & {
  status: 'draft'
  validThrough: null
  startDate: null
  isTest: false
  hasCustomPipeline: false
  publishedAt: null
  lastIncludedInFeedAt: null
  shareCopy: null
} {
  const copied = Object.fromEntries(
    DUPLICATED_JOB_FIELDS.map(field => [field, source[field]]),
  ) as Pick<T, DuplicatedJobField>
  return {
    ...copied,
    status: 'draft',
    validThrough: null,
    startDate: null,
    isTest: false,
    hasCustomPipeline: false,
    publishedAt: null,
    lastIncludedInFeedAt: null,
    shareCopy: null,
  }
}

export interface DuplicableRule<C extends { questionId: string }> {
  name: string
  matchType: 'all' | 'any'
  action: string
  enabled: boolean
  conditions: C[]
}

export interface RuleRemapResult<R> {
  rules: R[]
  /** Rules left behind because a condition pointed at a question that no longer exists. */
  droppedForMissingQuestion: number
  /** Rules left behind because their target stage is not in the copy's pipeline. */
  droppedForMissingStage: number
}

/**
 * Re-points copied rules at the copied questions.
 *
 * Conditions reference questions by id, and the copy's questions have new ids,
 * so every condition is rewritten through `questionIdMap`. A rule with a
 * condition on a question that was deleted from the source (the reference is
 * not enforced by a foreign key) is dropped rather than copied dangling. A
 * rule whose action stage is not one the copy can use — the source ran its own
 * pipeline and the copy runs the shared one — is dropped too; the counts let
 * the caller say so rather than lose them silently.
 */
export function remapDuplicatedRules<C extends { questionId: string }, R extends DuplicableRule<C>>(
  rules: R[],
  questionIdMap: ReadonlyMap<string, string>,
  availableStageKeys: ReadonlySet<string>,
): RuleRemapResult<R> {
  const remapped: R[] = []
  let droppedForMissingQuestion = 0
  let droppedForMissingStage = 0

  for (const rule of rules) {
    if (!availableStageKeys.has(rule.action)) {
      droppedForMissingStage++
      continue
    }
    if (rule.conditions.some(condition => !questionIdMap.has(condition.questionId))) {
      droppedForMissingQuestion++
      continue
    }
    remapped.push({
      ...rule,
      conditions: rule.conditions.map(condition => ({
        ...condition,
        questionId: questionIdMap.get(condition.questionId)!,
      })),
    })
  }

  return { rules: remapped, droppedForMissingQuestion, droppedForMissingStage }
}
