/**
 * ─────────────────────────────────────────────
 * Anonymous first-pass screening — single source of truth
 * ─────────────────────────────────────────────
 *
 * An organization can decide that the first pass over its inbox is blind: while
 * an application is still in a pre-shortlist stage, the identifying fields the
 * research on hiring bias keeps implicating — name, date of birth (age), gender
 * and the initials/photo standing in for a face — are never sent to the browser.
 * The recruiter reads the answers, the CV and the score, and decides on those.
 *
 * Moving the application on (or out) is what reveals the person: the moment a
 * decision has been made, the recruiter needs a name to write to. So the switch
 * is not "reveal this candidate" — there is deliberately no such button — it is
 * the shortlisting itself. That is the property the fairness report leans on:
 * every application that was screened blind can be shown to have been screened
 * blind, because being seen required a recorded stage change.
 *
 * Off by default. An organization has to turn it on (Settings → Pipeline), and
 * the moment it does, the masking applies to applications already in the inbox.
 *
 * ── What "pre-shortlist" means ──
 *
 * The inbox — stages of category `new`. Everything else counts as shortlisted,
 * including `rejected`: a candidate turned down straight out of the inbox has
 * had a decision made about them and has to be written to. Categories, not
 * keys, so an organization that renames or recolours its inbox keeps the
 * behaviour (see shared/pipeline-stages.ts).
 *
 * ── What masking does NOT cover ──
 *
 * Attached CVs and cover letters are passed through untouched — the document
 * itself carries the applicant's name, and redacting a PDF is a different and
 * much larger problem. Blind screening here means the structured fields and the
 * chrome around the documents, not the documents themselves.
 *
 * Imported by both the client and the server so an alias never differs between
 * the row in the list and the header on the detail page.
 */

import type { StageCategory } from './pipeline-stages'

// ─── What counts as pre-shortlist ──────────────────────────────────

/** Stage categories in which a candidate has not been shortlisted yet. */
export const PRE_SHORTLIST_STAGE_CATEGORIES: readonly StageCategory[] = ['new']

export function isPreShortlistCategory(category: StageCategory): boolean {
  return PRE_SHORTLIST_STAGE_CATEGORIES.includes(category)
}

// ─── Choosing where names are revealed ─────────────────────────────

/**
 * A stage as far as the reveal rule cares. `sortStages` order (inbox, in
 * progress, successful, unsuccessful; then display order) is pipeline order.
 */
export interface RevealStageLike {
  key: string
  category: StageCategory
  displayOrder: number
  jobId?: string | null
}

/** Stages an organization may pick as "names are revealed here". */
export function isRevealStageCandidate(stage: Pick<RevealStageLike, 'category' | 'jobId'>): boolean {
  return (stage.category === 'in_progress' || stage.category === 'hired') && !stage.jobId
}

const CATEGORY_ORDER: Record<StageCategory, number> = { new: 0, in_progress: 1, hired: 2, rejected: 3 }

function pipelineOrder<T extends RevealStageLike>(stages: readonly T[]): T[] {
  return [...stages].sort((a, b) =>
    (CATEGORY_ORDER[a.category] - CATEGORY_ORDER[b.category])
    || (a.displayOrder - b.displayOrder)
    || a.key.localeCompare(b.key))
}

/**
 * The stage keys whose applications are masked.
 *
 * Without a chosen reveal stage (`revealStageKey` null) this is the original
 * rule: only the inbox is blind, so a recruiting workspace behaves exactly as
 * before.
 *
 * With one — a grants workspace picking "Shortlisted" or "Awarded" — the
 * review stages in between stay blind too, because that is where reviewers
 * score. Concretely, an application is masked while its stage comes before
 * the reveal stage in pipeline order, and also while it is declined:
 * "reviewers never see who applied" has to hold for the applicants who were
 * turned down as well, or the decline column becomes a list of names. Staff
 * still write to a masked applicant; the server fills in their name and
 * address, so nobody has to read it.
 *
 * A reveal stage that no longer exists (deleted since it was chosen) fails
 * closed: names then appear only at the successful outcome.
 */
export function maskedStageKeys(
  stages: readonly RevealStageLike[],
  revealStageKey: string | null | undefined,
): string[] {
  if (!revealStageKey) return stages.filter(s => isPreShortlistCategory(s.category)).map(s => s.key)

  const ordered = pipelineOrder(stages)
  let revealIndex = ordered.findIndex(s => s.key === revealStageKey && isRevealStageCandidate(s))
  if (revealIndex === -1) revealIndex = ordered.findIndex(s => s.category === 'hired')
  if (revealIndex === -1) revealIndex = ordered.length

  return ordered
    .filter((s, i) => s.category === 'rejected' || i < revealIndex)
    .map(s => s.key)
}

// ─── Aliases ───────────────────────────────────────────────────────

/**
 * Look-alike characters (I/1, O/0) are left out so an alias survives being read
 * out in a calibration meeting — "candidate P4K7Q" has to identify one row
 * without anybody spelling it.
 */
const ALIAS_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
export const ANONYMOUS_ALIAS_LENGTH = 5

/** FNV-1a, 32-bit. Not a security primitive — see {@link anonymousAlias}. */
function fnv1a(input: string): number {
  let hash = 0x811C9DC5
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash
}

/**
 * The short code an anonymized candidate is known by, derived from their
 * candidate id.
 *
 * Deterministic, so the same person is the same alias in the list, on the
 * detail page and in tomorrow's session — a recruiter has to be able to say
 * "the one we liked, P4K7Q" and be understood. Derived rather than stored so
 * enabling the setting does not have to backfill a column, and disabling it
 * leaves nothing behind.
 *
 * The hash is not meant to resist anything: an alias hides who somebody is from
 * a reader, it is not a secret. Knowing the candidate id already means having
 * the candidate.
 */
export function anonymousAlias(candidateId: string): string {
  let hash = fnv1a(candidateId)
  let alias = ''
  for (let i = 0; i < ANONYMOUS_ALIAS_LENGTH; i++) {
    alias += ALIAS_ALPHABET[hash % ALIAS_ALPHABET.length]
    hash = Math.floor(hash / ALIAS_ALPHABET.length)
  }
  return alias
}

/**
 * What goes in a name field in place of the name.
 *
 * `#P4K7Q` rather than "Candidate P4K7Q": this string is written into the
 * `firstName` the API returns, and every surface that renders a candidate name
 * — including ones that know nothing about this feature — will print it as-is,
 * in whatever locale the reader is using. A localized word in there would be
 * the wrong language half the time. Surfaces that do know about the feature
 * render the alias with a translated label next to the badge.
 */
export function anonymousDisplayName(candidateId: string): string {
  return `#${anonymousAlias(candidateId)}`
}

/** Placeholder for a document's filename, which routinely contains the name. */
export function anonymousDocumentName(candidateId: string, type: string): string {
  return `${anonymousDisplayName(candidateId)}-${type}`
}

// ─── Masking ───────────────────────────────────────────────────────

/**
 * Fields added to every candidate-bearing row an anonymizing endpoint returns,
 * whether or not that row ended up masked. Always present, so a template can
 * branch on `anonymized` without having to know whether the organization has
 * the feature on at all.
 */
export interface AnonymousMarkers {
  /** True when this row's identifying fields were replaced. */
  anonymized: boolean
  /** The short code, when masked; null otherwise. */
  anonymousAlias: string | null
}

export const NOT_ANONYMIZED: AnonymousMarkers = { anonymized: false, anonymousAlias: null }

/**
 * The identifying fields, replaced.
 *
 * Email and phone go too, though the brief named only name, age, gender and
 * photo. `ola.nordmann@gmail.com` under a hidden name is not a hidden name, and
 * a feature sold as blind screening that leaks the identity one line below it
 * would be worse than not having it. Empty strings rather than nulls so callers
 * that treat these columns as non-null (sorting, `.toLowerCase()`) keep working.
 */
export function maskedIdentityFields(candidateId: string) {
  return {
    firstName: anonymousDisplayName(candidateId),
    lastName: '',
    displayName: anonymousDisplayName(candidateId),
    email: '',
    phone: null,
    gender: null,
    dateOfBirth: null,
  } as const
}

/** {@link maskedIdentityFields} for rows that carry the candidate flattened in. */
export function maskedFlatIdentityFields(candidateId: string) {
  return {
    candidateFirstName: anonymousDisplayName(candidateId),
    candidateLastName: '',
    candidateEmail: '',
  } as const
}
