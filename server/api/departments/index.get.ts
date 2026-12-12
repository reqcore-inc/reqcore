import { listDepartmentsWithCounts } from '../../utils/departments'

/**
 * GET /api/departments
 * The organisation tree as a flat list ordered by path (parents before
 * children), with job and member counts. Every member may read it: the jobs
 * list filters on it.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { department: ['read'] })
  const orgId = session.session.activeOrganizationId

  return { departments: await listDepartmentsWithCounts(orgId) }
})
