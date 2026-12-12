import { and, asc, eq, inArray, isNull } from 'drizzle-orm'
import {
  applicationReview, applicationReviewPanel, applicationReviewRating,
  scorecardTemplate, scorecardTemplateCriterion,
} from '../database/schema'
import { user } from '../database/schema/auth'
import {
  compareScorecards,
  scorecardVisibility,
  type ScorecardComparison,
  type ScorecardCriterionSnapshot,
  type ScorecardStatus,
  type ScorecardVisibility,
} from '../../shared/scorecards'
import type { PanelMember, ScorecardRatingView } from './scorecards'

/**
 * ─────────────────────────────────────────────
 * Grant application reviews — server side
 * ─────────────────────────────────────────────
 *
 * A grants panel scores the written application against the funder's rubric:
 * every criterion on the rubric's scale (for example 1–10), with a note per
 * criterion and an overall comment. Nothing here schedules a meeting, sends
 * the applicant anything, or asks a hire question — the applicant never knows
 * a review exists.
 *
 * The blind is the interview scorecards' rule, enforced here before anything
 * is serialized: while a reviewer still owes their review, nobody else's
 * scores, notes or averages are sent to them. Staff who are not on the panel
 * read everything, side by side. The panel is revealed to everyone once the
 * last review is in, or when staff reveal it early.
 */

export interface ReviewView {
  id: string
  userId: string
  user: PanelMember | null
  status: ScorecardStatus
  /** Always null: reviews have no hire question. Kept for the shared comparison view. */
  recommendation: null
  summary: string | null
  submittedAt: string | null
  updatedAt: string
  ratings: ScorecardRatingView[]
  hidden: boolean
}

export interface ApplicationReviewPayload {
  applicationId: string
  panelId: string
  templateId: string | null
  criteria: ScorecardCriterionSnapshot[]
  scaleMax: number
  scaleLabels: string[] | null
  revealedAt: string | null
  visibility: ScorecardVisibility
  own: ReviewView | null
  others: ReviewView[]
  /** Null while the viewer is blind: an average is the answers in aggregate. */
  comparison: ScorecardComparison | null
}

/** The rubric a template stands for, frozen for one panel. */
export async function snapshotTemplate(organizationId: string, templateId: string) {
  const template = await db.query.scorecardTemplate.findFirst({
    where: and(eq(scorecardTemplate.id, templateId), eq(scorecardTemplate.organizationId, organizationId)),
  })
  if (!template) throw createError({ statusCode: 404, statusMessage: 'Rubric not found' })
  const criteria = await db
    .select()
    .from(scorecardTemplateCriterion)
    .where(and(
      eq(scorecardTemplateCriterion.templateId, template.id),
      eq(scorecardTemplateCriterion.organizationId, organizationId),
    ))
    .orderBy(asc(scorecardTemplateCriterion.displayOrder))
  if (!criteria.length) throw createError({ statusCode: 422, statusMessage: 'This rubric has no criteria to score against' })
  return {
    template,
    criteria: criteria.map(c => ({ key: c.key, title: c.title, description: c.description })) as ScorecardCriterionSnapshot[],
  }
}

export async function findReviewPanel(organizationId: string, applicationId: string) {
  return await db.query.applicationReviewPanel.findFirst({
    where: and(
      eq(applicationReviewPanel.applicationId, applicationId),
      eq(applicationReviewPanel.organizationId, organizationId),
    ),
  }) ?? null
}

/** Load an application's reviews as `viewerId` is permitted to see them. Null when no panel is set up. */
export async function loadApplicationReviews(params: {
  organizationId: string
  applicationId: string
  viewerId: string
}): Promise<ApplicationReviewPayload | null> {
  const panel = await findReviewPanel(params.organizationId, params.applicationId)
  if (!panel) return null

  const rows = await db
    .select({
      id: applicationReview.id,
      userId: applicationReview.userId,
      status: applicationReview.status,
      summary: applicationReview.summary,
      submittedAt: applicationReview.submittedAt,
      updatedAt: applicationReview.updatedAt,
      userName: user.name,
      userEmail: user.email,
      userImage: user.image,
    })
    .from(applicationReview)
    .leftJoin(user, eq(user.id, applicationReview.userId))
    .where(and(eq(applicationReview.panelId, panel.id), eq(applicationReview.organizationId, params.organizationId)))
    .orderBy(asc(applicationReview.createdAt))

  const ratingsByReview = new Map<string, ScorecardRatingView[]>()
  if (rows.length) {
    const ratings = await db
      .select({
        reviewId: applicationReviewRating.reviewId,
        criterionKey: applicationReviewRating.criterionKey,
        score: applicationReviewRating.score,
        comment: applicationReviewRating.comment,
      })
      .from(applicationReviewRating)
      .where(inArray(applicationReviewRating.reviewId, rows.map(r => r.id)))
    for (const r of ratings) {
      const list = ratingsByReview.get(r.reviewId) ?? []
      list.push({ criterionKey: r.criterionKey, score: r.score, comment: r.comment })
      ratingsByReview.set(r.reviewId, list)
    }
  }

  const ownRow = rows.find(r => r.userId === params.viewerId) ?? null
  const visibility = scorecardVisibility({
    viewerScorecard: ownRow ? { status: ownRow.status } : null,
    revealedAt: panel.revealedAt,
  })
  const blind = visibility === 'blind'

  const member = (r: typeof rows[number]): PanelMember | null =>
    r.userEmail ? { userId: r.userId, name: r.userName ?? r.userEmail, email: r.userEmail, image: r.userImage } : null

  const toView = (r: typeof rows[number], isOwn: boolean): ReviewView => {
    // Your own review is always yours to read, draft or not. Anyone else's is
    // withheld while you are blind, and a draft stays private to its author
    // even after the blind lifts: "save and come back" must not publish half
    // a thought.
    const hidden = !isOwn && (blind || r.status !== 'submitted')
    return {
      id: r.id,
      userId: r.userId,
      user: member(r),
      status: r.status,
      recommendation: null,
      summary: hidden ? null : r.summary,
      submittedAt: r.submittedAt?.toISOString() ?? null,
      updatedAt: r.updatedAt.toISOString(),
      ratings: hidden ? [] : (ratingsByReview.get(r.id) ?? []),
      hidden,
    }
  }

  return {
    applicationId: params.applicationId,
    panelId: panel.id,
    templateId: panel.templateId,
    criteria: panel.criteria,
    scaleMax: panel.scaleMax,
    scaleLabels: panel.scaleLabels ?? null,
    revealedAt: panel.revealedAt?.toISOString() ?? null,
    visibility,
    own: ownRow ? toView(ownRow, true) : null,
    others: rows.filter(r => r.userId !== params.viewerId).map(r => toView(r, false)),
    comparison: blind
      ? null
      : compareScorecards(
          panel.criteria,
          rows.map(r => ({
            id: r.id,
            userId: r.userId,
            status: r.status,
            recommendation: null,
            ratings: ratingsByReview.get(r.id) ?? [],
          })),
          panel.scaleMax,
        ),
  }
}

/** Lift the blind when the last reviewer submits. Only the first completion stamps it. */
export async function revealIfReviewsComplete(organizationId: string, panelId: string): Promise<boolean> {
  const rows = await db
    .select({ status: applicationReview.status })
    .from(applicationReview)
    .where(and(eq(applicationReview.panelId, panelId), eq(applicationReview.organizationId, organizationId)))
  if (!rows.length || rows.some(r => r.status !== 'submitted')) return false
  const [updated] = await db.update(applicationReviewPanel)
    .set({ revealedAt: new Date(), updatedAt: new Date() })
    .where(and(
      eq(applicationReviewPanel.id, panelId),
      eq(applicationReviewPanel.organizationId, organizationId),
      isNull(applicationReviewPanel.revealedAt),
    ))
    .returning({ id: applicationReviewPanel.id })
  return !!updated
}
