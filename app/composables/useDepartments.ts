/**
 * Departments — the organisation tree and who holds a role in each node.
 *
 * `useDepartments()` reads the flat list from /api/departments (ordered by
 * materialised path, so parents come before children) and folds it into a
 * tree for the settings editor. Writes go through `$fetch` and refresh the
 * shared `departments` key so every consumer sees the change.
 *
 * `useDepartmentMembers(id)` follows one department's member list; pass a
 * ref or getter that may be `null` while nothing is selected.
 */
import type { DepartmentRole } from '~~/shared/access'
import type { AssignableOrgRole } from '~~/shared/permissions'

/**
 * Department writes are Enterprise Edition routes (ee/server/api/departments),
 * absent from a Community build's typed route table, so they go through an
 * untyped `$fetch`. The UI only offers them where the routes exist.
 */
const send = $fetch as unknown as <T = unknown>(url: string, options: { method: 'POST' | 'PATCH' | 'DELETE', body?: unknown }) => Promise<T>

export interface Department {
  id: string
  name: string
  parentId: string | null
  path: string
  jobCount: number
  openJobCount: number
  memberCount: number
}

export interface DepartmentNode extends Department {
  depth: number
  children: DepartmentNode[]
}

export interface DepartmentMember {
  id: string
  userId: string | null
  role: DepartmentRole
  name: string | null
  email: string
  image: string | null
  pending: boolean
  createdAt: string
}

interface DepartmentsResponse { departments: Department[] }
interface DepartmentMembersResponse { members: DepartmentMember[] }

/** Nest a path-ordered flat list. Orphans (parent missing) land at the top level. */
function buildTree(rows: Department[]): DepartmentNode[] {
  const nodes = new Map<string, DepartmentNode>()
  for (const row of rows) nodes.set(row.id, { ...row, depth: 0, children: [] })

  const roots: DepartmentNode[] = []
  for (const row of rows) {
    const node = nodes.get(row.id)!
    const parent = row.parentId ? nodes.get(row.parentId) : undefined
    if (parent) {
      node.depth = parent.depth + 1
      parent.children.push(node)
    }
    else {
      roots.push(node)
    }
  }
  return roots
}

export function useDepartments() {
  const { data, status, refresh } = useFetch<DepartmentsResponse>('/api/departments', {
    key: 'departments',
    headers: useRequestHeaders(['cookie']),
    default: () => ({ departments: [] }),
  })

  const departments = computed<Department[]>(() => data.value?.departments ?? [])
  const tree = computed<DepartmentNode[]>(() => buildTree(departments.value))
  const isLoading = computed(() => status.value === 'pending')

  async function createDepartment(input: { name: string, parentId?: string | null }) {
    const row = await send<Department>('/api/departments', {
      method: 'POST',
      body: { name: input.name, parentId: input.parentId ?? null },
    })
    await refresh()
    return row
  }

  async function updateDepartment(id: string, input: { name?: string, parentId?: string | null }) {
    const row = await send<Department>(`/api/departments/${id}`, {
      method: 'PATCH',
      body: input,
    })
    await refresh()
    return row
  }

  async function deleteDepartment(id: string) {
    await send(`/api/departments/${id}`, { method: 'DELETE' })
    await refresh()
  }

  return {
    departments,
    tree,
    isLoading,
    refresh,
    createDepartment,
    updateDepartment,
    deleteDepartment,
  }
}

export function useDepartmentMembers(departmentId: MaybeRefOrGetter<string | null>) {
  const requestFetch = useRequestFetch()

  const { data, status, refresh } = useAsyncData<DepartmentMembersResponse>(
    () => `department-members-${toValue(departmentId) ?? 'none'}`,
    async () => {
      const id = toValue(departmentId)
      if (!id) return { members: [] }
      return await requestFetch<DepartmentMembersResponse>(`/api/departments/${id}/members`)
    },
    {
      watch: [() => toValue(departmentId)],
      default: () => ({ members: [] }),
    },
  )

  const members = computed<DepartmentMember[]>(() => data.value?.members ?? [])
  const isLoading = computed(() => status.value === 'pending')

  async function addMember(input: {
    userId?: string
    email?: string
    role: DepartmentRole
    orgRole?: AssignableOrgRole
  }) {
    const id = toValue(departmentId)
    if (!id) throw new Error('No department selected')
    const row = await send(`/api/departments/${id}/members`, {
      method: 'POST',
      body: input,
    })
    await refresh()
    return row
  }

  async function removeMember(memberId: string) {
    const id = toValue(departmentId)
    if (!id) throw new Error('No department selected')
    await send(`/api/departments/${id}/members/${memberId}`, { method: 'DELETE' })
    await refresh()
  }

  return {
    members,
    isLoading,
    refresh,
    addMember,
    removeMember,
  }
}
