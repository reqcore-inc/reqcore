import type { MaybeRefOrGetter } from 'vue'
import {
  effectivePipelineStages,
  findInterviewStage,
  isActiveStage,
  resolveStage,
  sortStages,
  stageActionLabel,
  stageButtonClasses,
  stageButtonQuietClasses,
  stageClasses,
  type PipelineStage,
  type StageColor,
  type StageCategory,
  type StageLike,
} from '~~/shared/pipeline-stages'

interface PipelineStagesResponse {
  stages: PipelineStage[]
  jobStages: PipelineStage[]
  customPipelineJobIds: string[]
  sharedJobCount: number
  applicationCounts: Record<string, number>
}

export interface PipelineChangeResult {
  changed: boolean
  moves: Array<{
    from: Pick<PipelineStage, 'key' | 'name'>
    to: Pick<PipelineStage, 'key' | 'name'>
    movedApplications: number
    updatedRules: number
  }>
  stages: PipelineStage[]
}

/**
 * Pipeline stages, shared by every component that renders or changes an
 * application's stage.
 *
 * One cached fetch per page load (`useFetch` key `pipeline-stages`) returns the
 * organization's shared pipeline plus every job's own stages, so the pipeline
 * tabs, badges, filters and dashboards all read the same data and a change
 * made on an editor page reaches them through `refresh()`.
 *
 * Pass `jobId` when the caller works on one job's applications: `stages` then
 * becomes the list that job actually uses (its own pipeline when it has one,
 * the shared one otherwise) — which is what "move to" buttons, pipeline tabs
 * and rule targets must offer. Without it, `stages` is the shared pipeline.
 * Labels and colours (`stage`, `label`, `classes`) always resolve against every
 * stage of the organization, so an application shows correctly wherever it
 * appears.
 *
 * Everything here tolerates a key it has never heard of — old audit entries
 * can name a stage that was deleted since — by falling back to a grey label
 * derived from the key (see `resolveStage`).
 */
export function usePipelineStages(jobId?: MaybeRefOrGetter<string | null | undefined>) {
  const { handlePreviewReadOnlyError } = usePreviewReadOnly()

  const { data, status, error, refresh } = useFetch<PipelineStagesResponse>('/api/pipeline-stages', {
    key: 'pipeline-stages',
    headers: useRequestHeaders(['cookie']),
    default: () => ({ stages: [], jobStages: [], customPipelineJobIds: [], sharedJobCount: 0, applicationCounts: {} }),
  })

  // A grants workspace reads untouched default names as Review / Shortlisted /
  // Awarded. Display only: the stored name is unchanged (see useAwardTerms).
  const { stageName } = useAwardTerms()
  const relabel = (list: readonly PipelineStage[]) => list.map((s) => {
    const name = stageName(s.name)
    return name === s.name ? s : { ...s, name }
  })
  const sharedStages = computed<PipelineStage[]>(() => sortStages(relabel(data.value?.stages ?? [])))
  const jobStages = computed<PipelineStage[]>(() => relabel(data.value?.jobStages ?? []))
  const allStages = computed<PipelineStage[]>(() => sortStages([...sharedStages.value, ...jobStages.value]))
  const customPipelineJobIds = computed(() => new Set(data.value?.customPipelineJobIds ?? []))
  const sharedJobCount = computed(() => data.value?.sharedJobCount ?? 0)
  const applicationCounts = computed(() => data.value?.applicationCounts ?? {})
  const isLoaded = computed(() => (data.value?.stages?.length ?? 0) > 0)

  function hasCustomPipeline(id: string | null | undefined): boolean {
    return !!id && customPipelineJobIds.value.has(id)
  }

  /** The stages `id` actually uses; the shared pipeline for no job. */
  function stagesFor(id: string | null | undefined): PipelineStage[] {
    if (!id) return sharedStages.value
    return effectivePipelineStages(sharedStages.value, jobStages.value, { id, hasCustomPipeline: hasCustomPipeline(id) })
  }

  const scopedJobId = computed(() => toValue(jobId) ?? null)
  const stages = computed<PipelineStage[]>(() => stagesFor(scopedJobId.value))
  const stageKeys = computed(() => stages.value.map(stage => stage.key))
  const activeStages = computed(() => stages.value.filter(isActiveStage))
  const isCustomPipeline = computed(() => hasCustomPipeline(scopedJobId.value))
  /** Key of the stage interview scheduling moves candidates into, if this pipeline has one. */
  const interviewStageKey = computed(() => findInterviewStage(stages.value)?.key ?? null)

  function stage(key: string, fallbackName?: string | null): StageLike {
    const found = resolveStage(allStages.value, key, fallbackName)
    const name = stageName(found.name)
    return name === found.name ? found : { ...found, name }
  }

  function label(key: string, fallbackName?: string | null): string {
    return stage(key, fallbackName).name
  }

  function classes(key: string) {
    return stageClasses(stage(key))
  }

  /** Every stage the application could move to from `currentKey`, in pipeline order. */
  function movesFrom(currentKey: string): PipelineStage[] {
    return stages.value.filter(s => s.key !== currentKey)
  }

  function isKnownKey(key: unknown): key is string {
    return typeof key === 'string' && stageKeys.value.includes(key)
  }

  // ── Mutations (editor pages) ───────────────────────────────────

  async function mutate<T>(run: () => Promise<T>): Promise<T> {
    try {
      const result = await run()
      await refresh()
      return result
    }
    catch (err) {
      handlePreviewReadOnlyError(err)
      throw err
    }
  }

  // URLs are widened to `string` on purpose: Nitro's typed `$fetch` tries to
  // match the path against every route and hits TypeScript's recursion limit
  // ("excessive stack depth") on this project's route table.
  const stagesUrl: string = '/api/pipeline-stages'

  function stageUrl(id: string): string {
    return `${stagesUrl}/${encodeURIComponent(id)}`
  }

  function createStage(payload: { name: string, color: StageColor, category: Exclude<StageCategory, 'new'>, afterKey?: string, jobId?: string }) {
    return mutate(() => $fetch<{ stage: PipelineStage, stages: PipelineStage[] }>(stagesUrl, { method: 'POST', body: payload }))
  }

  function updateStage(id: string, payload: { name?: string, color?: StageColor, category?: Exclude<StageCategory, 'new'> }) {
    return mutate(() => $fetch<{ stage: PipelineStage | undefined, stages: PipelineStage[] }>(stageUrl(id), { method: 'PATCH', body: payload }))
  }

  function deleteStage(id: string, moveTo: string) {
    return mutate(() => $fetch<{ movedApplications: number, updatedRules: number, stages: PipelineStage[] }>(stageUrl(id), { method: 'DELETE', query: { moveTo } }))
  }

  function reorderStages(ids: string[], forJobId?: string) {
    return mutate(() => $fetch<{ stages: PipelineStage[] }>(`${stagesUrl}/reorder`, { method: 'POST', body: { ids, jobId: forJobId } }))
  }

  function jobPipelineUrl(id: string, action: 'customize' | 'reset'): string {
    return `/api/jobs/${encodeURIComponent(id)}/pipeline/${action}`
  }

  /** Give a job its own pipeline (a copy of the shared one it can then edit). */
  async function customizeJobPipeline(id: string) {
    const result = await mutate(() => $fetch<PipelineChangeResult>(jobPipelineUrl(id, 'customize'), { method: 'POST' }))
    await refreshNuxtData(`job-${id}`)
    return result
  }

  /** Put a job back on the shared pipeline. */
  async function resetJobPipeline(id: string) {
    const result = await mutate(() => $fetch<PipelineChangeResult>(jobPipelineUrl(id, 'reset'), { method: 'POST' }))
    await refreshNuxtData(`job-${id}`)
    return result
  }

  return {
    stages,
    sharedStages,
    allStages,
    stageKeys,
    activeStages,
    interviewStageKey,
    isCustomPipeline,
    hasCustomPipeline,
    stagesFor,
    sharedJobCount,
    applicationCounts,
    isLoaded,
    status,
    error,
    refresh,
    stage,
    label,
    classes,
    movesFrom,
    isKnownKey,
    actionLabel: stageActionLabel,
    buttonClasses: stageButtonClasses,
    buttonQuietClasses: stageButtonQuietClasses,
    createStage,
    updateStage,
    deleteStage,
    reorderStages,
    customizeJobPipeline,
    resetJobPipeline,
  }
}
