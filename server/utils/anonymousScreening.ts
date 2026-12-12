import { and, eq, exists, inArray, notExists, notInArray, or, sql, type SQL } from 'drizzle-orm'
import { application, candidate, orgSettings } from '../database/schema'
import { listAllPipelineStages, type DbExecutor } from './pipelineStages'
import {
  anonymousAlias,
  maskedFlatIdentityFields,
  maskedStageKeys,
  maskedIdentityFields,
  NOT_ANONYMIZED,
  type AnonymousMarkers,
} from '../../shared/anonymous-screening'

/**
 * Server side of anonymous first-pass screening: deciding which rows get masked
 * and masking them. The rules themselves live in shared/anonymous-screening.ts.
 *
 * Masking happens here, on the way out of the database, and not in a component.
 * A name that never reaches the browser cannot be read off the network tab,
 * pulled out of the Nuxt payload, or forgotten about by the next surface that
 * renders a candidate — which is the difference between a feature an
 * organization can put in a fairness report and a CSS class.
 */

// ─── Context ───────────────────────────────────────────────────────

export interface AnonymousScreening {
  /** Whether the organization has blind first-pass screening turned on. */
  enabled: boolean
  /** Stage keys of category `new`, i.e. the ones that mean "not shortlisted". */
  preShortlistKeys: string[]
  /** True when an application in this stage should have its candidate masked. */
  isPreShortlist: (status: string) => boolean
}

const DISABLED: AnonymousScreening = {
  enabled: false,
  preShortlistKeys: [],
  isPreShortlist: () => false,
}

/**
 * Load the organization's blind-screening state once per request.
 *
 * Returns the disabled context without touching the pipeline stages when the
 * setting is off, so an organization that never turns this on pays one boolean
 * column read for it.
 */
export async function loadAnonymousScreening(
  organizationId: string,
  executor: DbExecutor = db,
): Promise<AnonymousScreening> {
  const settings = await executor.query.orgSettings.findFirst({
    where: eq(orgSettings.organizationId, organizationId),
    columns: { anonymousScreeningEnabled: true, anonymousRevealStageKey: true },
  })
  if (!settings?.anonymousScreeningEnabled) return DISABLED

  const stages = await listAllPipelineStages(organizationId, executor)
  // "Pre-shortlist" here means "still masked": the inbox by default, or every
  // stage before the one the organization chose to reveal names at.
  const preShortlistKeys = maskedStageKeys(stages, settings.anonymousRevealStageKey)
  const keySet = new Set(preShortlistKeys)
  return {
    enabled: true,
    preShortlistKeys,
    isPreShortlist: (status: string) => keySet.has(status),
  }
}

// ─── Masking rows ──────────────────────────────────────────────────

/** An application row with its candidate's identity flattened onto it. */
interface FlatApplicationRow {
  status: string
  candidateId: string
  candidateFirstName: string
  candidateLastName: string
  candidateEmail?: string
}

/**
 * Replace the identifying fields on every row still in the inbox, and mark all
 * of them.
 *
 * Every row gets `anonymized`/`anonymousAlias` whether or not it was masked:
 * templates branch on the flag, and a flag that is sometimes absent is a flag
 * that gets rendered as "not anonymized" on the one page that forgot to opt in.
 */
export function maskApplicationRows<T extends FlatApplicationRow>(
  rows: T[],
  screening: AnonymousScreening,
): (T & AnonymousMarkers)[] {
  if (!screening.enabled) return rows.map(row => ({ ...row, ...NOT_ANONYMIZED }))
  return rows.map((row) => {
    if (!screening.isPreShortlist(row.status)) return { ...row, ...NOT_ANONYMIZED }
    return {
      ...row,
      ...maskedFlatIdentityFields(row.candidateId),
      anonymized: true,
      anonymousAlias: anonymousAlias(row.candidateId),
    }
  })
}

/** The identifying columns a candidate row has to carry to be maskable. */
interface MaskableCandidate {
  id: string
  firstName: string
  lastName: string
  displayName?: string | null
  email: string
  phone?: string | null
  gender?: string | null
  dateOfBirth?: string | null
}

/**
 * Mask a standalone candidate record (the candidates list and detail).
 *
 * Deliberately not used for the candidate nested inside an application detail:
 * that response is what `$fetch('/api/applications/:id')` is typed from, and
 * running the relational Drizzle row through a generic intersection collapses
 * the inferred type to `{}` for every component reading it. That endpoint spells
 * the masked fields out instead.
 */
export function maskCandidate<C extends MaskableCandidate>(
  candidateRow: C,
  isAnonymous: boolean,
): C & AnonymousMarkers {
  if (!isAnonymous) return { ...candidateRow, ...NOT_ANONYMIZED }
  return {
    ...candidateRow,
    ...maskedIdentityFields(candidateRow.id),
    anonymized: true,
    anonymousAlias: anonymousAlias(candidateRow.id),
  }
}

// ─── Candidate-level anonymity ─────────────────────────────────────

/**
 * Whether a candidate is anonymous, given every application they have.
 *
 * A candidate is anonymous while every application of theirs is still in the
 * inbox. One shortlisting reveals them everywhere: the recruiter has been shown
 * the name for that role and pretending otherwise on the candidates list would
 * be theatre rather than a control.
 *
 * A candidate with no applications at all — added by hand, imported, or sitting
 * in the talent bank — is never anonymous. They were never part of a screening
 * round, so there is no first pass to be blind about, and hiding them would
 * make the CRM side of the product unusable for no gain.
 */
export function isCandidateAnonymous(
  applications: readonly { status: string }[],
  screening: AnonymousScreening,
): boolean {
  if (!screening.enabled || applications.length === 0) return false
  return applications.every(a => screening.isPreShortlist(a.status))
}

/**
 * The subset of `candidateIds` that are anonymous, resolved in one query.
 *
 * For the candidates list, which has no applications loaded. Reads the (id,
 * status) pairs rather than aggregating in SQL because the input is one page of
 * candidates and the predicate above is the thing that has to stay readable.
 */
export async function anonymousCandidateIds(
  organizationId: string,
  candidateIds: string[],
  screening: AnonymousScreening,
  executor: DbExecutor = db,
): Promise<Set<string>> {
  if (!screening.enabled || candidateIds.length === 0) return new Set()

  const rows = await executor
    .select({ candidateId: application.candidateId, status: application.status })
    .from(application)
    .where(and(
      eq(application.organizationId, organizationId),
      inArray(application.candidateId, candidateIds),
    ))

  const byCandidate = new Map<string, { status: string }[]>()
  for (const row of rows) {
    const list = byCandidate.get(row.candidateId)
    if (list) list.push({ status: row.status })
    else byCandidate.set(row.candidateId, [{ status: row.status }])
  }

  const anonymous = new Set<string>()
  for (const [id, applications] of byCandidate) {
    if (isCandidateAnonymous(applications, screening)) anonymous.add(id)
  }
  return anonymous
}

// ─── Keeping filters from undoing the masking ──────────────────────

/**
 * SQL for "this application has been shortlisted".
 *
 * Guards the server-side filters that take identifying input. Searching for a
 * name and being told which anonymous row matches would hand back exactly what
 * the masking removed — one query per name and the inbox is de-anonymized — so
 * a name or email search is required to match a revealed application, and finds
 * nothing in the inbox. Same reasoning for the gender and date-of-birth filters
 * on the candidates list.
 */
export function revealedApplicationCondition(screening: AnonymousScreening): SQL | undefined {
  if (!screening.enabled || screening.preShortlistKeys.length === 0) return undefined
  return notInArray(application.status, screening.preShortlistKeys)
}

/**
 * SQL for "this candidate is not anonymous": they have an application that has
 * been shortlisted, or they have no applications at all (see
 * {@link isCandidateAnonymous}).
 *
 * Correlates on `candidate.id`, so it only belongs in a query that selects from
 * `candidate`.
 */
export function revealedCandidateCondition(screening: AnonymousScreening): SQL | undefined {
  if (!screening.enabled || screening.preShortlistKeys.length === 0) return undefined
  const applicationsOf = (extra?: SQL) => db
    .select({ one: sql`1` })
    .from(application)
    .where(extra
      ? and(eq(application.candidateId, candidate.id), extra)
      : eq(application.candidateId, candidate.id))
  return or(
    notExists(applicationsOf()),
    exists(applicationsOf(notInArray(application.status, screening.preShortlistKeys))),
  )
}

/**
 * Combine a filter with the guard above, so the filter can only ever match rows
 * whose identity is already visible. Returns the filter unchanged when blind
 * screening is off.
 */
export function onlyOnRevealedApplications(
  filter: SQL,
  screening: AnonymousScreening,
): SQL {
  const revealed = revealedApplicationCondition(screening)
  return revealed ? and(filter, revealed)! : filter
}

export function onlyOnRevealedCandidates(filter: SQL, screening: AnonymousScreening): SQL {
  const revealed = revealedCandidateCondition(screening)
  return revealed ? and(filter, revealed)! : filter
}
