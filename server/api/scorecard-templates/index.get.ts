import { and, asc, eq, inArray, isNull, or } from 'drizzle-orm'
import { scorecardTemplate, scorecardTemplateCriterion } from '../../database/schema'
import { scorecardTemplateQuerySchema } from '../../utils/schemas/scorecard'

/**
 * GET /api/scorecard-templates
 *
 * The org's scorecard library. With `?jobId=`, returns what is usable on that
 * job: the job's own rubrics plus every org-wide one. Archived templates are
 * excluded unless asked for — they stay attached to past interviews but should
 * not be offered for a new one.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { scorecard: ['read'] })
  const orgId = session.session.activeOrganizationId
  const query = await getValidatedQuery(event, scorecardTemplateQuerySchema.parse)

  const conditions = [eq(scorecardTemplate.organizationId, orgId)]
  if (query.jobId) {
    await requireJobAccess(event, session, query.jobId, 'view')
    const scope = or(isNull(scorecardTemplate.jobId), eq(scorecardTemplate.jobId, query.jobId))
    if (scope) conditions.push(scope)
  }
  else {
    // Job-scoped rubrics follow the jobs the member reaches; org-wide ones
    // (no job) are everyone's.
    const ctx = await getAccessContext(event, session)
    if (!ctx.orgWide) {
      const scope = or(isNull(scorecardTemplate.jobId), inArray(scorecardTemplate.jobId, visibleJobIdsSubquery(ctx)))
      if (scope) conditions.push(scope)
    }
  }
  if (!query.includeArchived) {
    conditions.push(isNull(scorecardTemplate.archivedAt))
  }

  const templates = await db
    .select()
    .from(scorecardTemplate)
    .where(and(...conditions))
    .orderBy(asc(scorecardTemplate.name))

  if (!templates.length) return { templates: [] }

  const criteria = await db
    .select()
    .from(scorecardTemplateCriterion)
    .where(eq(scorecardTemplateCriterion.organizationId, orgId))
    .orderBy(asc(scorecardTemplateCriterion.displayOrder))

  const byTemplate = new Map<string, typeof criteria>()
  for (const c of criteria) {
    const list = byTemplate.get(c.templateId) ?? []
    list.push(c)
    byTemplate.set(c.templateId, list)
  }

  return {
    templates: templates.map(t => ({ ...t, criteria: byTemplate.get(t.id) ?? [] })),
  }
})
