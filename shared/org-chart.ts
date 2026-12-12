/**
 * ─────────────────────────────────────────────
 * Org chart — folding the overview payload into a drawable tree
 * ─────────────────────────────────────────────
 *
 * The chart is: the organization at the root, the department tree beneath
 * it, and — so an org with no departments still has a chart — everyone who
 * is not placed in a department grouped by their org role. Owners and admins
 * are org-wide, so they sit in the root node rather than in a group.
 *
 * Pure: takes the overview payload and the labels for the synthetic group
 * nodes, returns the tree. No i18n or framework code here so it can be
 * unit-tested.
 */
import type { DepartmentRole } from './access'
import type { OrgRole } from './permissions'
import { primaryOrgRole } from './org-overview'

export interface OrgChartPerson {
  /** Stable key for lists: the user id, or the invited email while pending. */
  key: string
  userId: string | null
  name: string
  email: string
  image: string | null
  title: string | null
  /** Primary org role; `member` for an invitee whose org role is unknown. */
  orgRole: OrgRole
  departmentRole?: DepartmentRole
  pending: boolean
}

export type OrgChartNodeKind = 'org' | 'department' | 'group'

export interface OrgChartNode {
  id: string
  kind: OrgChartNodeKind
  name: string
  /** Everyone attached to this node, heads first. */
  people: OrgChartPerson[]
  /** Department heads, for the card's leadership line. */
  heads: OrgChartPerson[]
  openJobCount: number
  jobCount: number
  /** Materialised depth, root = 0. */
  depth: number
  children: OrgChartNode[]
}

export interface OrgChartInput {
  org: { id: string, name: string }
  members: Array<{
    userId: string
    role: string
    name: string
    email: string
    image: string | null
    title: string | null
  }>
  departments: Array<{
    id: string
    name: string
    parentId: string | null
    path: string
    jobCount: number
    openJobCount: number
  }>
  departmentMembers: Array<{
    departmentId: string
    userId: string | null
    role: DepartmentRole
    name: string | null
    email: string
    image: string | null
    pending: boolean
  }>
}

/** Labels for the synthetic nodes that hold people outside any department. */
export interface OrgChartGroupLabels {
  member: string
  hiringManager: string
  interviewer: string
}

const DEPARTMENT_ROLE_ORDER: Record<DepartmentRole, number> = { head: 0, recruiter: 1, viewer: 2 }
const ORG_ROLE_ORDER: Record<OrgRole, number> = { owner: 0, admin: 1, member: 2, hiringManager: 3, interviewer: 4 }

/** Which roles collect in a group node under the root when not in a department. */
const GROUPED_ROLES: Array<keyof OrgChartGroupLabels> = ['member', 'hiringManager', 'interviewer']

export function buildOrgChart(input: OrgChartInput, labels: OrgChartGroupLabels): OrgChartNode {
  const byUser = new Map(input.members.map(m => [m.userId, m]))

  const personFromMember = (m: OrgChartInput['members'][number]): OrgChartPerson => ({
    key: m.userId,
    userId: m.userId,
    name: m.name,
    email: m.email,
    image: m.image,
    title: m.title,
    orgRole: primaryOrgRole(m.role),
    pending: false,
  })

  const personFromDepartmentRow = (row: OrgChartInput['departmentMembers'][number]): OrgChartPerson => {
    const member = row.userId ? byUser.get(row.userId) : undefined
    return {
      key: row.userId ?? `invite:${row.email.toLowerCase()}`,
      userId: row.userId,
      name: row.name ?? member?.name ?? row.email,
      email: row.email,
      image: row.image ?? member?.image ?? null,
      title: member?.title ?? null,
      orgRole: member ? primaryOrgRole(member.role) : 'member',
      departmentRole: row.role,
      pending: row.pending,
    }
  }

  // Department nodes, nested by parentId. Orphans (parent missing) land under the root.
  const nodes = new Map<string, OrgChartNode>()
  for (const d of input.departments) {
    nodes.set(d.id, {
      id: d.id,
      kind: 'department',
      name: d.name,
      people: [],
      heads: [],
      openJobCount: d.openJobCount,
      jobCount: d.jobCount,
      depth: 1,
      children: [],
    })
  }
  for (const row of input.departmentMembers) {
    const node = nodes.get(row.departmentId)
    if (!node) continue
    const person = personFromDepartmentRow(row)
    node.people.push(person)
    if (row.role === 'head') node.heads.push(person)
  }
  for (const node of nodes.values()) {
    node.people.sort((a, b) =>
      DEPARTMENT_ROLE_ORDER[a.departmentRole ?? 'viewer'] - DEPARTMENT_ROLE_ORDER[b.departmentRole ?? 'viewer']
      || a.name.localeCompare(b.name))
  }

  const departmentRoots: OrgChartNode[] = []
  for (const d of input.departments) {
    const node = nodes.get(d.id)!
    const parent = d.parentId ? nodes.get(d.parentId) : undefined
    if (parent) {
      node.depth = parent.depth + 1
      parent.children.push(node)
    }
    else {
      departmentRoots.push(node)
    }
  }

  // Root: the org itself, with its org-wide leadership.
  const leadership = input.members
    .filter(m => ['owner', 'admin'].includes(primaryOrgRole(m.role)))
    .map(personFromMember)
    .sort((a, b) => ORG_ROLE_ORDER[a.orgRole] - ORG_ROLE_ORDER[b.orgRole] || a.name.localeCompare(b.name))

  // Everyone else who is not placed anywhere, grouped by org role.
  const placed = new Set(input.departmentMembers.map(r => r.userId).filter((id): id is string => !!id))
  const groups: OrgChartNode[] = []
  for (const role of GROUPED_ROLES) {
    const people = input.members
      .filter(m => primaryOrgRole(m.role) === role && !placed.has(m.userId))
      .map(personFromMember)
      .sort((a, b) => a.name.localeCompare(b.name))
    if (!people.length) continue
    groups.push({
      id: `group:${role}`,
      kind: 'group',
      name: labels[role],
      people,
      heads: [],
      openJobCount: 0,
      jobCount: 0,
      depth: 1,
      children: [],
    })
  }

  return {
    id: input.org.id,
    kind: 'org',
    name: input.org.name,
    people: leadership,
    heads: [],
    openJobCount: input.departments.length
      ? departmentRoots.reduce((sum, n) => sum + subtreeOpenJobs(n), 0)
      : 0,
    jobCount: 0,
    depth: 0,
    children: [...departmentRoots, ...groups],
  }
}

function subtreeOpenJobs(node: OrgChartNode): number {
  return node.openJobCount + node.children.reduce((sum, c) => sum + subtreeOpenJobs(c), 0)
}

/** Depth-first walk, for "expand all" and for finding a node by id. */
export function walkOrgChart(node: OrgChartNode, visit: (node: OrgChartNode) => void): void {
  visit(node)
  for (const child of node.children) walkOrgChart(child, visit)
}

export function findOrgChartNode(root: OrgChartNode, id: string | null): OrgChartNode | null {
  if (!id) return null
  let found: OrgChartNode | null = null
  walkOrgChart(root, (n) => {
    if (n.id === id) found = n
  })
  return found
}
