import { and, eq, isNull } from 'drizzle-orm'
import { scorecardTemplate, scorecardTemplateCriterion } from '../../database/schema'
import { createScorecardTemplateSchema } from '../../utils/schemas/scorecard'
import { assignCriterionKeys } from '../../../shared/scorecards'

/**
 * POST /api/scorecard-templates
 * Create a rubric: the questions a panel is asked and the scale they answer on.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { scorecard: ['create'] })
  assertEmailVerified(session.user)
  const orgId = session.session.activeOrganizationId
  const body = await readValidatedBody(event, createScorecardTemplateSchema.parse)

  if (body.jobId) await requireJobAccess(event, session, body.jobId, 'manage')

  const criteria = assignCriterionKeys(body.criteria)
  const labels = body.scaleLabels?.filter(l => l.length > 0) ?? []

  const created = await db.transaction(async (tx) => {
    // At most one org-wide default; a unique index backstops this, but clearing
    // the old one first is what makes "make this the default" a one-click action
    // rather than an error the user has to resolve.
    if (body.isDefault && !body.jobId) {
      await tx.update(scorecardTemplate)
        .set({ isDefault: false, updatedAt: new Date() })
        .where(and(
          eq(scorecardTemplate.organizationId, orgId),
          isNull(scorecardTemplate.jobId),
          eq(scorecardTemplate.isDefault, true),
        ))
    }

    const [template] = await tx.insert(scorecardTemplate).values({
      organizationId: orgId,
      jobId: body.jobId ?? null,
      name: body.name,
      description: body.description ?? null,
      scaleMax: body.scaleMax,
      scaleLabels: labels.length ? labels : null,
      isDefault: body.isDefault,
      createdById: session.user.id,
    }).returning()

    if (!template) throw createError({ statusCode: 500, statusMessage: 'Failed to create scorecard' })

    const rows = await tx.insert(scorecardTemplateCriterion).values(
      criteria.map((c, index) => ({
        organizationId: orgId,
        templateId: template.id,
        key: c.key,
        title: c.title,
        description: c.description ?? null,
        displayOrder: index,
      })),
    ).returning()

    return { ...template, criteria: rows }
  })

  recordActivity({
    organizationId: orgId,
    actorId: session.user.id,
    action: 'created',
    resourceType: 'scorecardTemplate',
    resourceId: created.id,
    metadata: { name: created.name, jobId: created.jobId, criterionCount: created.criteria.length },
  })

  trackEvent(event, session, 'scorecard_template created', {
    template_id: created.id,
    job_id: created.jobId,
    criterion_count: created.criteria.length,
    scale_max: created.scaleMax,
  })

  logApiRequest(event, session, 'scorecard_template.created', {
    template_id: created.id,
    criterion_count: created.criteria.length,
  })

  setResponseStatus(event, 201)
  return created
})
