import { and, count, eq } from 'drizzle-orm'
import { interview, scorecardTemplate } from '../../../database/schema'
import { scorecardTemplateIdParamSchema } from '../../../utils/schemas/scorecard'

/**
 * DELETE /api/scorecard-templates/:id
 *
 * Archives rather than deletes once the rubric has been used on an interview.
 * The interview keeps its own snapshot of the questions either way, but the
 * template row is the only record of *which* rubric was chosen — and "we
 * evaluated them against our engineering scorecard" is the kind of thing an
 * employment dispute asks about. An unused template is genuinely deleted;
 * there is nothing to preserve.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { scorecard: ['delete'] })
  const orgId = session.session.activeOrganizationId
  const { id } = await getValidatedRouterParams(event, scorecardTemplateIdParamSchema.parse)

  const existing = await db.query.scorecardTemplate.findFirst({
    where: and(eq(scorecardTemplate.id, id), eq(scorecardTemplate.organizationId, orgId)),
    columns: { id: true, name: true },
  })
  if (!existing) throw createError({ statusCode: 404, statusMessage: 'Scorecard not found' })

  const [used] = await db
    .select({ count: count() })
    .from(interview)
    .where(and(
      eq(interview.organizationId, orgId),
      eq(interview.scorecardTemplateId, id),
    ))

  const archived = (used?.count ?? 0) > 0

  if (archived) {
    await db.update(scorecardTemplate)
      .set({ archivedAt: new Date(), isDefault: false, updatedAt: new Date() })
      .where(and(eq(scorecardTemplate.id, id), eq(scorecardTemplate.organizationId, orgId)))
  }
  else {
    await db.delete(scorecardTemplate)
      .where(and(eq(scorecardTemplate.id, id), eq(scorecardTemplate.organizationId, orgId)))
  }

  recordActivity({
    organizationId: orgId,
    actorId: session.user.id,
    action: archived ? 'updated' : 'deleted',
    resourceType: 'scorecardTemplate',
    resourceId: id,
    metadata: { name: existing.name, archived },
  })

  logApiRequest(event, session, archived ? 'scorecard_template.archived' : 'scorecard_template.deleted', {
    template_id: id,
  })

  return { id, archived }
})
