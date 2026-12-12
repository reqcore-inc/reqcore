import { and, eq } from 'drizzle-orm'
import { interviewBookingRequest } from '../../../database/schema'
import { bookingRequestIdParamSchema } from '../../../utils/schemas/interview'
import { latestBookingRequestDelivery, serializeBookingRequest } from '../../../utils/interview-booking'

export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { interview: ['read'] })
  const orgId = session.session.activeOrganizationId
  const { id } = await getValidatedRouterParams(event, bookingRequestIdParamSchema.parse)

  const request = await db.query.interviewBookingRequest.findFirst({
    where: and(eq(interviewBookingRequest.id, id), eq(interviewBookingRequest.organizationId, orgId)),
    with: {
      application: {
        columns: { id: true, jobId: true },
        with: {
          candidate: { columns: { id: true, firstName: true, lastName: true, email: true } },
          job: { columns: { title: true } },
        },
      },
    },
  })
  if (!request) throw createError({ statusCode: 404, statusMessage: 'Booking request not found' })
  await requireApplicationAccess(event, session, request.applicationId, 'view')

  const { application, ...record } = request
  return {
    ...serializeBookingRequest(record),
    candidateId: application.candidate.id,
    candidateFirstName: application.candidate.firstName,
    candidateLastName: application.candidate.lastName,
    candidateEmail: application.candidate.email,
    jobId: application.jobId,
    jobTitle: application.job.title,
    latestDelivery: await latestBookingRequestDelivery(record.id),
  }
})
