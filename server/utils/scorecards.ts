import { and, asc, eq, inArray, isNull } from 'drizzle-orm'
import { interview, interviewScorecard, scorecardRating } from '../database/schema'
import { member, user } from '../database/schema/auth'
import {
  compareScorecards,
  scorecardVisibility,
  SCORECARD_DEFAULT_SCALE_MAX,
} from '../../shared/scorecards'
import type {
  ScorecardComparison,
  ScorecardCriterionSnapshot,
  ScorecardRecommendation,
  ScorecardStatus,
  ScorecardVisibility,
} from '../../shared/scorecards'

/**
 * ─────────────────────────────────────────────
 * Interview scorecards — server side
 * ─────────────────────────────────────────────
 *
 * This module owns the blind. Every route that returns scorecard data goes
 * through `loadInterviewScorecards`, which decides what a given viewer is
 * allowed to see *before* anything is serialized. The rule is never enforced by
 * the client: a UI that merely hides a colleague's rating still shipped it over
 * the wire, and an evaluation process whose independence depends on nobody
 * opening devtools is not independent.
 */

export interface PanelMember {
  userId: string
  name: string
  email: string
  image: string | null
}

export interface ScorecardRatingView {
  criterionKey: string
  score: number | null
  comment: string | null
}

export interface ScorecardView {
  id: string
  userId: string
  user: PanelMember | null
  status: ScorecardStatus
  recommendation: ScorecardRecommendation | null
  summary: string | null
  submittedAt: string | null
  updatedAt: string
  ratings: ScorecardRatingView[]
  /** True when the answers were withheld because the viewer is still blind. */
  hidden: boolean
}

export interface InterviewScorecardPayload {
  interviewId: string
  applicationId: string
  templateId: string | null
  criteria: ScorecardCriterionSnapshot[]
  scaleMax: number
  scaleLabels: string[] | null
  revealedAt: string | null
  visibility: ScorecardVisibility
  /** The viewer's own scorecard, always fully readable. Null if not on the panel. */
  own: ScorecardView | null
  /** Everyone else. Answers are stripped while `visibility` is `blind`. */
  others: ScorecardView[]
  /** Null while the viewer is blind — an aggregate leaks the answers too. */
  comparison: ScorecardComparison | null
}

/**
 * Resolve the panel for an interview from its interviewer email list.
 *
 * `interview.interviewers` is free-text email, because an interview may involve
 * someone outside the workspace. Only people who can actually sign in can hold
 * a scorecard, so external interviewers are silently skipped here and surfaced
 * separately in the UI — a scorecard nobody can fill in would sit `pending`
 * forever and permanently block the reveal.
 *
 * The interview's creator is included: they arranged the conversation and are
 * normally in it.
 */
export async function resolvePanelUserIds(params: {
  organizationId: string
  interviewerEmails: string[] | null
  createdById: string
}): Promise<{ userIds: string[], unresolvedEmails: string[] }> {
  const emails = (params.interviewerEmails ?? [])
    .map(e => e.trim().toLowerCase())
    .filter(Boolean)

  const userIds = new Set<string>([params.createdById])
  const matched = new Set<string>()

  if (emails.length) {
    const rows = await db
      .select({ userId: user.id, email: user.email })
      .from(member)
      .innerJoin(user, eq(user.id, member.userId))
      .where(and(
        eq(member.organizationId, params.organizationId),
        inArray(user.email, emails),
      ))

    for (const row of rows) {
      userIds.add(row.userId)
      matched.add(row.email.toLowerCase())
    }
  }

  return {
    userIds: [...userIds],
    unresolvedEmails: emails.filter(e => !matched.has(e)),
  }
}

/** Keep only ids that are current members of the org. */
export async function filterOrgMemberIds(organizationId: string, userIds: string[]): Promise<string[]> {
  if (!userIds.length) return []
  const rows = await db
    .select({ userId: member.userId })
    .from(member)
    .where(and(eq(member.organizationId, organizationId), inArray(member.userId, userIds)))
  return rows.map(r => r.userId)
}

function toView(
  row: {
    id: string
    userId: string
    status: ScorecardStatus
    recommendation: ScorecardRecommendation | null
    summary: string | null
    submittedAt: Date | null
    updatedAt: Date
  },
  ratings: ScorecardRatingView[],
  panelist: PanelMember | null,
  hidden: boolean,
): ScorecardView {
  return {
    id: row.id,
    userId: row.userId,
    user: panelist,
    status: row.status,
    // A pending scorecard is a draft, not an opinion. Even once the blind is
    // lifted, an unsubmitted draft stays private to its author — otherwise
    // "save and come back to it" would publish half a thought.
    recommendation: hidden || row.status !== 'submitted' ? null : row.recommendation,
    summary: hidden || row.status !== 'submitted' ? null : row.summary,
    submittedAt: row.submittedAt?.toISOString() ?? null,
    updatedAt: row.updatedAt.toISOString(),
    ratings: hidden || row.status !== 'submitted' ? [] : ratings,
    hidden: hidden || row.status !== 'submitted',
  }
}

/**
 * Load an interview's scorecards as `viewerId` is permitted to see them.
 *
 * Returns null when the interview has no scorecard attached.
 */
export async function loadInterviewScorecards(params: {
  organizationId: string
  interviewId: string
  viewerId: string
}): Promise<InterviewScorecardPayload | null> {
  const iv = await db.query.interview.findFirst({
    where: and(
      eq(interview.id, params.interviewId),
      eq(interview.organizationId, params.organizationId),
    ),
    columns: {
      id: true,
      applicationId: true,
      scorecardTemplateId: true,
      scorecardCriteria: true,
      scorecardScaleMax: true,
      scorecardScaleLabels: true,
      scorecardsRevealedAt: true,
    },
  })

  if (!iv) throw createError({ statusCode: 404, statusMessage: 'Interview not found' })
  if (!iv.scorecardCriteria) return null

  const cards = await db
    .select({
      id: interviewScorecard.id,
      userId: interviewScorecard.userId,
      status: interviewScorecard.status,
      recommendation: interviewScorecard.recommendation,
      summary: interviewScorecard.summary,
      submittedAt: interviewScorecard.submittedAt,
      updatedAt: interviewScorecard.updatedAt,
      userName: user.name,
      userEmail: user.email,
      userImage: user.image,
    })
    .from(interviewScorecard)
    .leftJoin(user, eq(user.id, interviewScorecard.userId))
    .where(and(
      eq(interviewScorecard.interviewId, params.interviewId),
      eq(interviewScorecard.organizationId, params.organizationId),
    ))
    .orderBy(asc(interviewScorecard.createdAt))

  const ratingsByCard = new Map<string, ScorecardRatingView[]>()
  if (cards.length) {
    const rows = await db
      .select({
        scorecardId: scorecardRating.scorecardId,
        criterionKey: scorecardRating.criterionKey,
        score: scorecardRating.score,
        comment: scorecardRating.comment,
      })
      .from(scorecardRating)
      .where(inArray(scorecardRating.scorecardId, cards.map(c => c.id)))

    for (const row of rows) {
      const list = ratingsByCard.get(row.scorecardId) ?? []
      list.push({ criterionKey: row.criterionKey, score: row.score, comment: row.comment })
      ratingsByCard.set(row.scorecardId, list)
    }
  }

  const ownRow = cards.find(c => c.userId === params.viewerId) ?? null
  const visibility = scorecardVisibility({
    viewerScorecard: ownRow ? { status: ownRow.status } : null,
    revealedAt: iv.scorecardsRevealedAt,
  })
  const blind = visibility === 'blind'

  const panelist = (c: typeof cards[number]): PanelMember | null =>
    c.userEmail ? { userId: c.userId, name: c.userName ?? c.userEmail, email: c.userEmail, image: c.userImage } : null

  // The viewer's own card is never redacted, draft or not — it is theirs.
  const own: ScorecardView | null = ownRow
    ? {
        id: ownRow.id,
        userId: ownRow.userId,
        user: panelist(ownRow),
        status: ownRow.status,
        recommendation: ownRow.recommendation,
        summary: ownRow.summary,
        submittedAt: ownRow.submittedAt?.toISOString() ?? null,
        updatedAt: ownRow.updatedAt.toISOString(),
        ratings: ratingsByCard.get(ownRow.id) ?? [],
        hidden: false,
      }
    : null

  const others = cards
    .filter(c => c.userId !== params.viewerId)
    .map(c => toView(c, ratingsByCard.get(c.id) ?? [], panelist(c), blind))

  const scaleMax = iv.scorecardScaleMax ?? SCORECARD_DEFAULT_SCALE_MAX

  return {
    interviewId: iv.id,
    applicationId: iv.applicationId,
    templateId: iv.scorecardTemplateId,
    criteria: iv.scorecardCriteria,
    scaleMax,
    scaleLabels: iv.scorecardScaleLabels ?? null,
    revealedAt: iv.scorecardsRevealedAt?.toISOString() ?? null,
    visibility,
    own,
    others,
    // An average is the answers in aggregate. Withholding the individual
    // ratings but shipping their mean would defeat the whole exercise.
    comparison: blind
      ? null
      : compareScorecards(
          iv.scorecardCriteria,
          cards.map(c => ({
            id: c.id,
            userId: c.userId,
            status: c.status,
            recommendation: c.recommendation,
            ratings: ratingsByCard.get(c.id) ?? [],
          })),
          scaleMax,
        ),
  }
}

/**
 * Lift the blind when the last panellist submits.
 *
 * Called inside the submit transaction. Idempotent: a second call after the
 * timestamp is set leaves the original moment intact, so "when did this panel
 * become comparable" stays answerable.
 */
export async function revealIfPanelComplete(params: {
  organizationId: string
  interviewId: string
}): Promise<boolean> {
  const rows = await db
    .select({ status: interviewScorecard.status })
    .from(interviewScorecard)
    .where(and(
      eq(interviewScorecard.interviewId, params.interviewId),
      eq(interviewScorecard.organizationId, params.organizationId),
    ))

  if (!rows.length || rows.some(r => r.status !== 'submitted')) return false

  const [updated] = await db
    .update(interview)
    .set({ scorecardsRevealedAt: new Date(), updatedAt: new Date() })
    .where(and(
      eq(interview.id, params.interviewId),
      eq(interview.organizationId, params.organizationId),
      // Only the first completion sets it. Two panellists submitting at the
      // same instant must not race each other into two different reveal times.
      isNull(interview.scorecardsRevealedAt),
    ))
    .returning({ id: interview.id })

  return !!updated
}
