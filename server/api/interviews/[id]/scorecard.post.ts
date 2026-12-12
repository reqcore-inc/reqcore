import { and, asc, eq } from 'drizzle-orm'
import { interview, interviewScorecard, scorecardTemplate, scorecardTemplateCriterion } from '../../../database/schema'
import { attachScorecardSchema } from '../../../utils/schemas/scorecard'
import { interviewIdParamSchema } from '../../../utils/schemas/interview'
import { filterOrgMemberIds, loadInterviewScorecards, resolvePanelUserIds } from '../../../utils/scorecards'
import type { ScorecardCriterionSnapshot } from '../../../../shared/scorecards'

/**
 * POST /api/interviews/:id/scorecard
 *
 * Attach a rubric to an interview and open a pending scorecard for every
 * panellist. This is the moment the questions are frozen: the template's
 * criteria and scale are copied onto the interview, so a later edit to the
 * template cannot retroactively change what this panel was asked.
 *
 * Re-attaching is allowed only while nothing has been submitted. Once an
 * opinion exists, swapping the questions underneath it would leave a rating
 * attached to a question that was never asked.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { interview: ['update'] })
  assertEmailVerified(session.user)
  const orgId = session.session.activeOrganizationId
  const { id } = await getValidatedRouterParams(event, interviewIdParamSchema.parse)
  const body = await readValidatedBody(event, attachScorecardSchema.parse)

  const iv = await db.query.interview.findFirst({
    where: and(eq(interview.id, id), eq(interview.organizationId, orgId)),
    columns: {
      id: true,
      applicationId: true,
      interviewers: true,
      createdById: true,
      scorecardCriteria: true,
    },
  })
  if (!iv) throw createError({ statusCode: 404, statusMessage: 'Interview not found' })
  await requireApplicationAccess(event, session, iv.applicationId, 'schedule')

  const submitted = await db.query.interviewScorecard.findFirst({
    where: and(
      eq(interviewScorecard.interviewId, id),
      eq(interviewScorecard.organizationId, orgId),
      eq(interviewScorecard.status, 'submitted'),
    ),
    columns: { id: true },
  })
  if (submitted) {
    throw createError({
      statusCode: 409,
      statusMessage: 'This panel has already started scoring. Remove their scorecards before changing the questions.',
    })
  }

  const template = await db.query.scorecardTemplate.findFirst({
    where: and(eq(scorecardTemplate.id, body.templateId), eq(scorecardTemplate.organizationId, orgId)),
  })
  if (!template) throw createError({ statusCode: 404, statusMessage: 'Scorecard not found' })

  const criteria = await db
    .select()
    .from(scorecardTemplateCriterion)
    .where(and(
      eq(scorecardTemplateCriterion.templateId, template.id),
      eq(scorecardTemplateCriterion.organizationId, orgId),
    ))
    .orderBy(asc(scorecardTemplateCriterion.displayOrder))

  if (!criteria.length) {
    throw createError({ statusCode: 422, statusMessage: 'This scorecard has no criteria to score against' })
  }

  const snapshot: ScorecardCriterionSnapshot[] = criteria.map(c => ({
    key: c.key,
    title: c.title,
    description: c.description,
  }))

  // The panel: explicitly chosen members, or derived from the interviewer email
  // list. Emails that belong to nobody in the workspace are reported back rather
  // than turned into a scorecard nobody can ever fill in.
  const derived = await resolvePanelUserIds({
    organizationId: orgId,
    interviewerEmails: iv.interviewers,
    createdById: iv.createdById,
  })
  const panelUserIds = body.userIds
    ? await filterOrgMemberIds(orgId, [...new Set(body.userIds)])
    : derived.userIds

  if (!panelUserIds.length) {
    throw createError({
      statusCode: 422,
      statusMessage: 'No workspace members are on this interview, so nobody can fill in a scorecard.',
    })
  }

  await db.transaction(async (tx) => {
    await tx.update(interview)
      .set({
        scorecardTemplateId: template.id,
        scorecardCriteria: snapshot,
        scorecardScaleMax: template.scaleMax,
        scorecardScaleLabels: template.scaleLabels,
        // Re-attaching resets the blind: a new set of questions is a new panel.
        scorecardsRevealedAt: null,
        updatedAt: new Date(),
      })
      .where(and(eq(interview.id, id), eq(interview.organizationId, orgId)))

    await tx.delete(interviewScorecard)
      .where(and(
        eq(interviewScorecard.interviewId, id),
        eq(interviewScorecard.organizationId, orgId),
      ))

    await tx.insert(interviewScorecard).values(
      panelUserIds.map(userId => ({
        organizationId: orgId,
        interviewId: id,
        applicationId: iv.applicationId,
        userId,
      })),
    )
  })

  recordActivity({
    organizationId: orgId,
    actorId: session.user.id,
    action: 'created',
    resourceType: 'interviewScorecard',
    resourceId: id,
    metadata: {
      applicationId: iv.applicationId,
      templateId: template.id,
      templateName: template.name,
      panelSize: panelUserIds.length,
    },
  })

  trackEvent(event, session, 'scorecard attached', {
    interview_id: id,
    application_id: iv.applicationId,
    template_id: template.id,
    panel_size: panelUserIds.length,
    criterion_count: snapshot.length,
  })

  logApiRequest(event, session, 'scorecard.attached', {
    interview_id: id,
    template_id: template.id,
    panel_size: panelUserIds.length,
  })

  const payload = await loadInterviewScorecards({
    organizationId: orgId,
    interviewId: id,
    viewerId: session.user.id,
  })

  setResponseStatus(event, 201)
  return { ...payload, unresolvedInterviewerEmails: derived.unresolvedEmails }
})
