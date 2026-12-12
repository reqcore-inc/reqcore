import type { Ref } from 'vue'
import type { JobType, JobVisibility, SalaryUnit } from '~~/shared/job-types'

/** Rows per request. The API caps `limit` at 100 (see server/utils/schemas/job.ts). */
const JOBS_PAGE_SIZE = 100

/**
 * Ceiling on how many pages we pull. At 100 a page this is 1000 roles — past
 * that a single list stops being usable anyway, and the cap keeps a runaway
 * import from firing an unbounded number of requests.
 */
const JOBS_MAX_PAGES = 10

/**
 * Composable for managing the jobs list with filtering, pagination, and mutations.
 * Wraps `/api/jobs` with a singleton key for shared state.
 *
 * Every consumer works on the whole list rather than a page of it: the list
 * page searches, filters, sorts by urgency and splits "needs attention" from
 * the rest client-side, and `ApplicationsList` builds a jobId → title map from
 * it. One 20-row page silently broke all of that — filtering for "archived" in
 * a 40-job org only ever searched the 20 newest, and applications on older
 * roles came out without a job title. So fetch every page here, in parallel
 * once the first response tells us the total.
 */
export function useJobs(options?: {
  status?: Ref<string | undefined> | string
}) {
  const { handlePreviewReadOnlyError } = usePreviewReadOnly()

  const query = computed(() => ({
    ...(toValue(options?.status) && { status: toValue(options?.status) }),
  }))

  const requestHeaders = useRequestHeaders(['cookie'])

  const { data, status: fetchStatus, error, refresh } = useAsyncData('jobs', async () => {
    const fetchPage = (page: number) => $fetch('/api/jobs', {
      query: { ...query.value, page, limit: JOBS_PAGE_SIZE },
      headers: requestHeaders,
    })

    const first = await fetchPage(1)
    const pageCount = Math.min(Math.ceil(first.total / JOBS_PAGE_SIZE), JOBS_MAX_PAGES)
    const rest = pageCount > 1
      ? await Promise.all(Array.from({ length: pageCount - 1 }, (_, i) => fetchPage(i + 2)))
      : []

    // Offset paging over a list ordered by creation date can repeat or drop a
    // row when someone creates a job mid-loop; keying by id at least keeps the
    // repeats out.
    const byId = new Map<string, (typeof first)['data'][number]>()
    for (const page of [first, ...rest]) {
      for (const job of page.data) byId.set(job.id, job)
    }

    return { ...first, data: [...byId.values()] }
  }, { watch: [query] })

  /**
   * One row of GET /api/jobs. The department pair is spelled out so the list
   * page can filter on it whether or not the route type has caught up: `department`
   * is the display name, `departmentId` the row in the org tree (null for a
   * free-text name on an org without departments).
   */
  type JobListItem = NonNullable<typeof data.value>['data'][number] & {
    department?: string | null
    departmentId?: string | null
  }

  const jobs = computed<JobListItem[]>(() => data.value?.data ?? [])
  const total = computed(() => data.value?.total ?? 0)

  /** Create a new job and refresh the list */
  async function createJob(payload: {
    title: string
    description?: string
    locationCity?: string | null
    locationRegion?: string | null
    locationCountry?: string | null
    locationPostalCode?: string | null
    type?: JobType
    experienceLevel?: 'junior' | 'mid' | 'senior' | 'lead' | null
    remoteStatus?: 'remote' | 'hybrid' | 'onsite'
    /** Display name — the picked department's name, or free text on an org without departments. */
    department?: string | null
    /** Row in the org's department tree. Null clears it. */
    departmentId?: string | null
    /** When applications close. Null means no fixed deadline. */
    validThrough?: Date | null
    /** How many people this role is hiring. Defaults to one. */
    openings?: number
    /** Share of a full-time position, 1–100. */
    positionPercentage?: number | null
    /** Earliest start as YYYY-MM-DD. */
    startDate?: string | null
    /** Public listing or reachable by link only. Defaults to public. */
    visibility?: JobVisibility
    /** Pay range, as the boards index it. Omitted or null means "not stated". */
    salaryMin?: number | null
    salaryMax?: number | null
    salaryCurrency?: string | null
    salaryUnit?: SalaryUnit | null
    salaryNegotiable?: boolean
    phoneRequirement?: 'hidden' | 'optional' | 'required'
    resumeRequirement?: 'hidden' | 'optional' | 'required'
    requireCoverLetter?: boolean
    /** Public job/application page layout. */
    pageDesign?: 'classic' | 'premium'
    /** Media-library image for the premium hero. Null means no photo. */
    heroAssetId?: string | null
    /** Vertical focal point of the hero photo, 0–100 percent. */
    heroPosition?: number
    autoScoreOnApply?: boolean
    status?: 'draft' | 'open'
    /** Whether to syndicate this role to external job boards. Defaults on. */
    distributeToBoards?: boolean
    /** Marks a role created to try the product out — kept off all public surfaces. */
    isTest?: boolean
    questions?: Array<{
      label: string
      type: 'short_text' | 'long_text' | 'single_select' | 'multi_select' | 'number' | 'date' | 'url' | 'checkbox' | 'file_upload' | 'ranking'
      description?: string
      required: boolean
      options?: string[]
      displayOrder: number
    }>
    criteria?: Array<{
      key: string
      name: string
      description?: string
      category: 'technical' | 'experience' | 'soft_skills' | 'education' | 'culture' | 'custom'
      maxScore: number
      weight: number
      displayOrder: number
    }>
  }) {
    try {
      const created = await $fetch('/api/jobs', {
        method: 'POST',
        body: payload,
      })
      await refresh()
      return created
    } catch (error) {
      handlePreviewReadOnlyError(error)
      throw error
    }
  }

  /** Delete a job by ID and refresh the list */
  async function deleteJob(id: string) {
    try {
      await $fetch(`/api/jobs/${id}`, { method: 'DELETE' })
    } catch (error) {
      handlePreviewReadOnlyError(error)
      throw error
    }
    await refresh()
  }

  return {
    jobs,
    total,
    fetchStatus,
    error,
    refresh,
    createJob,
    deleteJob,
  }
}
