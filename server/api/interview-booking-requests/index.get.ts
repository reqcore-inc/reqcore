import { and, desc, eq, gt, inArray, lte } from 'drizzle-orm'
import { application, candidate, interviewBookingRequest, job } from '../../database/schema'
import { bookingRequestQuerySchema } from '../../utils/schemas/interview'
import { bookingRequestEffectiveStatus } from '~~/shared/interview-booking'
import { bookingRequestUrl } from '../../utils/interview-booking'

/**
 * GET /api/interview-booking-requests
 *
 * Booking requests for the org, newest first, with the candidate and job so
 * the interviews page can show "awaiting booking" beside scheduled
 * interviews. `status=active` returns open requests whose link has not
 * expired; `status=expired` returns open rows past their expiry.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { interview: ['read'] })
  const orgId = session.session.activeOrganizationId
  const query = await getValidatedQuerySafe(event, bookingRequestQuerySchema)
  const ctx = await getAccessContext(event, session)
  if (query.applicationId) await requireApplicationAccess(event, session, query.applicationId, 'view')
  const now = new Date()

  const conditions = [eq(interviewBookingRequest.organizationId, orgId)]
  if (!ctx.orgWide) {
    conditions.push(inArray(interviewBookingRequest.applicationId, visibleApplicationIdsSubquery(ctx)))
  }
  if (query.applicationId) conditions.push(eq(interviewBookingRequest.applicationId, query.applicationId))
  if (query.status === 'active') {
    conditions.push(eq(interviewBookingRequest.status, 'open'), gt(interviewBookingRequest.expiresAt, now))
  }
  else if (query.status === 'expired') {
    conditions.push(inArray(interviewBookingRequest.status, ['open', 'expired']), lte(interviewBookingRequest.expiresAt, now))
  }
  else if (query.status) {
    conditions.push(eq(interviewBookingRequest.status, query.status))
  }

  const rows = await db
    .select({
      request: interviewBookingRequest,
      candidateFirstName: candidate.firstName,
      candidateLastName: candidate.lastName,
      candidateEmail: candidate.email,
      jobId: application.jobId,
      jobTitle: job.title,
    })
    .from(interviewBookingRequest)
    .innerJoin(application, eq(application.id, interviewBookingRequest.applicationId))
    .innerJoin(candidate, eq(candidate.id, application.candidateId))
    .innerJoin(job, eq(job.id, application.jobId))
    .where(and(...conditions))
    .orderBy(desc(interviewBookingRequest.createdAt))
    .limit(query.limit)

  const data = rows
    .map(row => ({
      ...row.request,
      effectiveStatus: bookingRequestEffectiveStatus(row.request, now),
      slotCount: row.request.slots.length,
      futureSlotCount: row.request.slots.filter(slot => new Date(slot).getTime() > now.getTime()).length,
      bookingUrl: bookingRequestUrl(row.request),
      candidateFirstName: row.candidateFirstName,
      candidateLastName: row.candidateLastName,
      candidateEmail: row.candidateEmail,
      jobId: row.jobId,
      jobTitle: row.jobTitle,
    }))
    // A request that ran out of time without being booked is still "open" in
    // the row; `status=active` must not show it.
    .filter(row => query.status !== 'active' || row.effectiveStatus === 'open')

  return { data, total: data.length }
})
