import type { MaybeRefOrGetter } from 'vue'
import type { DepartmentRole, JobRole } from '~~/shared/access'
import type { AssignableOrgRole } from '~~/shared/permissions'

// ── Response types (mirror server/api/jobs/[id]/members.get.ts) ─────
// Typed by hand: a template-literal URL under `/api/jobs/` is matched against
// every static sibling too, which collapses the inferred response to `{}`.

/** Someone granted a role directly on this job. */
export interface HiringTeamMember {
  id: string
  userId: string | null
  role: JobRole
  name: string | null
  email: string
  image: string | null
  /** Invited by email and not yet a member of the org. */
  pending: boolean
  createdAt: string
}

/** Someone who reaches the job through its department or one above it. */
export interface InheritedHiringTeamMember {
  id: string
  userId: string | null
  role: DepartmentRole
  departmentId: string
  departmentName: string
  name: string | null
  email: string
  image: string | null
  pending: boolean
}

export interface HiringTeamResponse {
  canManage: boolean
  members: HiringTeamMember[]
  inherited: InheritedHiringTeamMember[]
}

/**
 * useHiringTeam — the people who can work one job (shared/access.ts).
 *
 * Direct grants are editable here; inherited ones come from the department
 * tree and are managed under settings → departments.
 */
export function useHiringTeam(jobId: MaybeRefOrGetter<string>) {
  const { handlePreviewReadOnlyError } = usePreviewReadOnly()
  const id = computed(() => toValue(jobId))

  const requestFetch = useRequestFetch()
  const { data, status, error, refresh } = useAsyncData<HiringTeamResponse | null>(
    () => `job-${id.value}-hiring-team`,
    () => requestFetch<HiringTeamResponse>(`/api/jobs/${id.value}/members` as string),
    { default: () => null, watch: [id] },
  )

  const members = computed(() => data.value?.members ?? [])
  const inherited = computed(() => data.value?.inherited ?? [])
  const canManage = computed(() => data.value?.canManage ?? false)
  const isLoading = computed(() => status.value === 'pending')

  /**
   * Put someone on the team, by user id for an existing member or by email
   * for someone who has to be invited to the org first. Re-adding a person
   * changes their role.
   */
  async function addMember(input: {
    userId?: string
    email?: string
    role: JobRole
    /** Org role for an invitee. The server defaults it from the job role. */
    orgRole?: AssignableOrgRole
  }) {
    const url: string = `/api/jobs/${id.value}/members`
    try {
      const created = await $fetch<HiringTeamMember>(url, { method: 'POST', body: input })
      await refresh()
      return created
    } catch (err) {
      handlePreviewReadOnlyError(err)
      throw err
    }
  }

  async function removeMember(memberId: string) {
    const url: string = `/api/jobs/${id.value}/members/${memberId}`
    try {
      await $fetch(url, { method: 'DELETE' })
      await refresh()
    } catch (err) {
      handlePreviewReadOnlyError(err)
      throw err
    }
  }

  return { members, inherited, canManage, isLoading, error, refresh, addMember, removeMember }
}
