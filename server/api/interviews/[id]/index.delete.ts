import { and, eq } from 'drizzle-orm'
import { interview } from '../../../database/schema'
import { interviewIdParamSchema } from '../../../utils/schemas/interview'
import { calendarBridge } from '../../../utils/calendar-bridge'

export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { interview: ['delete'] })
  const orgId = session.session.activeOrganizationId

  const { id } = await getValidatedRouterParams(event, interviewIdParamSchema.parse)

  const current = await db.query.interview.findFirst({
    where: and(eq(interview.id, id), eq(interview.organizationId, orgId)),
    columns: {
      id: true,
      applicationId: true,
      status: true,
      invitationSentAt: true,
      googleCalendarEventId: true,
      calendarProvider: true,
      createdById: true,
    },
  })

  if (!current) {
    throw createError({ statusCode: 404, statusMessage: 'Interview not found' })
  }
  await requireApplicationAccess(event, session, current.applicationId, 'schedule')

  if (current.invitationSentAt && current.status === 'scheduled') {
    throw createError({
      statusCode: 409,
      statusMessage: 'Cancel this interview before deleting it so the candidate receives a calendar cancellation.',
    })
  }

  // Cancel the connected-calendar event (non-blocking)
  if (current.googleCalendarEventId) {
    calendarBridge.cancelEvent(current.createdById, current.googleCalendarEventId, current.calendarProvider).catch(err => {
      logError('calendar.cancel_event_on_delete_failed', {
        event_id: current.googleCalendarEventId,
        error_message: err instanceof Error ? err.message : String(err),
      })
    })
  }

  await db.delete(interview).where(
    and(eq(interview.id, id), eq(interview.organizationId, orgId)),
  )

  recordActivity({
    organizationId: orgId,
    actorId: session.user.id,
    action: 'deleted',
    resourceType: 'interview',
    resourceId: id,
  })

  setResponseStatus(event, 204)
  return null
})
