/**
 * useOrgOverview — the Organization page's single read.
 *
 * One request (`/api/organization/overview`) carries the org, its members,
 * the department tree with its members, and the signed-in member's own
 * standing. Shared under one key so the page's sections and the org chart
 * never disagree about who is where.
 */
import type { DepartmentRole, JobRole, JobVisibilityMode } from '~~/shared/access'

export interface OrgOverviewMember {
  memberId: string
  userId: string
  role: string
  joinedAt: string
  name: string
  email: string
  image: string | null
  title: string | null
}

export interface OrgOverviewDepartment {
  id: string
  name: string
  parentId: string | null
  path: string
  jobCount: number
  openJobCount: number
  memberCount: number
}

export interface OrgOverviewDepartmentMember {
  id: string
  departmentId: string
  userId: string | null
  role: DepartmentRole
  name: string | null
  email: string
  image: string | null
  pending: boolean
}

export interface OrgOverview {
  org: {
    id: string
    name: string
    slug: string
    logo: string | null
    createdAt: string
    memberCount: number
    pendingInvitations: number
    departmentCount: number
    openJobCount: number
  }
  me: {
    userId: string
    memberId: string
    role: string
    joinedAt: string
    jobVisibility: JobVisibilityMode
    orgWide: boolean
    talentBank: boolean
    departments: Array<{ id: string, name: string, role: DepartmentRole }>
    jobs: Array<{ jobId: string, title: string, status: string, role: JobRole }>
  }
  members: OrgOverviewMember[]
  departments: OrgOverviewDepartment[]
  departmentMembers: OrgOverviewDepartmentMember[]
}

export function useOrgOverview() {
  const { data, status, error, refresh } = useFetch<OrgOverview>('/api/organization/overview', {
    key: 'organization-overview',
    headers: useRequestHeaders(['cookie']),
  })

  const isLoading = computed(() => status.value === 'pending')

  return { overview: data, isLoading, error, refresh }
}
