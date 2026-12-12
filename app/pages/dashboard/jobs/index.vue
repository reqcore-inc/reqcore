<script setup lang="ts">
import {
  Briefcase, Bell, Kanban,
  MapPin, Search, SlidersHorizontal, X,
  LayoutGrid, List, Table2, ArrowUp, ArrowDown, ArrowUpDown, Megaphone,
} from 'lucide-vue-next'
import { stageClasses, sumStageCounts } from '~~/shared/pipeline-stages'
import { type JobType } from '~~/shared/job-types'

definePageMeta({
  layout: 'dashboard',
  middleware: ['auth', 'require-org'],
})

const { t } = useI18n()
const { tw, mode: workspaceMode } = useAwardTerms()
/** Grant programmes have no employment type; the wizard hides it, so the list does too. */
const isGrants = computed(() => workspaceMode.value === 'grants')

useSeoMeta({
  title: () => tw('dashboard.jobs.list.seoTitle'),
  description: () => tw('dashboard.jobs.list.seoDescription'),
})

const { activeOrg } = useCurrentOrg()
const localePath = useLocalePath()

// ─────────────────────────────────────────────
// Stage config for clickable pipeline counts
// ─────────────────────────────────────────────

// Each job's tiles follow the stages that job actually uses (its own pipeline
// when it has one, the shared one otherwise); `pipeline` on each job is a map
// of stage key → count from GET /api/jobs.
const { stagesFor } = usePipelineStages()

function stageConfigFor(jobId: string) {
  return stagesFor(jobId).map(stage => ({
    key: stage.key,
    label: stage.name,
    category: stage.category,
    textColor: stageClasses(stage).text,
    bgColor: stageClasses(stage).tile,
  }))
}

function getStageCount(pipeline: any, key: string): number {
  return pipeline?.[key] ?? 0
}

/**
 * Tiles shown for a job's pipeline, capped so a long pipeline doesn't turn a
 * job card into a wall of mostly-empty boxes (an open application routed by
 * department can easily run to ten stages). Past the cap the stages holding
 * candidates win — a job with people in two of eleven stages should show those
 * two — and the rest collapse into one overflow tile carrying their combined
 * count. Ties keep pipeline order, so an empty pipeline still reads new →
 * hired → rejected rather than an arbitrary shuffle.
 *
 * Six is the cap because both grids (3 columns in the gallery, 6 in the list)
 * divide into it evenly, so every card ends on a full row and cards in a row
 * stay the same height.
 */
const MAX_STAGE_TILES = 6

function pipelineTilesFor(jobId: string, pipeline: any) {
  const all = stageConfigFor(jobId).map(stage => ({
    ...stage,
    count: getStageCount(pipeline, stage.key),
  }))
  if (all.length <= MAX_STAGE_TILES) return all

  const shown = new Set(
    all
      .map((stage, order) => ({ order, count: stage.count }))
      .sort((a, b) => b.count - a.count || a.order - b.order)
      .slice(0, MAX_STAGE_TILES - 1)
      .map(s => s.order),
  )
  const hidden = all.filter((_, order) => !shown.has(order))

  return [
    ...all.filter((_, order) => shown.has(order)),
    {
      key: null,
      label: t('dashboard.jobs.list.moreStages', { count: hidden.length }),
      category: 'in_progress' as const,
      textColor: stageClasses({ color: 'gray' }).text,
      bgColor: stageClasses({ color: 'gray' }).tile,
      count: hidden.reduce((sum, stage) => sum + stage.count, 0),
    },
  ]
}

/** Where a pipeline tile links: its own stage, or the whole board for the overflow tile. */
function stageTileLink(jobId: string, stageKey: string | null) {
  return localePath(stageKey ? `/dashboard/jobs/${jobId}?stage=${stageKey}` : `/dashboard/jobs/${jobId}`)
}

// ─────────────────────────────────────────────
// Fetch jobs with pipeline data
// ─────────────────────────────────────────────

const { jobs, total, fetchStatus, error, refresh } = useJobs()

// ─────────────────────────────────────────────
// Job status config
// ─────────────────────────────────────────────

const statusBadgeClasses: Record<string, string> = {
  draft: 'bg-surface-100 text-surface-600 dark:bg-surface-800 dark:text-surface-400',
  open: 'bg-success-50 text-success-700 dark:bg-success-950 dark:text-success-400',
  closed: 'bg-warning-50 text-warning-700 dark:bg-warning-950 dark:text-warning-400',
  archived: 'bg-surface-100 text-surface-400 dark:bg-surface-800 dark:text-surface-500',
}

const {
  typeLabels,
  typeOptions,
  experienceOptions,
  remoteOptions,
  statusLabels,
} = useJobLabels()

// ─────────────────────────────────────────────
// View mode (gallery | table)
// ─────────────────────────────────────────────

type ViewMode = 'gallery' | 'list' | 'table'

// ─────────────────────────────────────────────
// Search + filters
// ─────────────────────────────────────────────

const search = ref('')
const drawerOpen = ref(false)

type StatusFilter = 'open' | 'draft' | 'closed' | 'archived'
type TypeFilter = JobType
type ExperienceFilter = 'junior' | 'mid' | 'senior' | 'lead'
type RemoteFilter = 'remote' | 'hybrid' | 'onsite'

const statusFilter = ref<StatusFilter[]>([])
const typeFilter = ref<TypeFilter[]>([])
const experienceFilter = ref<ExperienceFilter[]>([])
const remoteFilter = ref<RemoteFilter[]>([])
/** Department ids, plus `NO_DEPARTMENT` for roles that sit outside the tree. */
const departmentFilter = ref<string[]>([])

const NO_DEPARTMENT = '__none__'

// Shares its cache with useDepartments() through the key. The filter only
// renders once the org has a tree; small orgs never see it.
const { data: departmentsData } = useFetch('/api/departments', { key: 'departments' })

const departmentOptions = computed<{ value: string, label: string }[]>(() => {
  const rows = departmentsData.value?.departments ?? []
  if (!rows.length) return []
  return [
    ...rows.map(d => ({
      value: d.id,
      label: `${'\u2003'.repeat(Math.max(0, d.path.split('/').filter(Boolean).length - 1))}${d.name}`,
    })),
    { value: NO_DEPARTMENT, label: t('dashboard.jobs.list.noDepartment') },
  ]
})

const hasDepartments = computed(() => departmentOptions.value.length > 0)

const statusOptions = computed<{ value: StatusFilter, label: string }[]>(() => [
  { value: 'open', label: statusLabels.value.open },
  { value: 'draft', label: statusLabels.value.draft },
  { value: 'closed', label: statusLabels.value.closed },
  { value: 'archived', label: statusLabels.value.archived },
])

function toggleIn<T>(arr: T[], value: T): T[] {
  return arr.includes(value) ? arr.filter(v => v !== value) : [...arr, value]
}

function toggleStatus(v: StatusFilter) { statusFilter.value = toggleIn(statusFilter.value, v) }
function toggleType(v: TypeFilter) { typeFilter.value = toggleIn(typeFilter.value, v) }
function toggleExperience(v: ExperienceFilter) { experienceFilter.value = toggleIn(experienceFilter.value, v) }
function toggleRemote(v: RemoteFilter) { remoteFilter.value = toggleIn(remoteFilter.value, v) }
function toggleDepartment(v: string) { departmentFilter.value = toggleIn(departmentFilter.value, v) }

const activeFilterCount = computed(() =>
  statusFilter.value.length
  + typeFilter.value.length
  + experienceFilter.value.length
  + remoteFilter.value.length
  + departmentFilter.value.length,
)

function clearFilters() {
  statusFilter.value = []
  typeFilter.value = []
  experienceFilter.value = []
  remoteFilter.value = []
  departmentFilter.value = []
}

const filteredJobs = computed(() => {
  const q = search.value.trim().toLowerCase()
  return jobs.value.filter((j: any) => {
    if (q) {
      const hay = `${j.title ?? ''} ${j.location ?? ''} ${j.department ?? ''} ${j.description ?? ''}`.toLowerCase()
      if (!hay.includes(q)) return false
    }
    if (statusFilter.value.length && !statusFilter.value.includes(j.status)) return false
    if (typeFilter.value.length && !typeFilter.value.includes(j.type)) return false
    if (experienceFilter.value.length) {
      if (!j.experienceLevel || !experienceFilter.value.includes(j.experienceLevel)) return false
    }
    if (remoteFilter.value.length) {
      if (!j.remoteStatus || !remoteFilter.value.includes(j.remoteStatus)) return false
    }
    if (departmentFilter.value.length) {
      if (!departmentFilter.value.includes(j.departmentId ?? NO_DEPARTMENT)) return false
    }
    return true
  })
})

// ─────────────────────────────────────────────
// Table sort
// ─────────────────────────────────────────────

type SortKey = 'title' | 'status' | 'type' | 'location' | 'new' | 'active' | 'created'
type SortDir = 'asc' | 'desc'

const sortKey = ref<SortKey>('created')
const sortDir = ref<SortDir>('desc')

function toggleSort(key: SortKey) {
  if (sortKey.value === key) {
    sortDir.value = sortDir.value === 'asc' ? 'desc' : 'asc'
  }
  else {
    sortKey.value = key
    sortDir.value = key === 'created' || key === 'new' || key === 'active' ? 'desc' : 'asc'
  }
}

// ─────────────────────────────────────────────
// Sort jobs by urgency (gallery) or column (table)
// ─────────────────────────────────────────────

const statusPriority: Record<string, number> = {
  open: 0,
  draft: 1,
  closed: 2,
  archived: 3,
}

/** Everyone not in a rejected-type stage (hired included). */
function totalActive(jobId: string, pipeline: any) {
  return sumStageCounts(pipeline, stagesFor(jobId), stage => stage.category !== 'rejected')
}

/**
 * Whether a job has never received an application. Unlike `totalActive`, this
 * counts rejected candidates — a role that rejected five people has a
 * pipeline problem, not a distribution problem, and shouldn't be nudged to
 * promote itself.
 */
function hasNoApplicants(jobId: string, pipeline: any) {
  return sumStageCounts(pipeline, stagesFor(jobId)) === 0
}

/**
 * Applicants on this job the signed-in user has never opened (server-side read
 * receipts, see server/utils/applicationViews.ts). This — not the size of the
 * `new` stage — is what "needs attention" means: a stack of 224 applications
 * someone has already read through isn't a to-do, and moving candidates along
 * the pipeline is a separate decision from having looked at them.
 */
function unviewedCount(j: any): number {
  return j?.unviewed ?? 0
}

const sortedJobs = computed(() => {
  const list = [...filteredJobs.value]
  if (sortKey.value !== 'created' || sortDir.value !== 'desc') {
    // Table-style sort
    const dir = sortDir.value === 'asc' ? 1 : -1
    list.sort((a, b) => {
      switch (sortKey.value) {
        case 'title': return dir * (a.title ?? '').localeCompare(b.title ?? '')
        case 'status': return dir * (statusPriority[a.status] ?? 9) - dir * (statusPriority[b.status] ?? 9)
        case 'type': return dir * (a.type ?? '').localeCompare(b.type ?? '')
        case 'location': return dir * (a.location ?? '').localeCompare(b.location ?? '')
        case 'new': return dir * ((a.pipeline?.new ?? 0) - (b.pipeline?.new ?? 0))
        case 'active': return dir * (totalActive(a.id, a.pipeline) - totalActive(b.id, b.pipeline))
        case 'created': return dir * (new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
        default: return 0
      }
    })
    return list
  }

  // Default gallery urgency sort
  list.sort((a, b) => {
    const aPriority = statusPriority[a.status] ?? 9
    const bPriority = statusPriority[b.status] ?? 9
    if (aPriority !== bPriority) return aPriority - bPriority
    const aUnviewed = unviewedCount(a)
    const bUnviewed = unviewedCount(b)
    if (aUnviewed !== bUnviewed) return bUnviewed - aUnviewed
    const aActive = totalActive(a.id, a.pipeline)
    const bActive = totalActive(b.id, b.pipeline)
    if (aActive !== bActive) return bActive - aActive
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  })
  return list
})

// ─────────────────────────────────────────────
// Group jobs: needs attention + others (gallery only)
// ─────────────────────────────────────────────

const jobsNeedingAttention = computed(() =>
  sortedJobs.value.filter(j => j.status === 'open' && unviewedCount(j) > 0),
)

const otherJobs = computed(() =>
  sortedJobs.value.filter(j => !(j.status === 'open' && unviewedCount(j) > 0)),
)

// ─────────────────────────────────────────────
// Saved views
// ─────────────────────────────────────────────

type JobsViewSettings = {
  statusFilter: StatusFilter[]
  typeFilter: TypeFilter[]
  experienceFilter: ExperienceFilter[]
  remoteFilter: RemoteFilter[]
  departmentFilter: string[]
  viewMode: ViewMode
  sortKey: SortKey
  sortDir: SortDir
}

const defaultSettings: JobsViewSettings = {
  statusFilter: [],
  typeFilter: [],
  experienceFilter: [],
  remoteFilter: [],
  departmentFilter: [],
  viewMode: 'gallery',
  sortKey: 'created',
  sortDir: 'desc',
}

const viewMode = ref<ViewMode>('gallery')

const currentSettings = computed<JobsViewSettings>(() => ({
  statusFilter: [...statusFilter.value],
  typeFilter: [...typeFilter.value],
  experienceFilter: [...experienceFilter.value],
  remoteFilter: [...remoteFilter.value],
  departmentFilter: [...departmentFilter.value],
  viewMode: viewMode.value,
  sortKey: sortKey.value,
  sortDir: sortDir.value,
}))

function applySettings(s: JobsViewSettings) {
  statusFilter.value = [...(s.statusFilter ?? [])]
  typeFilter.value = [...(s.typeFilter ?? [])]
  experienceFilter.value = [...(s.experienceFilter ?? [])]
  remoteFilter.value = [...(s.remoteFilter ?? [])]
  departmentFilter.value = [...(s.departmentFilter ?? [])]
  viewMode.value = s.viewMode ?? 'gallery'
  sortKey.value = s.sortKey ?? 'created'
  sortDir.value = s.sortDir ?? 'desc'
}

const {
  views,
  activeViewId,
  applyView,
  saveView,
  updateView,
  deleteView,
  setDefault,
  clearActive,
} = useSavedViews<JobsViewSettings>('jobs', defaultSettings)

// ─────────────────────────────────────────────
// Persist current filters/sort/search across refresh
// ─────────────────────────────────────────────

const STATE_STORAGE_KEY = 'reqcore:jobs:view-state'

type PersistedJobsState = JobsViewSettings & {
  search?: string
  activeViewId?: string | null
}

function loadPersistedState(): PersistedJobsState | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(STATE_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed as PersistedJobsState : null
  }
  catch {
    return null
  }
}

function asArray<T>(v: unknown): T[] {
  return Array.isArray(v) ? v as T[] : []
}

const stateRestored = ref(false)

onMounted(() => {
  nextTick(() => {
    const persisted = loadPersistedState()
    if (persisted) {
      // Restored state wins over the default saved view. Drop the active view
      // reference if that view has since been deleted.
      const id = persisted.activeViewId ?? null
      activeViewId.value = id && views.value.some(v => v.id === id) ? id : null
      applySettings({
        ...defaultSettings,
        ...persisted,
        statusFilter: asArray(persisted.statusFilter),
        typeFilter: asArray(persisted.typeFilter),
        experienceFilter: asArray(persisted.experienceFilter),
        remoteFilter: asArray(persisted.remoteFilter),
        departmentFilter: asArray(persisted.departmentFilter),
      })
      search.value = typeof persisted.search === 'string' ? persisted.search : ''
    }
    else if (activeViewId.value) {
      const s = applyView(activeViewId.value)
      if (s) applySettings(s)
    }
    stateRestored.value = true
  })
})

watch([currentSettings, search, activeViewId], () => {
  if (!stateRestored.value || typeof window === 'undefined') return
  const state: PersistedJobsState = {
    ...currentSettings.value,
    search: search.value,
    activeViewId: activeViewId.value,
  }
  try {
    window.localStorage.setItem(STATE_STORAGE_KEY, JSON.stringify(state))
  }
  catch {
    // ignore quota errors
  }
})

function settingsEqual(a: JobsViewSettings, b: JobsViewSettings) {
  return a.viewMode === b.viewMode
    && a.sortKey === b.sortKey
    && a.sortDir === b.sortDir
    && JSON.stringify(a.statusFilter ?? []) === JSON.stringify(b.statusFilter ?? [])
    && JSON.stringify(a.typeFilter ?? []) === JSON.stringify(b.typeFilter ?? [])
    && JSON.stringify(a.experienceFilter ?? []) === JSON.stringify(b.experienceFilter ?? [])
    && JSON.stringify(a.remoteFilter ?? []) === JSON.stringify(b.remoteFilter ?? [])
    && JSON.stringify(a.departmentFilter ?? []) === JSON.stringify(b.departmentFilter ?? [])
}

const isDirty = computed(() => {
  const view = views.value.find(v => v.id === activeViewId.value)
  if (!view) return false
  return !settingsEqual(currentSettings.value, { ...defaultSettings, ...view.settings })
})

function onSelectView(id: string | null) {
  if (id == null) {
    clearActive()
    applySettings(defaultSettings)
    return
  }
  const s = applyView(id)
  if (s) applySettings(s)
}

function onSaveView(name: string) {
  saveView(name, currentSettings.value)
}

function onUpdateView(id: string) {
  updateView(id, { settings: currentSettings.value })
}

// ─────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────

const isEmpty = computed(() => jobs.value.length === 0)
const noResults = computed(() => !isEmpty.value && filteredJobs.value.length === 0)
</script>

<template>
  <div class="mx-auto max-w-6xl">
    <!-- ─── Header ─── -->

    <!-- ─── Loading ─── -->
    <div v-if="fetchStatus === 'pending'">
      <div class="space-y-4">
        <div
          v-for="i in 3"
          :key="i"
          class="card p-5 animate-pulse"
        >
          <div class="flex items-center justify-between mb-4">
            <div class="h-5 w-48 bg-surface-200 dark:bg-surface-700 rounded" />
            <div class="h-5 w-16 bg-surface-200 dark:bg-surface-700 rounded-full" />
          </div>
          <div class="h-2 w-full bg-surface-200 dark:bg-surface-700 rounded mb-3" />
          <div class="flex gap-4">
            <div class="h-4 w-20 bg-surface-200 dark:bg-surface-700 rounded" />
            <div class="h-4 w-20 bg-surface-200 dark:bg-surface-700 rounded" />
          </div>
        </div>
      </div>
    </div>

    <!-- ─── Error ─── -->
    <div
      v-else-if="error"
      class="rounded-lg border border-danger-200 dark:border-danger-900 bg-danger-50 dark:bg-danger-950 p-4 text-sm text-danger-700 dark:text-danger-400"
    >
      {{ tw('dashboard.jobs.list.loadError') }}
      <button class="underline ml-1" @click="refresh()">{{ $t('dashboard.jobs.list.retry') }}</button>
    </div>

    <!-- ─── Empty state ─── -->
    <RecruitingEmptyState v-else-if="isEmpty" />

    <!-- ─── Jobs content ─── -->
    <template v-else>
      <!-- ─── Toolbar: Search + Views + Filters + View Toggle ─── -->
      <!-- Four control groups do not fit beside the search field on a phone: in
           one non-wrapping row the search box collapsed to ~65px, narrower than
           its own placeholder. Below `sm` the search takes its own row and the
           controls wrap underneath it. `text-base` on the field is what keeps
           iOS Safari from zooming the page in when it is focused. -->
      <div class="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center">
        <div class="relative w-full sm:flex-1">
          <Search class="size-4 text-surface-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            v-model="search"
            type="search"
            :placeholder="tw('dashboard.jobs.list.searchPlaceholder')"
            class="w-full rounded-lg border border-surface-200 dark:border-surface-800 bg-white dark:bg-surface-900 pl-9 pr-3 py-2 text-base sm:text-sm text-surface-900 dark:text-surface-100 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
          />
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <!-- Saved views menu -->
          <SavedViewsMenu
            :views="views"
            :active-view-id="activeViewId"
            :is-dirty="isDirty"
            @select="onSelectView"
            @save="onSaveView"
            @update="onUpdateView"
            @delete="deleteView"
            @set-default="setDefault"
          />

          <!-- View mode toggle -->
          <div class="inline-flex rounded-lg border border-surface-200 dark:border-surface-800 bg-white dark:bg-surface-900 overflow-hidden">
            <button
              type="button"
              class="inline-flex items-center gap-1.5 px-3 py-2.5 sm:py-2 text-sm font-medium transition-colors"
              :class="viewMode === 'gallery'
                ? 'bg-surface-100 dark:bg-surface-800 text-surface-900 dark:text-surface-100'
                : 'text-surface-500 dark:text-surface-400 hover:bg-surface-50 dark:hover:bg-surface-800'"
              :title="$t('dashboard.jobs.list.galleryView')"
              @click="viewMode = 'gallery'"
            >
              <LayoutGrid class="size-4" />
            </button>
            <button
              type="button"
              class="inline-flex items-center gap-1.5 px-3 py-2.5 sm:py-2 text-sm font-medium transition-colors border-l border-surface-200 dark:border-surface-800"
              :class="viewMode === 'list'
                ? 'bg-surface-100 dark:bg-surface-800 text-surface-900 dark:text-surface-100'
                : 'text-surface-500 dark:text-surface-400 hover:bg-surface-50 dark:hover:bg-surface-800'"
              :title="$t('dashboard.jobs.list.listView')"
              @click="viewMode = 'list'"
            >
              <List class="size-4" />
            </button>
            <button
              type="button"
              class="inline-flex items-center gap-1.5 px-3 py-2.5 sm:py-2 text-sm font-medium transition-colors border-l border-surface-200 dark:border-surface-800"
              :class="viewMode === 'table'
                ? 'bg-surface-100 dark:bg-surface-800 text-surface-900 dark:text-surface-100'
                : 'text-surface-500 dark:text-surface-400 hover:bg-surface-50 dark:hover:bg-surface-800'"
              :title="$t('dashboard.jobs.list.tableView')"
              @click="viewMode = 'table'"
            >
              <Table2 class="size-4" />
            </button>
          </div>

          <!-- Filters button -->
          <button
            type="button"
            class="inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-medium transition-colors"
            :class="activeFilterCount > 0
              ? 'border-surface-400 bg-surface-100 text-surface-800 dark:border-surface-500 dark:bg-surface-800 dark:text-surface-200'
              : 'border-surface-200 dark:border-surface-800 bg-white dark:bg-surface-900 text-surface-600 dark:text-surface-400 hover:bg-surface-50 dark:hover:bg-surface-800'"
            @click="drawerOpen = true"
          >
            <SlidersHorizontal class="size-4" />
            {{ $t('dashboard.jobs.list.filters') }}
            <span
              v-if="activeFilterCount > 0"
              class="inline-flex items-center justify-center size-4 rounded-full bg-surface-700 dark:bg-surface-300 text-white dark:text-surface-900 text-xs font-semibold"
            >{{ activeFilterCount }}</span>
          </button>

          <!-- Clear filters -->
          <button
            v-if="activeFilterCount > 0"
            class="inline-flex items-center gap-1 py-2 sm:py-0 text-xs text-surface-400 hover:text-danger-600 transition-colors"
            @click="clearFilters"
          >
            <X class="size-3" />
            {{ $t('dashboard.jobs.list.clear') }}
          </button>
        </div>
      </div>

      <!-- ─── Filter Drawer ─── -->
      <FilterDrawer
        v-model="drawerOpen"
        :title="tw('dashboard.jobs.list.filterJobs')"
        description="Customize your view, then save it for quick access."
        :active-count="activeFilterCount"
        saveable
        :default-save-name="`View ${views.length + 1}`"
        @reset="applySettings(defaultSettings)"
        @save-view="onSaveView"
      >
        <div class="space-y-6">
          <!-- Status -->
          <div>
            <label class="block text-xs font-semibold uppercase tracking-wide text-surface-500 dark:text-surface-400 mb-2">{{ $t('dashboard.jobs.list.status') }}</label>
            <div class="flex flex-wrap gap-1.5">
              <button
                v-for="opt in statusOptions"
                :key="opt.value"
                type="button"
                class="rounded-full px-2.5 py-1 text-xs font-medium border transition-colors"
                :class="statusFilter.includes(opt.value)
                  ? 'border-brand-300 bg-brand-100 text-brand-700 dark:border-brand-700 dark:bg-brand-950/60 dark:text-brand-300'
                  : 'border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 text-surface-600 dark:text-surface-400 hover:bg-surface-100 dark:hover:bg-surface-800'"
                @click="toggleStatus(opt.value)"
              >
                {{ opt.label }}
              </button>
            </div>
          </div>

          <!-- Department (only once the org has a tree) -->
          <div v-if="hasDepartments">
            <label class="block text-xs font-semibold uppercase tracking-wide text-surface-500 dark:text-surface-400 mb-2">{{ $t('dashboard.jobs.list.department') }}</label>
            <div class="flex flex-wrap gap-1.5">
              <button
                v-for="opt in departmentOptions"
                :key="opt.value"
                type="button"
                class="rounded-full px-2.5 py-1 text-xs font-medium border transition-colors"
                :class="departmentFilter.includes(opt.value)
                  ? 'border-brand-300 bg-brand-100 text-brand-700 dark:border-brand-700 dark:bg-brand-950/60 dark:text-brand-300'
                  : 'border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 text-surface-600 dark:text-surface-400 hover:bg-surface-100 dark:hover:bg-surface-800'"
                @click="toggleDepartment(opt.value)"
              >
                {{ opt.label.trim() }}
              </button>
            </div>
          </div>

          <!-- Employment type (not for grant programmes) -->
          <div v-if="!isGrants">
            <label class="block text-xs font-semibold uppercase tracking-wide text-surface-500 dark:text-surface-400 mb-2">{{ tw('dashboard.jobs.list.employmentType') }}</label>
            <div class="flex flex-wrap gap-1.5">
              <button
                v-for="opt in typeOptions"
                :key="opt.value"
                type="button"
                class="rounded-full px-2.5 py-1 text-xs font-medium border transition-colors"
                :class="typeFilter.includes(opt.value)
                  ? 'border-brand-300 bg-brand-100 text-brand-700 dark:border-brand-700 dark:bg-brand-950/60 dark:text-brand-300'
                  : 'border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 text-surface-600 dark:text-surface-400 hover:bg-surface-100 dark:hover:bg-surface-800'"
                @click="toggleType(opt.value)"
              >
                {{ opt.label }}
              </button>
            </div>
          </div>

          <!-- Experience level -->
          <div>
            <label class="block text-xs font-semibold uppercase tracking-wide text-surface-500 dark:text-surface-400 mb-2">{{ $t('dashboard.jobs.list.experienceLevel') }}</label>
            <div class="flex flex-wrap gap-1.5">
              <button
                v-for="opt in experienceOptions"
                :key="opt.value"
                type="button"
                class="rounded-full px-2.5 py-1 text-xs font-medium border transition-colors"
                :class="experienceFilter.includes(opt.value)
                  ? 'border-brand-300 bg-brand-100 text-brand-700 dark:border-brand-700 dark:bg-brand-950/60 dark:text-brand-300'
                  : 'border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 text-surface-600 dark:text-surface-400 hover:bg-surface-100 dark:hover:bg-surface-800'"
                @click="toggleExperience(opt.value)"
              >
                {{ opt.label }}
              </button>
            </div>
          </div>

          <!-- Work arrangement -->
          <div>
            <label class="block text-xs font-semibold uppercase tracking-wide text-surface-500 dark:text-surface-400 mb-2">{{ $t('dashboard.jobs.list.workArrangement') }}</label>
            <div class="flex flex-wrap gap-1.5">
              <button
                v-for="opt in remoteOptions"
                :key="opt.value"
                type="button"
                class="rounded-full px-2.5 py-1 text-xs font-medium border transition-colors"
                :class="remoteFilter.includes(opt.value)
                  ? 'border-brand-300 bg-brand-100 text-brand-700 dark:border-brand-700 dark:bg-brand-950/60 dark:text-brand-300'
                  : 'border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 text-surface-600 dark:text-surface-400 hover:bg-surface-100 dark:hover:bg-surface-800'"
                @click="toggleRemote(opt.value)"
              >
                {{ opt.label }}
              </button>
            </div>
          </div>

          <!-- Sort -->
          <div>
            <label class="block text-xs font-semibold uppercase tracking-wide text-surface-500 dark:text-surface-400 mb-2">{{ $t('dashboard.jobs.list.sortBy') }}</label>
            <div class="flex gap-2">
              <select
                v-model="sortKey"
                class="flex-1 rounded-lg border border-surface-300 dark:border-surface-700 px-3 py-2 text-sm bg-white dark:bg-surface-900 text-surface-900 dark:text-surface-100 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
              >
                <option value="created">{{ $t('dashboard.jobs.list.sortCreated') }}</option>
                <option value="title">{{ $t('dashboard.jobs.list.sortTitle') }}</option>
                <option value="status">{{ $t('dashboard.jobs.list.status') }}</option>
                <option v-if="!isGrants" value="type">{{ tw('dashboard.jobs.list.employmentType') }}</option>
                <option value="location">{{ $t('dashboard.jobs.list.sortLocation') }}</option>
                <option value="new">{{ $t('dashboard.jobs.list.sortNewApplicants') }}</option>
                <option value="active">{{ tw('dashboard.jobs.list.sortActive') }}</option>
              </select>
              <select
                v-model="sortDir"
                class="w-32 rounded-lg border border-surface-300 dark:border-surface-700 px-3 py-2 text-sm bg-white dark:bg-surface-900 text-surface-900 dark:text-surface-100 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
              >
                <option value="asc">{{ $t('dashboard.jobs.list.ascending') }}</option>
                <option value="desc">{{ $t('dashboard.jobs.list.descending') }}</option>
              </select>
            </div>
          </div>
        </div>
      </FilterDrawer>

      <!-- ─── No-results state ─── -->
      <div
        v-if="noResults"
        class="rounded-xl border border-dashed border-surface-200 dark:border-surface-800 bg-white dark:bg-surface-900 p-10 text-center"
      >
        <Search class="size-8 text-surface-300 dark:text-surface-600 mx-auto mb-3" />
        <p class="text-sm text-surface-600 dark:text-surface-300 mb-1">{{ tw('dashboard.jobs.list.noMatches') }}</p>
        <p class="text-xs text-surface-400 dark:text-surface-500">{{ $t('dashboard.jobs.list.noMatchesBody') }}</p>
      </div>

      <!-- ═══════════════════════════════════
           TABLE VIEW
      ════════════════════════════════════ -->
      <template v-else-if="viewMode === 'table'">
        <div class="overflow-x-auto rounded-lg border border-surface-200 dark:border-surface-800">
          <table class="w-full text-sm">
            <thead>
              <tr class="bg-surface-50 dark:bg-surface-800/50 border-b border-surface-200 dark:border-surface-800">
                <th class="text-left px-3 sm:px-4 py-3 font-medium text-surface-500 dark:text-surface-400">
                  <button class="inline-flex items-center gap-1 hover:text-surface-900 dark:hover:text-surface-100 transition-colors" @click="toggleSort('title')">
                    {{ $t('dashboard.jobs.list.sortTitle') }}
                    <ArrowUp v-if="sortKey === 'title' && sortDir === 'asc'" class="size-3.5" />
                    <ArrowDown v-else-if="sortKey === 'title' && sortDir === 'desc'" class="size-3.5" />
                    <ArrowUpDown v-else class="size-3.5 opacity-40" />
                  </button>
                </th>
                <th class="text-left px-3 sm:px-4 py-3 font-medium text-surface-500 dark:text-surface-400">
                  <button class="inline-flex items-center gap-1 hover:text-surface-900 dark:hover:text-surface-100 transition-colors" @click="toggleSort('status')">
                    {{ $t('dashboard.jobs.list.status') }}
                    <ArrowUp v-if="sortKey === 'status' && sortDir === 'asc'" class="size-3.5" />
                    <ArrowDown v-else-if="sortKey === 'status' && sortDir === 'desc'" class="size-3.5" />
                    <ArrowUpDown v-else class="size-3.5 opacity-40" />
                  </button>
                </th>
                <th v-if="!isGrants" class="text-left px-3 sm:px-4 py-3 font-medium text-surface-500 dark:text-surface-400 hidden sm:table-cell">
                  <button class="inline-flex items-center gap-1 hover:text-surface-900 dark:hover:text-surface-100 transition-colors" @click="toggleSort('type')">
                    {{ $t('dashboard.jobs.list.colType') }}
                    <ArrowUp v-if="sortKey === 'type' && sortDir === 'asc'" class="size-3.5" />
                    <ArrowDown v-else-if="sortKey === 'type' && sortDir === 'desc'" class="size-3.5" />
                    <ArrowUpDown v-else class="size-3.5 opacity-40" />
                  </button>
                </th>
                <th class="text-left px-3 sm:px-4 py-3 font-medium text-surface-500 dark:text-surface-400 hidden md:table-cell">
                  <button class="inline-flex items-center gap-1 hover:text-surface-900 dark:hover:text-surface-100 transition-colors" @click="toggleSort('location')">
                    {{ $t('dashboard.jobs.list.sortLocation') }}
                    <ArrowUp v-if="sortKey === 'location' && sortDir === 'asc'" class="size-3.5" />
                    <ArrowDown v-else-if="sortKey === 'location' && sortDir === 'desc'" class="size-3.5" />
                    <ArrowUpDown v-else class="size-3.5 opacity-40" />
                  </button>
                </th>
                <th class="text-center px-2 sm:px-4 py-3 font-medium text-surface-500 dark:text-surface-400">
                  <button class="inline-flex items-center gap-1 hover:text-surface-900 dark:hover:text-surface-100 transition-colors" @click="toggleSort('new')">
                    {{ $t('dashboard.jobs.list.colNew') }}
                    <ArrowUp v-if="sortKey === 'new' && sortDir === 'asc'" class="size-3.5" />
                    <ArrowDown v-else-if="sortKey === 'new' && sortDir === 'desc'" class="size-3.5" />
                    <ArrowUpDown v-else class="size-3.5 opacity-40" />
                  </button>
                </th>
                <th class="text-center px-3 sm:px-4 py-3 font-medium text-surface-500 dark:text-surface-400 hidden sm:table-cell">
                  <button class="inline-flex items-center gap-1 hover:text-surface-900 dark:hover:text-surface-100 transition-colors" @click="toggleSort('active')">
                    {{ $t('dashboard.jobs.list.colActive') }}
                    <ArrowUp v-if="sortKey === 'active' && sortDir === 'asc'" class="size-3.5" />
                    <ArrowDown v-else-if="sortKey === 'active' && sortDir === 'desc'" class="size-3.5" />
                    <ArrowUpDown v-else class="size-3.5 opacity-40" />
                  </button>
                </th>
                <th class="text-left px-3 sm:px-4 py-3 font-medium text-surface-500 dark:text-surface-400 hidden lg:table-cell">
                  <button class="inline-flex items-center gap-1 hover:text-surface-900 dark:hover:text-surface-100 transition-colors" @click="toggleSort('created')">
                    {{ $t('dashboard.jobs.list.colCreated') }}
                    <ArrowUp v-if="sortKey === 'created' && sortDir === 'asc'" class="size-3.5" />
                    <ArrowDown v-else-if="sortKey === 'created' && sortDir === 'desc'" class="size-3.5" />
                    <ArrowUpDown v-else class="size-3.5 opacity-40" />
                  </button>
                </th>
              </tr>
            </thead>
            <tbody class="divide-y divide-surface-100 dark:divide-surface-800">
              <tr
                v-for="j in sortedJobs"
                :key="j.id"
                class="group bg-white dark:bg-surface-900 hover:bg-surface-50 dark:hover:bg-surface-800/60 transition-colors cursor-pointer"
                @click="$router.push(localePath(`/dashboard/jobs/${j.id}`))"
              >
                <!-- `max-w-0 w-full` below sm: the title cell absorbs whatever
                     the other columns leave and truncates inside it, so a phone
                     shows Title/Status/New without sideways scrolling and the
                     title still uses every pixel a badge-free row has spare. -->
                <td class="px-3 sm:px-4 py-3 max-w-0 w-full sm:max-w-none sm:w-auto">
                  <div class="flex items-center gap-2">
                    <NuxtLink
                      :to="localePath(`/dashboard/jobs/${j.id}`)"
                      class="font-semibold text-surface-900 dark:text-surface-100 group-hover:text-brand-600 transition-colors truncate max-w-full sm:max-w-[200px] no-underline"
                      @click.stop
                    >
                      {{ j.title }}
                    </NuxtLink>
                    <TestJobBadge v-if="j.isTest" />
                    <JobVisibilityBadge :visibility="j.visibility" />
                    <span
                      v-if="unviewedCount(j) > 0"
                      class="inline-flex items-center justify-center rounded-full bg-warning-100 dark:bg-warning-900/40 text-warning-700 dark:text-warning-400 text-3xs font-bold px-1.5 py-0.5 shrink-0"
                      :title="$t('dashboard.jobs.list.unopenedTitle', unviewedCount(j))"
                    >
                      {{ $t('dashboard.jobs.list.unviewedCount', { count: unviewedCount(j) }) }}
                    </span>
                    <DeleteTestJobButton v-if="j.isTest" :job-id="j.id" class="ml-auto" />
                  </div>
                </td>
                <td class="px-3 sm:px-4 py-3">
                  <span
                    class="inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium capitalize"
                    :class="statusBadgeClasses[j.status] ?? 'bg-surface-100 text-surface-600'"
                  >
                    {{ statusLabels[j.status] ?? j.status }}
                  </span>
                </td>
                <td v-if="!isGrants" class="px-3 sm:px-4 py-3 text-surface-500 dark:text-surface-400 hidden sm:table-cell whitespace-nowrap">
                  {{ typeLabels[j.type] ?? j.type }}
                </td>
                <td class="px-3 sm:px-4 py-3 text-surface-500 dark:text-surface-400 hidden md:table-cell">
                  <span v-if="j.location" class="inline-flex items-center gap-1">
                    <MapPin class="size-3 shrink-0" />
                    {{ j.location }}
                  </span>
                  <span v-else class="text-surface-300 dark:text-surface-600">—</span>
                </td>
                <td class="px-2 sm:px-4 py-3 text-center">
                  <span
                    v-if="(j.pipeline?.new ?? 0) > 0"
                    class="inline-flex items-center justify-center rounded-full bg-blue-50 dark:bg-blue-950 px-2.5 py-0.5 text-xs font-medium text-blue-700 dark:text-blue-400 tabular-nums"
                  >
                    {{ j.pipeline.new }}
                  </span>
                  <span v-else class="text-surface-300 dark:text-surface-600">0</span>
                </td>
                <td class="px-3 sm:px-4 py-3 text-center hidden sm:table-cell">
                  <span
                    v-if="totalActive(j.id, j.pipeline) > 0"
                    class="inline-flex items-center justify-center rounded-full bg-brand-50 dark:bg-brand-950 px-2.5 py-0.5 text-xs font-medium text-brand-700 dark:text-brand-400 tabular-nums"
                  >
                    {{ totalActive(j.id, j.pipeline) }}
                  </span>
                  <span v-else class="text-surface-300 dark:text-surface-600">0</span>
                </td>
                <td class="px-3 sm:px-4 py-3 text-surface-500 dark:text-surface-400 whitespace-nowrap hidden lg:table-cell">
                  {{ new Date(j.createdAt).toLocaleDateString() }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>

      <!-- ═══════════════════════════════════
           GALLERY VIEW (grid)
      ════════════════════════════════════ -->
      <template v-else-if="viewMode === 'gallery'">
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <NuxtLink
            v-for="j in sortedJobs"
            :key="j.id"
            :to="localePath(`/dashboard/jobs/${j.id}`)"
            class="group rounded-xl border bg-white dark:bg-surface-900 p-4 flex flex-col gap-3 hover:shadow-md transition-all no-underline"
            :class="unviewedCount(j) > 0
              ? 'border-warning-200 dark:border-warning-900/60 hover:border-warning-300 dark:hover:border-warning-800'
              : 'border-surface-200 dark:border-surface-800 hover:border-surface-300 dark:hover:border-surface-700'"
          >
            <!-- Card header: title + status -->
            <div class="flex items-start justify-between gap-2">
              <span class="font-semibold text-sm text-surface-900 dark:text-surface-100 group-hover:text-brand-600 dark:group-hover:text-brand-400 transition-colors line-clamp-2 leading-snug">
                {{ j.title }}
              </span>
              <div class="flex items-center gap-1.5 shrink-0 mt-0.5">
                <TestJobBadge v-if="j.isTest" />
                <JobVisibilityBadge :visibility="j.visibility" />
                <span
                  class="inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium shrink-0 capitalize"
                  :class="statusBadgeClasses[j.status] ?? 'bg-surface-100 text-surface-600'"
                >
                  {{ statusLabels[j.status] ?? j.status }}
                </span>
              </div>
            </div>

            <!-- Meta: type + location -->
            <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-surface-400 dark:text-surface-500">
              <span v-if="!isGrants">{{ typeLabels[j.type] ?? j.type }}</span>
              <span v-if="j.location" class="inline-flex items-center gap-1">
                <MapPin class="size-3 shrink-0" />
                {{ j.location }}
              </span>
              <DeleteTestJobButton v-if="j.isTest" :job-id="j.id" class="ml-auto" />
            </div>

            <!-- Pipeline mini-stats -->
            <div class="grid grid-cols-3 gap-1.5 mt-auto">
              <NuxtLink
                v-for="stage in pipelineTilesFor(j.id, j.pipeline)"
                :key="stage.key ?? '__more'"
                :to="stageTileLink(j.id, stage.key)"
                :title="stage.label"
                class="rounded-lg px-1.5 py-1.5 sm:py-1 text-center transition-colors no-underline hover:ring-1 hover:ring-brand-300 dark:hover:ring-brand-700"
                :class="[stage.bgColor, stage.count > 0 ? 'cursor-pointer' : 'opacity-50']"
                @click.stop
              >
                <div class="text-sm sm:text-xs font-bold tabular-nums" :class="stage.textColor">
                  {{ stage.count }}
                </div>
                <div class="text-3xs sm:text-[9px] font-medium text-surface-500 dark:text-surface-400 leading-tight truncate">
                  {{ stage.label }}
                </div>
              </NuxtLink>
            </div>

            <!-- Attention bar -->
            <div
              v-if="unviewedCount(j) > 0"
              class="flex items-center justify-between gap-2 -mx-4 -mb-4 px-4 py-2 rounded-b-xl bg-warning-50/60 dark:bg-warning-950/30 border-t border-warning-100 dark:border-warning-900/30"
            >
              <span class="text-xs font-medium text-warning-700 dark:text-warning-400">
                {{ $t('dashboard.jobs.list.notViewed', unviewedCount(j)) }}
              </span>
              <span class="inline-flex items-center gap-1 text-xs text-brand-600 dark:text-brand-400 font-medium">
                <Kanban class="size-3" />
                {{ $t('dashboard.jobs.list.review') }}
              </span>
            </div>

            <!-- An open role with nothing in the pipeline is the dead end this
                 view used to leave the user at. The card links to the pipeline,
                 which carries the actual "Promote this job" action — a nested
                 link here would be invalid markup. -->
            <div
              v-else-if="j.status === 'open' && hasNoApplicants(j.id, j.pipeline)"
              class="flex items-center justify-between gap-2 -mx-4 -mb-4 px-4 py-2 rounded-b-xl bg-surface-50 dark:bg-surface-800/40 border-t border-surface-100 dark:border-surface-800"
            >
              <span class="text-xs text-surface-500 dark:text-surface-400">
                {{ $t('dashboard.jobs.list.noApplicants') }}
              </span>
              <span class="inline-flex items-center gap-1 text-xs font-medium text-brand-600 dark:text-brand-400">
                <Megaphone class="size-3" />
                {{ $t('dashboard.jobs.list.promote') }}
              </span>
            </div>
          </NuxtLink>
        </div>
      </template>

      <!-- ═══════════════════════════════════
           LIST VIEW
      ════════════════════════════════════ -->
      <template v-else-if="viewMode === 'list'">
        <!-- ─── Needs attention section ─── -->
        <div v-if="jobsNeedingAttention.length > 0" class="mb-8">
          <div class="flex items-center gap-2 mb-3 px-1">
            <Bell class="size-4 text-warning-500" />
            <h2 class="text-sm font-semibold text-surface-900 dark:text-surface-100">
              {{ $t('dashboard.jobs.list.needsAttention') }}
            </h2>
            <span class="text-xs text-surface-400 dark:text-surface-500">
              {{ tw('dashboard.jobs.list.jobCount', jobsNeedingAttention.length) }}
            </span>
          </div>

          <div class="space-y-3">
            <div
              v-for="j in jobsNeedingAttention"
              :key="j.id"
              class="rounded-xl border border-warning-200 dark:border-warning-900/50 bg-white dark:bg-surface-900 overflow-hidden"
            >
              <!-- Card header — job info -->
              <div class="px-5 pt-4 pb-3">
                <div class="flex items-start justify-between mb-2">
                  <div class="min-w-0 flex-1">
                    <div class="flex items-center gap-2.5 mb-1">
                      <NuxtLink
                        :to="localePath(`/dashboard/jobs/${j.id}`)"
                        class="text-base font-semibold text-surface-900 dark:text-surface-100 hover:text-brand-600 dark:hover:text-brand-400 transition-colors truncate no-underline"
                      >
                        {{ j.title }}
                      </NuxtLink>
                      <span
                        class="inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium shrink-0 capitalize"
                        :class="statusBadgeClasses[j.status]"
                      >
                        {{ statusLabels[j.status] ?? j.status }}
                      </span>
                      <TestJobBadge v-if="j.isTest" />
                      <DeleteTestJobButton v-if="j.isTest" :job-id="j.id" class="ml-auto" />
                    </div>
                    <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-surface-400">
                      <span v-if="!isGrants">{{ typeLabels[j.type] ?? j.type }}</span>
                      <span v-if="j.location" class="inline-flex items-center gap-1">
                        <MapPin class="size-3" />
                        {{ j.location }}
                      </span>
                    </div>
                  </div>
                </div>

                <!-- Stage counts -->
                <div class="grid grid-cols-3 sm:grid-cols-6 gap-2 mt-3">
                  <NuxtLink
                    v-for="stage in pipelineTilesFor(j.id, j.pipeline)"
                    :key="stage.key ?? '__more'"
                    :to="stageTileLink(j.id, stage.key)"
                    :title="stage.label"
                    class="rounded-lg px-2 py-1.5 text-center transition-colors no-underline hover:ring-1 hover:ring-brand-300 dark:hover:ring-brand-700"
                    :class="[stage.bgColor, stage.count > 0 ? 'cursor-pointer' : 'opacity-60']"
                  >
                    <div class="text-sm font-bold tabular-nums" :class="stage.textColor">
                      {{ stage.count }}
                    </div>
                    <div class="text-3xs font-medium text-surface-500 dark:text-surface-400 truncate">
                      {{ stage.label }}
                    </div>
                  </NuxtLink>
                </div>
              </div>

              <!-- Action bar -->
              <div class="flex items-center gap-2 px-5 py-3 bg-warning-50/50 dark:bg-warning-950/20 border-t border-warning-100 dark:border-warning-900/30">
                <span class="text-xs font-medium text-warning-700 dark:text-warning-400 mr-auto">
                  {{ $t('dashboard.jobs.list.notViewedYet', unviewedCount(j)) }}
                </span>
                <NuxtLink
                  :to="$localePath(`/dashboard/jobs/${j.id}`)"
                  class="inline-flex items-center gap-1.5 rounded-md bg-brand-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-700 transition-colors no-underline"
                >
                  <Kanban class="size-3" />
                  {{ $t('dashboard.jobs.list.reviewInPipeline') }}
                </NuxtLink>
              </div>
            </div>
          </div>
        </div>

        <!-- ─── All other jobs ─── -->
        <div>
          <div v-if="jobsNeedingAttention.length > 0" class="flex items-center gap-2 mb-3 px-1">
            <Briefcase class="size-4 text-surface-400" />
            <h2 class="text-sm font-semibold text-surface-900 dark:text-surface-100">
              {{ tw('dashboard.jobs.list.allJobs') }}
            </h2>
            <span class="text-xs text-surface-400 dark:text-surface-500">
              {{ tw('dashboard.jobs.list.jobCount', otherJobs.length) }}
            </span>
          </div>

          <div class="space-y-3">
            <div
              v-for="j in otherJobs"
              :key="j.id"
              class="card px-5 py-4 hover:border-surface-300 dark:hover:border-surface-700 hover:shadow-sm transition-all"
            >
              <!-- Job info -->
              <div class="flex items-center gap-2.5 mb-1">
                <NuxtLink
                  :to="localePath(`/dashboard/jobs/${j.id}`)"
                  class="text-sm font-semibold text-surface-900 dark:text-surface-100 hover:text-brand-600 dark:hover:text-brand-400 transition-colors truncate no-underline"
                >
                  {{ j.title }}
                </NuxtLink>
                <span
                  class="inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium shrink-0 capitalize"
                  :class="statusBadgeClasses[j.status] ?? 'bg-surface-100 text-surface-600'"
                >
                  {{ statusLabels[j.status] ?? j.status }}
                </span>
                <TestJobBadge v-if="j.isTest" />
                <DeleteTestJobButton v-if="j.isTest" :job-id="j.id" class="ml-auto" />
              </div>
              <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-surface-400 mb-3">
                <span v-if="!isGrants">{{ typeLabels[j.type] ?? j.type }}</span>
                <span v-if="j.location" class="inline-flex items-center gap-1">
                  <MapPin class="size-3" />
                  {{ j.location }}
                </span>
                <span v-if="j.status === 'draft'" class="text-surface-400 italic">
                  {{ $t('dashboard.jobs.list.notPublished') }}
                </span>
              </div>

              <!-- Stage counts -->
              <div class="grid grid-cols-3 sm:grid-cols-6 gap-2">
                <NuxtLink
                  v-for="stage in pipelineTilesFor(j.id, j.pipeline)"
                  :key="stage.key ?? '__more'"
                  :to="stageTileLink(j.id, stage.key)"
                  :title="stage.label"
                  class="rounded-lg px-2 py-1.5 text-center transition-colors no-underline hover:ring-1 hover:ring-brand-300 dark:hover:ring-brand-700"
                  :class="[stage.bgColor, stage.count > 0 ? 'cursor-pointer' : 'opacity-60']"
                >
                  <div class="text-sm font-bold tabular-nums" :class="stage.textColor">
                    {{ stage.count }}
                  </div>
                  <div class="text-3xs font-medium text-surface-500 dark:text-surface-400 truncate">
                    {{ stage.label }}
                  </div>
                </NuxtLink>
              </div>
            </div>
          </div>
        </div>
      </template>

      <!-- Total count -->
      <p v-if="!noResults" class="text-xs text-surface-400 pt-4 px-1">
        <template v-if="search || activeFilterCount > 0">
          {{ tw('dashboard.jobs.list.showingOf', { shown: filteredJobs.length, total }) }}
        </template>
        <template v-else>
          {{ tw('dashboard.jobs.list.totalJobs', total) }}
        </template>
      </p>
    </template>
  </div>
</template>
