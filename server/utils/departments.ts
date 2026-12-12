import { and, asc, eq, isNull, like, ne, sql } from 'drizzle-orm'
import { department, departmentMember, job } from '../database/schema'
import { DEPARTMENT_MAX_DEPTH, departmentPath } from '~~/shared/access'

/** Depth of a materialised path: `/a/b/` → 2. */
export function pathDepth(path: string): number {
  return path.split('/').filter(Boolean).length
}

/**
 * Create a department under `parentId` (null = top level) and return the row.
 * Depth is capped so the tree stays something a person can read.
 */
export async function createDepartment(input: {
  organizationId: string
  name: string
  parentId: string | null
}) {
  let parentPath: string | null = null
  if (input.parentId) {
    const parent = await db.query.department.findFirst({
      where: and(eq(department.id, input.parentId), eq(department.organizationId, input.organizationId)),
      columns: { path: true },
    })
    if (!parent) throw createError({ statusCode: 404, statusMessage: 'Parent department not found' })
    if (pathDepth(parent.path) >= DEPARTMENT_MAX_DEPTH) {
      throw createError({ statusCode: 400, statusMessage: `Departments can be at most ${DEPARTMENT_MAX_DEPTH} levels deep` })
    }
    parentPath = parent.path
  }

  await assertNameFree({ organizationId: input.organizationId, parentId: input.parentId, name: input.name })

  const id = crypto.randomUUID()
  const [row] = await db
    .insert(department)
    .values({
      id,
      organizationId: input.organizationId,
      name: input.name,
      parentId: input.parentId,
      path: departmentPath(parentPath, id),
    })
    .returning()
  return row!
}

/**
 * The unique index cannot catch two top-level departments with the same name
 * (NULL parents never collide), so sibling names are checked here, case-
 * insensitively, for every level.
 */
export async function assertNameFree(input: {
  organizationId: string
  parentId: string | null
  name: string
  exceptId?: string
}) {
  const clash = await db.query.department.findFirst({
    where: and(
      eq(department.organizationId, input.organizationId),
      input.parentId ? eq(department.parentId, input.parentId) : isNull(department.parentId),
      eq(sql`lower(${department.name})`, input.name.toLowerCase()),
      input.exceptId ? ne(department.id, input.exceptId) : undefined,
    ),
    columns: { id: true },
  })
  if (clash) throw createError({ statusCode: 409, statusMessage: 'A department with that name already exists here' })
}

/**
 * Move a department (and its whole subtree) under a new parent, rewriting
 * every descendant's path in one statement. Refuses cycles.
 */
export async function moveDepartment(input: {
  organizationId: string
  id: string
  parentId: string | null
}) {
  const row = await db.query.department.findFirst({
    where: and(eq(department.id, input.id), eq(department.organizationId, input.organizationId)),
    columns: { id: true, path: true, parentId: true },
  })
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Department not found' })
  if (row.parentId === input.parentId) return

  let parentPath: string | null = null
  if (input.parentId) {
    const parent = await db.query.department.findFirst({
      where: and(eq(department.id, input.parentId), eq(department.organizationId, input.organizationId)),
      columns: { path: true },
    })
    if (!parent) throw createError({ statusCode: 404, statusMessage: 'Parent department not found' })
    if (parent.path.startsWith(row.path)) {
      throw createError({ statusCode: 400, statusMessage: 'A department cannot be moved under itself' })
    }
    parentPath = parent.path
  }

  const [deepest] = await db
    .select({ depth: sql<number>`max(array_length(string_to_array(trim(both '/' from ${department.path}), '/'), 1))::int` })
    .from(department)
    .where(like(department.path, `${row.path}%`))
  const subtreeDepth = (deepest?.depth ?? pathDepth(row.path)) - pathDepth(row.path) + 1
  if (pathDepth(parentPath ?? '/') + subtreeDepth > DEPARTMENT_MAX_DEPTH) {
    throw createError({ statusCode: 400, statusMessage: `Departments can be at most ${DEPARTMENT_MAX_DEPTH} levels deep` })
  }

  const newPath = departmentPath(parentPath, row.id)
  await db.transaction(async (tx) => {
    await tx
      .update(department)
      .set({ parentId: input.parentId, updatedAt: new Date() })
      .where(eq(department.id, row.id))
    // Rewrite this node and every descendant: replace the old prefix.
    await tx
      .update(department)
      .set({ path: sql`${newPath} || substr(${department.path}, ${row.path.length + 1})` })
      .where(and(eq(department.organizationId, input.organizationId), like(department.path, `${row.path}%`)))
  })
}

/** Delete a leaf department with no jobs. Anything else is refused. */
export async function deleteDepartment(input: { organizationId: string, id: string }) {
  const row = await db.query.department.findFirst({
    where: and(eq(department.id, input.id), eq(department.organizationId, input.organizationId)),
    columns: { id: true },
  })
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Department not found' })

  const [children, jobs] = await Promise.all([
    db.$count(department, eq(department.parentId, row.id)),
    db.$count(job, eq(job.departmentId, row.id)),
  ])
  if (children > 0) throw createError({ statusCode: 409, statusMessage: 'Move or delete its sub-departments first' })
  if (jobs > 0) throw createError({ statusCode: 409, statusMessage: 'Move its jobs to another department first' })

  await db.delete(department).where(eq(department.id, row.id))
}

/**
 * The organisation tree as a flat list ordered by path (parents before
 * children), with job and member counts. Shared by /api/departments and the
 * organization overview so the two can never disagree on a count.
 */
export async function listDepartmentsWithCounts(organizationId: string) {
  // One row per department; the joins only feed the counts, and grouping by
  // the primary key lets the other columns ride along.
  return db
    .select({
      id: department.id,
      name: department.name,
      parentId: department.parentId,
      path: department.path,
      jobCount: sql<number>`count(distinct ${job.id})::int`,
      openJobCount: sql<number>`count(distinct case when ${job.status} = 'open' then ${job.id} end)::int`,
      memberCount: sql<number>`count(distinct ${departmentMember.id})::int`,
    })
    .from(department)
    .leftJoin(job, eq(job.departmentId, department.id))
    .leftJoin(departmentMember, eq(departmentMember.departmentId, department.id))
    .where(eq(department.organizationId, organizationId))
    .groupBy(department.id)
    .orderBy(asc(department.path))
}
