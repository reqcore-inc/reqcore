/**
 * GET /api/me/access
 * The signed-in member's reach in the active organisation, for the client to
 * hide what it cannot use (talent bank for a panellist, the org-wide job list
 * for a hiring manager). Cosmetic only: every route enforces the same rules.
 */
export default defineEventHandler(async (event) => {
  const session = await requireAuth(event)
  const ctx = await getAccessContext(event, session)
  return {
    orgRole: ctx.orgRole,
    jobVisibility: ctx.jobVisibility,
    orgWide: ctx.orgWide,
    talentBank: ctx.talentBank,
    departmentGrants: ctx.departmentGrants.map(g => ({ departmentId: g.departmentId, role: g.role })),
    jobGrants: ctx.jobGrants,
  }
})
