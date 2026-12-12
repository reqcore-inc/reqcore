import type { MaybeRefOrGetter } from 'vue'
import type { InternalApi } from 'nitropack/types'
import type { JobType, JobVisibility, SalaryUnit } from '~~/shared/job-types'

/**
 * Pinned to the detail route on purpose. A URL built from a template literal
 * (`/api/jobs/${id}`) is matched by Nuxt against every route it *could* be,
 * which includes any static sibling such as `/api/jobs/import-finn` — and a
 * sibling without a GET handler collapses the whole inferred response to `{}`.
 */
export type JobDetail = InternalApi['/api/jobs/:id']['get'] & {
  /** Row in the org's department tree; null for a free-text name or none. */
  departmentId?: string | null
}

/**
 * Composable for a single job detail with update and delete mutations.
 * Wraps `useFetch('/api/jobs/:id')` with a reactive key.
 */
export function useJob(id: MaybeRefOrGetter<string>) {
  const localePath = useLocalePath()
  const { handlePreviewReadOnlyError } = usePreviewReadOnly()
  const jobId = computed(() => toValue(id))

  const { data: job, status, error, refresh } = useFetch<JobDetail>(
    () => `/api/jobs/${jobId.value}`,
    {
      key: computed(() => `job-${jobId.value}`),
      headers: useRequestHeaders(['cookie']),
    },
  )

  /** Update job fields (partial) and refresh both detail and list caches */
  async function updateJob(payload: Partial<{
    title: string
    /**
     * A deliberate rename of the public URL — the server moves the slug for any
     * value it receives here, published or not, with nothing redirecting the old
     * one. Send it only when the recruiter actually changed it, and send the
     * editable base without the generated `-a1b2c3d4` suffix.
     */
    slug: string
    description: string | null
    /** Derived from the structured parts server-side — send those, not this. */
    location: string | null
    locationCity: string | null
    locationRegion: string | null
    locationCountry: string | null
    locationPostalCode: string | null
    type: JobType
    status: 'draft' | 'open' | 'closed' | 'archived'
    salaryMin: number | null
    salaryMax: number | null
    salaryCurrency: string | null
    salaryUnit: SalaryUnit | null
    salaryNegotiable: boolean
    remoteStatus: 'remote' | 'hybrid' | 'onsite' | null
    validThrough: Date | null
    phoneRequirement: 'hidden' | 'optional' | 'required'
    resumeRequirement: 'hidden' | 'optional' | 'required'
    requireCoverLetter: boolean
    /** Public page layout — see shared/job-page-design.ts */
    pageDesign: 'classic' | 'premium'
    /** Media-library image for the premium hero; null clears it. */
    heroAssetId: string | null
    heroPosition: number
    autoScoreOnApply: boolean
    analysisContext: { coverLetter: boolean, screeningAnswers: boolean, recruiterNotes: boolean }
    experienceLevel: 'junior' | 'mid' | 'senior' | 'lead' | null
    /** Display name — the picked department's name, or free text on an org without departments. */
    department: string | null
    /** Row in the org's department tree. Null clears it. */
    departmentId: string | null
    /** How many people this role is hiring. */
    openings: number
    /** Share of a full-time position, 1–100; null clears it. */
    positionPercentage: number | null
    /** Earliest start as YYYY-MM-DD; null reads as "as soon as possible". */
    startDate: string | null
    /** Public listing or reachable by link only — see shared/job-types.ts. */
    visibility: JobVisibility
    /** Whether to syndicate this role to external job boards. */
    distributeToBoards: boolean
  }>) {
    try {
      const updated = await $fetch(`/api/jobs/${jobId.value}`, {
        method: 'PATCH',
        body: payload,
      })
      await refresh()
      await refreshNuxtData('jobs')
      return updated
    } catch (error) {
      handlePreviewReadOnlyError(error)
      throw error
    }
  }

  /** Delete this job and navigate back to the list */
  async function deleteJob() {
    try {
      await $fetch(`/api/jobs/${jobId.value}`, { method: 'DELETE' })
    } catch (error) {
      handlePreviewReadOnlyError(error)
      throw error
    }
    await refreshNuxtData('jobs')
    await navigateTo(localePath('/dashboard/jobs'))
  }

  return { job, status, error, refresh, updateJob, deleteJob }
}
