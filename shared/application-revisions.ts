/**
 * The living application: an applicant can come back and change what they
 * sent, and every change is kept so the recruiter can see what moved.
 *
 * Shared by the server (which computes and stores the changes) and the
 * dashboard (which renders them), so both agree on one shape.
 */

import { isRankingType } from './ranking'

export type AnswerValue = string | string[] | number | boolean

/** Applicant-editable fields outside the custom questions. */
export const REVISION_FIELDS = ['firstName', 'lastName', 'phone', 'coverLetterText'] as const
export type RevisionField = typeof REVISION_FIELDS[number]

/** Fields that identify the person — masked while anonymous screening applies. */
export const IDENTIFYING_REVISION_FIELDS: readonly RevisionField[] = ['firstName', 'lastName', 'phone']

export type ApplicationRevisionChange =
  | { kind: 'field', field: RevisionField, before: string | null, after: string | null }
  | {
    kind: 'answer'
    questionId: string
    /** The question's label when the change was made; later relabels do not rewrite history. */
    label: string
    type: string
    before: AnswerValue | null
    after: AnswerValue | null
  }
  | {
    kind: 'resume'
    beforeDocumentId: string | null
    beforeFilename: string | null
    afterDocumentId: string
    afterFilename: string
  }

/** A blank answer is no answer: `''`, `[]`, whitespace and null all compare equal. */
function normalize(value: AnswerValue | null | undefined): AnswerValue | null {
  if (value === null || value === undefined) return null
  if (typeof value === 'string') {
    const trimmed = value.trim()
    return trimmed === '' ? null : trimmed
  }
  if (Array.isArray(value)) {
    const items = value.map(v => String(v).trim()).filter(Boolean)
    return items.length === 0 ? null : items
  }
  return value
}

function sameValue(a: AnswerValue | null, b: AnswerValue | null, ordered = false): boolean {
  if (Array.isArray(a) && Array.isArray(b)) {
    // Order of a multi-select does not carry meaning; order of a ranking is
    // the answer, so a reordered ranking is a change.
    if (ordered) return a.length === b.length && a.every((v, i) => v === b[i])
    return a.length === b.length && [...a].sort().join('\u0000') === [...b].sort().join('\u0000')
  }
  return a === b
}

export interface RevisionSnapshot {
  fields: Partial<Record<RevisionField, string | null>>
  /** questionId → answer */
  answers: Record<string, AnswerValue | null>
}

/**
 * What changed between two snapshots, in a stable order: fields first (in
 * REVISION_FIELDS order), then answers in the order of `questions`.
 * A field or answer missing from `after` is treated as unchanged, so a partial
 * update never records a deletion it did not make.
 */
export function diffApplicationSnapshot(
  before: RevisionSnapshot,
  after: RevisionSnapshot,
  questions: readonly { id: string, label: string, type: string }[],
): ApplicationRevisionChange[] {
  const changes: ApplicationRevisionChange[] = []

  for (const field of REVISION_FIELDS) {
    if (!(field in after.fields)) continue
    const b = normalize(before.fields[field]) as string | null
    const a = normalize(after.fields[field]) as string | null
    if (!sameValue(b, a)) changes.push({ kind: 'field', field, before: b, after: a })
  }

  for (const q of questions) {
    if (!(q.id in after.answers)) continue
    const b = normalize(before.answers[q.id])
    const a = normalize(after.answers[q.id])
    if (!sameValue(b, a, isRankingType(q.type))) {
      changes.push({ kind: 'answer', questionId: q.id, label: q.label, type: q.type, before: b, after: a })
    }
  }

  return changes
}

/**
 * Hide what would identify the applicant while their application is still
 * under anonymous screening: name and phone changes keep their row (so the
 * recruiter knows contact details moved) but lose their values, and a
 * replaced résumé loses its filenames, which often carry the person's name.
 */
export function maskRevisionChanges(changes: readonly ApplicationRevisionChange[]): ApplicationRevisionChange[] {
  return changes.map((change) => {
    if (change.kind === 'field' && IDENTIFYING_REVISION_FIELDS.includes(change.field)) {
      return { ...change, before: null, after: null }
    }
    if (change.kind === 'resume') {
      return { ...change, beforeFilename: null, afterFilename: '' }
    }
    return change
  })
}

// ─── When can an applicant still edit? ─────────────────────────────

export type ApplicationEditBlock = 'job_closed' | 'decided' | 'disabled'

/**
 * Editable while the job still takes applications and no decision has been
 * made. Review does not lock it: every change is recorded, so a reviewer always
 * sees what moved after they looked.
 */
export function applicationEditBlock(params: {
  jobAcceptsApplications: boolean
  stageCategory: 'new' | 'in_progress' | 'hired' | 'rejected' | string | null
  /** The organization's living-application setting. Off locks every application. */
  featureEnabled?: boolean
}): ApplicationEditBlock | null {
  if (params.featureEnabled === false) return 'disabled'
  if (params.stageCategory === 'hired' || params.stageCategory === 'rejected') return 'decided'
  if (!params.jobAcceptsApplications) return 'job_closed'
  return null
}

/** Longest withdrawal reason the applicant may leave. */
export const WITHDRAWAL_REASON_MAX = 1000

/**
 * Whether an applicant may withdraw from a stage of this category. Open until
 * a decision: once they are awarded / hired or declined, withdrawing is a
 * conversation with the organization (an award is declined from its own
 * portal), not a button.
 */
export function canApplicantWithdraw(stageCategory: string | null): boolean {
  return stageCategory === 'new' || stageCategory === 'in_progress'
}
