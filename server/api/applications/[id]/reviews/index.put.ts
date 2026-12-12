import { and, eq, inArray, notInArray } from 'drizzle-orm'
import { application, applicationReview, applicationReviewPanel, jobMember } from '../../../../database/schema'
import { member } from '../../../../database/schema/auth'
import { applicationIdParamSchema } from '../../../../utils/schemas/application'
import { setupReviewPanelSchema } from '../../../../utils/schemas/applicationReview'
import { findReviewPanel, loadApplicationReviews, snapshotTemplate } from '../../../../utils/application-reviews'
import { filterOrgMemberIds } from '../../../../utils/scorecards'

/**
 * PUT /api/applications/:id/reviews  { templateId?, userIds }
 *
 * Put an application in front of a review panel, or change who is on it.
 * The rubric is frozen onto the panel here, so editing the rubric later never
 * changes what this panel was asked. Nothing is sent to the applicant.
 *
 * A reviewer who already submitted cannot be removed (their review stays on
 * the record), and the rubric cannot be swapped once anyone has submitted.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { interview: ['update'], application: ['update'] })
  assertEmailVerified(session.user)
  const orgId = session.session.activeOrganizationId
  const { id } = await getValidatedRouterParams(event, applicationIdParamSchema.parse)
  const body = await readValidatedBody(event, setupReviewPanelSchema.parse)
  await requireApplicationAccess(event, session, id, 'decide')

  const app = await db.query.application.findFirst({
    where: and(eq(application.id, id), eq(application.organizationId, orgId)),
    columns: { id: true, jobId: true },
  })
  if (!app) throw createError({ statusCode: 404, statusMessage: 'Application not found' })

  const reviewers = await filterOrgMemberIds(orgId, [...new Set(body.userIds)])
  if (!reviewers.length) throw createError({ statusCode: 422, statusMessage: 'A review panel needs at least one workspace member' })

  let panel = await findReviewPanel(orgId, id)
  const existing = panel
    ? await db.select({ userId: applicationReview.userId, status: applicationReview.status })
      .from(applicationReview)
      .where(and(eq(applicationReview.panelId, panel.id), eq(applicationReview.organizationId, orgId)))
    : []
  const anySubmitted = existing.some(e => e.status === 'submitted')

  if (existing.some(e => e.status === 'submitted' && !reviewers.includes(e.userId))) {
    throw createError({ statusCode: 409, statusMessage: 'Someone you removed has already submitted a review. Submitted reviews stay on the record.' })
  }

  const rubric = body.templateId && (!panel || body.templateId !== panel.templateId)
    ? await snapshotTemplate(orgId, body.templateId)
    : null
  if (!panel && !rubric) throw createError({ statusCode: 422, statusMessage: 'Choose a rubric for the review' })
  if (panel && rubric && anySubmitted) {
    throw createError({ statusCode: 409, statusMessage: 'Reviews have already been submitted against this rubric, so it can no longer be changed.' })
  }

  const current = new Set(existing.map(e => e.userId))
  const added = reviewers.filter(u => !current.has(u))

  await db.transaction(async (tx) => {
    if (!panel) {
      const [created] = await tx.insert(applicationReviewPanel).values({
        organizationId: orgId,
        applicationId: id,
        templateId: rubric!.template.id,
        criteria: rubric!.criteria,
        scaleMax: rubric!.template.scaleMax,
        scaleLabels: rubric!.template.scaleLabels,
        createdById: session.user.id,
      }).returning()
      panel = created!
    }
    else if (rubric) {
      await tx.update(applicationReviewPanel).set({
        templateId: rubric.template.id,
        criteria: rubric.criteria,
        scaleMax: rubric.template.scaleMax,
        scaleLabels: rubric.template.scaleLabels,
        revealedAt: null,
        updatedAt: new Date(),
      }).where(eq(applicationReviewPanel.id, panel.id))
    }

    await tx.delete(applicationReview).where(and(
      eq(applicationReview.panelId, panel!.id),
      eq(applicationReview.organizationId, orgId),
      notInArray(applicationReview.userId, reviewers),
    ))
    if (added.length) {
      await tx.insert(applicationReview).values(added.map(userId => ({
        organizationId: orgId,
        panelId: panel!.id,
        applicationId: id,
        userId,
      })))
      // A reviewer whose access is limited to the programmes they are on (the
      // reviewer role) joins this programme's review team, so they can open
      // the application. Org-wide staff need nothing.
      const scoped = await tx.select({ userId: member.userId }).from(member).where(and(
        eq(member.organizationId, orgId),
        inArray(member.userId, added),
        inArray(member.role, ['interviewer', 'hiring_manager']),
      ))
      if (scoped.length) {
        await tx.insert(jobMember).values(scoped.map(m => ({
          organizationId: orgId,
          jobId: app.jobId,
          userId: m.userId,
          role: 'interviewer' as const,
          createdById: session.user.id,
        }))).onConflictDoNothing()
      }
      // A new reviewer owes a review, so the panel is blind again for anyone who has not submitted.
      await tx.update(applicationReviewPanel).set({ revealedAt: null, updatedAt: new Date() })
        .where(eq(applicationReviewPanel.id, panel!.id))
    }
  })

  recordActivity({
    organizationId: orgId,
    actorId: session.user.id,
    action: 'updated',
    resourceType: 'applicationReview',
    resourceId: panel!.id,
    metadata: { applicationId: id, panelSize: reviewers.length, added: added.length },
  })

  return { review: await loadApplicationReviews({ organizationId: orgId, applicationId: id, viewerId: session.user.id }) }
})
