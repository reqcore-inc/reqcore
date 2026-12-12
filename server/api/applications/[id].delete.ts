import { and, eq } from 'drizzle-orm'
import { application, award, interview } from '../../database/schema'
import { applicationIdParamSchema } from '../../utils/schemas/application'
import { calendarBridge } from '../../utils/calendar-bridge'
import { eraseApplication } from '../../utils/erasure'

/**
 * DELETE /api/applications/:id
 *
 * Permanently removes an application and its application-specific data. The
 * candidate record and candidate documents are intentionally left untouched.
 *
 * The data graph itself is erased by `eraseApplication`, the shared service —
 * this route only owns authorization, the scheduled-interview guard, calendar
 * cancellation and the audit record. Re-implementing the delete here is what
 * previously left `activity_log` rows and chatbot messages behind.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { application: ['delete'] })
  const orgId = session.session.activeOrganizationId
  const { id } = await getValidatedRouterParams(event, applicationIdParamSchema.parse)
  await requireApplicationAccess(event, session, id, 'decide')

  const existing = await db.query.application.findFirst({
    where: and(eq(application.id, id), eq(application.organizationId, orgId)),
    columns: { id: true },
  })
  if (!existing) {
    throw createError({ statusCode: 404, statusMessage: 'Application not found' })
  }

  // An award carries signed agreements and a payment record. Deleting the
  // application would take them with it, so the award goes first, on purpose
  // (DELETE /api/awards/:id refuses once anything was sent, signed or paid).
  // Erasing the whole candidate for a GDPR request is a separate path.
  const linkedAward = await db.query.award.findFirst({
    where: and(eq(award.applicationId, id), eq(award.organizationId, orgId)),
    columns: { id: true },
  })
  if (linkedAward) {
    throw createError({
      statusCode: 409,
      statusMessage: 'This application has an award. Delete the award first, or erase the candidate if this is a data deletion request.',
    })
  }

  const applicationInterviews = await db.query.interview.findMany({
    where: and(eq(interview.applicationId, id), eq(interview.organizationId, orgId)),
    columns: {
      id: true,
      status: true,
      invitationSentAt: true,
      googleCalendarEventId: true,
      calendarProvider: true,
      createdById: true,
    },
  })
  const activeInvitation = applicationInterviews.find(row =>
    row.invitationSentAt && row.status === 'scheduled',
  )
  if (activeInvitation) {
    throw createError({
      statusCode: 409,
      statusMessage: 'Cancel scheduled interviews before deleting this application',
    })
  }

  const result = await eraseApplication(orgId, id)

  for (const row of applicationInterviews) {
    if (!row.googleCalendarEventId) continue
    calendarBridge.cancelEvent(row.createdById, row.googleCalendarEventId, row.calendarProvider).catch((error) => {
      logError('calendar.cancel_event_on_application_delete_failed', {
        organization_id: orgId,
        application_id: id,
        event_id: row.googleCalendarEventId,
        error_message: error instanceof Error ? error.message : String(error),
      })
    })
  }

  recordActivity({
    organizationId: orgId,
    actorId: session.user.id,
    action: 'deleted',
    resourceType: 'application',
    resourceId: id,
  })

  logInfo('application.erased', {
    organization_id: orgId,
    comments: result.comments,
    properties: result.properties,
    activity_logs: result.activityLogs,
    chatbot_messages: result.chatbotMessages,
    attachments: result.attachments,
  })

  setResponseStatus(event, 204)
  return null
})
