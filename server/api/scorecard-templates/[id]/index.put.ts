import { and, eq, isNull } from 'drizzle-orm'
import { scorecardTemplate, scorecardTemplateCriterion } from '../../../database/schema'
import { scorecardTemplateIdParamSchema, updateScorecardTemplateSchema } from '../../../utils/schemas/scorecard'
import { assignCriterionKeys } from '../../../../shared/scorecards'

/**
 * PUT /api/scorecard-templates/:id
 *
 * Full replace, like the rules builder — the editor saves the whole rubric at
 * once. Safe to do destructively: interviews hold their own snapshot of the
 * criteria they were run with (see shared/scorecards.ts), so rewriting a
 * template never changes what a past panel was asked or invalidates their
 * ratings.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { scorecard: ['update'] })
  assertEmailVerified(session.user)
  const orgId = session.session.activeOrganizationId
  const { id } = await getValidatedRouterParams(event, scorecardTemplateIdParamSchema.parse)
  const body = await readValidatedBody(event, updateScorecardTemplateSchema.parse)

  const existing = await db.query.scorecardTemplate.findFirst({
    where: and(eq(scorecardTemplate.id, id), eq(scorecardTemplate.organizationId, orgId)),
    columns: { id: true, archivedAt: true, jobId: true },
  })
  if (!existing) throw createError({ statusCode: 404, statusMessage: 'Scorecard not found' })

  // Both the job the rubric belongs to now and the one it is being moved to.
  if (existing.jobId) await requireJobAccess(event, session, existing.jobId, 'manage')
  if (body.jobId && body.jobId !== existing.jobId) await requireJobAccess(event, session, body.jobId, 'manage')

  const criteria = assignCriterionKeys(body.criteria)
  const labels = body.scaleLabels?.filter(l => l.length > 0) ?? []
  const archivedAt = body.archived === undefined
    ? existing.archivedAt
    : body.archived ? existing.archivedAt ?? new Date() : null

  const saved = await db.transaction(async (tx) => {
    if (body.isDefault && !body.jobId) {
      await tx.update(scorecardTemplate)
        .set({ isDefault: false, updatedAt: new Date() })
        .where(and(
          eq(scorecardTemplate.organizationId, orgId),
          isNull(scorecardTemplate.jobId),
          eq(scorecardTemplate.isDefault, true),
        ))
    }

    const [template] = await tx.update(scorecardTemplate)
      .set({
        jobId: body.jobId ?? null,
        name: body.name,
        description: body.description ?? null,
        scaleMax: body.scaleMax,
        scaleLabels: labels.length ? labels : null,
        // An archived template is not offered anywhere, so leaving it flagged
        // as the default would mean an org with no default and no way to see why.
        isDefault: archivedAt ? false : body.isDefault,
        archivedAt,
        updatedAt: new Date(),
      })
      .where(and(eq(scorecardTemplate.id, id), eq(scorecardTemplate.organizationId, orgId)))
      .returning()

    if (!template) throw createError({ statusCode: 404, statusMessage: 'Scorecard not found' })

    await tx.delete(scorecardTemplateCriterion)
      .where(and(
        eq(scorecardTemplateCriterion.templateId, id),
        eq(scorecardTemplateCriterion.organizationId, orgId),
      ))

    const rows = await tx.insert(scorecardTemplateCriterion).values(
      criteria.map((c, index) => ({
        organizationId: orgId,
        templateId: id,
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
    action: 'updated',
    resourceType: 'scorecardTemplate',
    resourceId: id,
    metadata: { name: saved.name, criterionCount: saved.criteria.length, archived: !!saved.archivedAt },
  })

  logApiRequest(event, session, 'scorecard_template.updated', {
    template_id: id,
    criterion_count: saved.criteria.length,
  })

  return {
    ...saved,
    criteria: [...saved.criteria].sort((a, b) => a.displayOrder - b.displayOrder),
  }
})
