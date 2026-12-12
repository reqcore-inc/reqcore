import { and, desc, eq } from 'drizzle-orm'
import { application, applicationReview, candidate, job } from '../../database/schema'
import { loadAnonymousScreening } from '../../utils/anonymousScreening'
import { anonymousDisplayName } from '../../../shared/anonymous-screening'

/**
 * GET /api/reviews/mine
 *
 * The applications waiting for the caller's review, newest assignment first.
 * Names follow anonymous screening exactly like every other list.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { interview: ['read'] })
  const orgId = session.session.activeOrganizationId
  // Only applications the member can still open: removed from a programme
  // means removed from its reviews too.
  const ctx = await getAccessContext(event, session)
  const rows = await db
    .select({
      applicationId: applicationReview.applicationId,
      status: applicationReview.status,
      assignedAt: applicationReview.createdAt,
      applicationStatus: application.status,
      candidateId: application.candidateId,
      firstName: candidate.firstName,
      lastName: candidate.lastName,
      jobId: job.id,
      jobTitle: job.title,
    })
    .from(applicationReview)
    .innerJoin(application, eq(application.id, applicationReview.applicationId))
    .innerJoin(candidate, eq(candidate.id, application.candidateId))
    .innerJoin(job, eq(job.id, application.jobId))
    .where(and(
      eq(applicationReview.organizationId, orgId),
      eq(applicationReview.userId, session.user.id),
      eq(applicationReview.status, 'pending'),
      applicationScopeCondition(ctx),
    ))
    .orderBy(desc(applicationReview.createdAt))
    .limit(100)

  const screening = await loadAnonymousScreening(orgId)
  return {
    data: rows.map((r) => {
      const masked = screening.isPreShortlist(r.applicationStatus)
      return {
        applicationId: r.applicationId,
        assignedAt: r.assignedAt.toISOString(),
        name: masked ? anonymousDisplayName(r.candidateId) : `${r.firstName} ${r.lastName}`.trim(),
        anonymized: masked,
        jobId: r.jobId,
        jobTitle: r.jobTitle,
      }
    }),
  }
})
