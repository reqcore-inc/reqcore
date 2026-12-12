import { provisionOpenApplicationSchema } from '../../utils/schemas/openApplication'
import { provisionOpenApplication } from '../../utils/open-application'

/**
 * POST /api/open-application
 *
 * Set the organization up with an open application: the job, the form, a
 * pipeline stage per area of interest and a rule that routes each area into
 * its stage — plus the auto-acknowledgement, which is on by default.
 *
 * Requires `job: create` rather than an organization permission because what
 * it creates is a job, and whoever may not open a role should not be able to
 * open a permanently-live one.
 *
 * Idempotent: called twice, the second returns the existing one with
 * `created: false`.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { job: ['create'] })
  const orgId = session.session.activeOrganizationId

  const body = await readValidatedBody(event, provisionOpenApplicationSchema.parse)

  const result = await provisionOpenApplication({
    organizationId: orgId,
    actorId: session.user.id,
    areas: body.areas,
    // What this provisions is candidate-facing prose — a job description, three
    // form questions, the areas on them and the auto-reply — so it is written
    // in the organization's content language, not the visitor's UI locale.
    // `body.language` is only the fallback for an org that has never chosen
    // one, where the dashboard the admin is clicking in beats English.
    language: body.language,
  })

  // Deliberately NOT counted against the plan's active-role limit — see
  // `countOpenRoles` in server/utils/billing/plan.ts. An open application is a
  // permanent fixture of the career page, not a vacancy; charging a slot for
  // it would mean a workspace paying to keep its own front door open.

  setResponseStatus(event, result.created ? 201 : 200)
  return result
})
