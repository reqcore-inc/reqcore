import type { MaybeRefOrGetter } from 'vue'
import type {
  ScorecardComparison,
  ScorecardCriterionSnapshot,
  ScorecardRecommendation,
  ScorecardStatus,
  ScorecardVisibility,
} from '~~/shared/scorecards'

/**
 * ─────────────────────────────────────────────
 * Interview scorecards — client
 * ─────────────────────────────────────────────
 *
 * Note what is *not* here: no client-side filtering of other people's answers.
 * The server withholds them (server/utils/scorecards.ts) and sends `hidden`
 * flags instead, so there is nothing in the page for a curious panellist to
 * inspect. `visibility` exists only to explain the blind, never to enforce it.
 */

export interface ScorecardTemplateCriterion {
  id: string
  key: string
  title: string
  description: string | null
  displayOrder: number
}

export interface ScorecardTemplate {
  id: string
  jobId: string | null
  name: string
  description: string | null
  scaleMax: number
  scaleLabels: string[] | null
  isDefault: boolean
  archivedAt: string | null
  createdAt: string
  updatedAt: string
  criteria: ScorecardTemplateCriterion[]
}

export interface ScorecardPanelMember {
  userId: string
  name: string
  email: string
  image: string | null
}

export interface ScorecardRating {
  criterionKey: string
  score: number | null
  comment: string | null
}

export interface Scorecard {
  id: string
  userId: string
  user: ScorecardPanelMember | null
  status: ScorecardStatus
  recommendation: ScorecardRecommendation | null
  summary: string | null
  submittedAt: string | null
  updatedAt: string
  ratings: ScorecardRating[]
  /** The server withheld this card's answers from the current viewer. */
  hidden: boolean
}

export interface InterviewScorecards {
  interviewId: string
  applicationId: string
  templateId: string | null
  criteria: ScorecardCriterionSnapshot[]
  scaleMax: number
  scaleLabels: string[] | null
  revealedAt: string | null
  visibility: ScorecardVisibility
  own: Scorecard | null
  others: Scorecard[]
  comparison: ScorecardComparison | null
}

interface InterviewScorecardsResponse {
  scorecard: InterviewScorecards | null
  suggestedPanel?: string[]
  unresolvedInterviewerEmails?: string[]
}

export interface ScorecardRound extends InterviewScorecards {
  interview: {
    id: string
    title: string
    type: string
    status: string
    scheduledAt: string
  }
}

interface ApplicationScorecardsResponse {
  applicationId: string
  rounds: ScorecardRound[]
  overall: ScorecardComparison | null
}

export interface SaveScorecardPayload {
  ratings: { criterionKey: string, score: number | null, comment: string | null }[]
  recommendation: ScorecardRecommendation | null
  summary: string | null
  submit: boolean
}

/** The org's rubric library. `jobId` narrows it to what a given job may use. */
export function useScorecardTemplates(options?: {
  jobId?: MaybeRefOrGetter<string | undefined>
  includeArchived?: MaybeRefOrGetter<boolean | undefined>
}) {
  const { handlePreviewReadOnlyError } = usePreviewReadOnly()

  const query = computed(() => {
    const q: Record<string, string | boolean> = {}
    const jobId = toValue(options?.jobId)
    if (jobId) q.jobId = jobId
    const includeArchived = toValue(options?.includeArchived)
    if (includeArchived) q.includeArchived = true
    return q
  })

  const { data, status, error, refresh } = useFetch<{ templates: ScorecardTemplate[] }>(
    '/api/scorecard-templates',
    {
      key: computed(() => `scorecard-templates-${JSON.stringify(query.value)}`),
      query,
      headers: useRequestHeaders(['cookie']),
    },
  )

  const templates = computed(() => data.value?.templates ?? [])

  async function createTemplate(payload: {
    name: string
    description?: string | null
    jobId?: string | null
    scaleMax: number
    scaleLabels?: string[] | null
    isDefault?: boolean
    criteria: { key?: string, title: string, description?: string | null }[]
  }) {
    try {
      const created = await $fetch<ScorecardTemplate>('/api/scorecard-templates', { method: 'POST', body: payload })
      await refresh()
      return created
    }
    catch (err) {
      handlePreviewReadOnlyError(err)
      throw err
    }
  }

  async function updateTemplate(id: string, payload: Parameters<typeof createTemplate>[0] & { archived?: boolean }) {
    try {
      const saved = await $fetch<ScorecardTemplate>(`/api/scorecard-templates/${id}`, { method: 'PUT', body: payload })
      await refresh()
      return saved
    }
    catch (err) {
      handlePreviewReadOnlyError(err)
      throw err
    }
  }

  async function deleteTemplate(id: string) {
    try {
      const result = await $fetch<{ id: string, archived: boolean }>(`/api/scorecard-templates/${id}`, { method: 'DELETE' })
      await refresh()
      return result
    }
    catch (err) {
      handlePreviewReadOnlyError(err)
      throw err
    }
  }

  return { templates, status, error, refresh, createTemplate, updateTemplate, deleteTemplate }
}

/** One interview's panel, as the current user is allowed to see it. */
export function useInterviewScorecards(interviewId: MaybeRefOrGetter<string>) {
  const { handlePreviewReadOnlyError } = usePreviewReadOnly()
  const id = computed(() => toValue(interviewId))

  const { data, status, error, refresh } = useFetch<InterviewScorecardsResponse>(
    () => `/api/interviews/${id.value}/scorecards`,
    {
      key: computed(() => `interview-scorecards-${id.value}`),
      headers: useRequestHeaders(['cookie']),
      immediate: !!id.value,
    },
  )

  const scorecard = computed(() => data.value?.scorecard ?? null)
  const suggestedPanel = computed(() => data.value?.suggestedPanel ?? [])
  /** Interviewer emails with no workspace account — they cannot hold a scorecard. */
  const unresolvedInterviewerEmails = computed(() => data.value?.unresolvedInterviewerEmails ?? [])

  async function attach(templateId: string, userIds?: string[]) {
    try {
      const result = await $fetch<InterviewScorecards>(`/api/interviews/${id.value}/scorecard`, {
        method: 'POST',
        body: { templateId, ...(userIds ? { userIds } : {}) },
      })
      await refresh()
      return result
    }
    catch (err) {
      handlePreviewReadOnlyError(err)
      throw err
    }
  }

  async function detach() {
    try {
      await $fetch(`/api/interviews/${id.value}/scorecard`, { method: 'DELETE' })
      await refresh()
    }
    catch (err) {
      handlePreviewReadOnlyError(err)
      throw err
    }
  }

  async function save(payload: SaveScorecardPayload) {
    try {
      const result = await $fetch<{ scorecard: InterviewScorecards, submitted: boolean, panelComplete: boolean }>(
        `/api/interviews/${id.value}/scorecards/me`,
        { method: 'PUT', body: payload },
      )
      await refresh()
      return result
    }
    catch (err) {
      handlePreviewReadOnlyError(err)
      throw err
    }
  }

  async function updatePanel(userIds: string[]) {
    try {
      const result = await $fetch<{ scorecard: InterviewScorecards }>(
        `/api/interviews/${id.value}/scorecards/panel`,
        { method: 'PUT', body: { userIds } },
      )
      await refresh()
      return result.scorecard
    }
    catch (err) {
      handlePreviewReadOnlyError(err)
      throw err
    }
  }

  async function reveal() {
    try {
      const result = await $fetch<{ scorecard: InterviewScorecards }>(
        `/api/interviews/${id.value}/scorecards/reveal`,
        { method: 'POST' },
      )
      await refresh()
      return result.scorecard
    }
    catch (err) {
      handlePreviewReadOnlyError(err)
      throw err
    }
  }

  return {
    scorecard,
    suggestedPanel,
    unresolvedInterviewerEmails,
    status,
    error,
    refresh,
    attach,
    detach,
    save,
    updatePanel,
    reveal,
  }
}

/** Every round's scorecards for one candidate — the decision view. */
export function useApplicationScorecards(applicationId: MaybeRefOrGetter<string>) {
  const id = computed(() => toValue(applicationId))

  const { data, status, error, refresh } = useFetch<ApplicationScorecardsResponse>(
    () => `/api/applications/${id.value}/scorecards`,
    {
      key: computed(() => `application-scorecards-${id.value}`),
      headers: useRequestHeaders(['cookie']),
      immediate: !!id.value,
    },
  )

  const rounds = computed(() => data.value?.rounds ?? [])
  const overall = computed(() => data.value?.overall ?? null)
  const pendingForMe = computed(() => rounds.value.filter(r => r.own?.status === 'pending').length)

  return { rounds, overall, pendingForMe, status, error, refresh }
}
