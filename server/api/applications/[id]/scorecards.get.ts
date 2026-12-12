import { and, asc, eq } from 'drizzle-orm'
import { application, interview } from '../../../database/schema'
import { applicationIdParamSchema } from '../../../utils/schemas/application'
import { loadInterviewScorecards } from '../../../utils/scorecards'
import { compareScorecards } from '../../../../shared/scorecards'
import type { ScorecardLike } from '../../../../shared/scorecards'

/**
 * GET /api/applications/:id/scorecards
 *
 * Everything the panel concluded about one candidate, across every interview in
 * the loop. This is the view a hiring decision is actually made from: one
 * strong interview and one weak one is a different situation from two lukewarm
 * ones, and neither is visible from an average.
 *
 * The blind holds per interview: an interviewer who still owes a scorecard on
 * the technical round sees the on-site round's results (they owe nothing there)
 * but not their own round's. That is the correct boundary — bias travels
 * through the round you are about to judge.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { interview: ['read'] })
  const orgId = session.session.activeOrganizationId
  const { id } = await getValidatedRouterParams(event, applicationIdParamSchema.parse)
  await requireApplicationAccess(event, session, id, 'evaluate')

  const app = await db.query.application.findFirst({
    where: and(eq(application.id, id), eq(application.organizationId, orgId)),
    columns: { id: true },
  })
  if (!app) throw createError({ statusCode: 404, statusMessage: 'Application not found' })

  const interviews = await db
    .select({
      id: interview.id,
      title: interview.title,
      type: interview.type,
      status: interview.status,
      scheduledAt: interview.scheduledAt,
    })
    .from(interview)
    .where(and(
      eq(interview.organizationId, orgId),
      eq(interview.applicationId, id),
    ))
    .orderBy(asc(interview.scheduledAt))

  const rounds = []
  for (const iv of interviews) {
    const payload = await loadInterviewScorecards({
      organizationId: orgId,
      interviewId: iv.id,
      viewerId: session.user.id,
    })
    if (!payload) continue
    rounds.push({
      interview: { ...iv, scheduledAt: iv.scheduledAt.toISOString() },
      ...payload,
    })
  }

  // A cross-round total is only meaningful where every round shares a scale, and
  // only over rounds this viewer may read. Where either fails, the per-round
  // comparisons above stand on their own rather than being flattened into a
  // number nobody can interpret.
  const readable = rounds.filter(r => r.comparison !== null)
  const scales = new Set(readable.map(r => r.scaleMax))

  // Rounds that share a rubric share criterion keys, and that is the point: the
  // same competence judged twice belongs in one row, not two.
  const criteria = [...new Map(
    readable.flatMap(r => r.criteria).map(c => [c.key, c]),
  ).values()]

  const cards: ScorecardLike[] = readable.flatMap(r => [
    ...(r.own ? [r.own] : []),
    ...r.others,
  ].map(c => ({
    id: c.id,
    userId: c.userId,
    status: c.status,
    recommendation: c.recommendation,
    ratings: c.ratings,
  })))

  const overall = readable.length && scales.size === 1
    ? compareScorecards(criteria, cards, readable[0]!.scaleMax)
    : null

  return {
    applicationId: id,
    rounds,
    /** Null when rounds use different scales, or none are readable yet. */
    overall,
  }
})
