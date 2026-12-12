<script setup lang="ts">
import { Users, Plus, Search, Mail, Phone, ArrowUp, ArrowDown, ArrowUpDown, SlidersHorizontal, X, StickyNote, Maximize2, Minimize2, Check, ChevronLeft, ChevronRight, UploadCloud, MoreHorizontal, BarChart3 } from 'lucide-vue-next'

definePageMeta({
  layout: 'dashboard',
  middleware: ['auth', 'require-org'],
})

const { t } = useI18n()
const { tw } = useAwardTerms()

useSeoMeta({
  title: () => tw('dashboard.candidates.list.seoTitle'),
  description: () => tw('dashboard.candidates.list.seoDescription'),
})

// ── Column visibility ─────────────────────────────────────────────────────────

const COLUMNS_STORAGE_KEY = 'reqcore:columns:candidates'

const defaultColumnVisibility = {
  email: true,
  phone: true,
  applications: true,
  added: true,
  quickNotes: true,
}

const visibleColumns = ref<Record<string, boolean>>({ ...defaultColumnVisibility })

const { definitions: propertyDefs } = useProperties({ entityType: () => 'candidate' })

const candidateColumns = computed(() => [
  { key: 'name', label: t('dashboard.candidates.list.sortName'), required: true },
  { key: 'email', label: t('dashboard.candidates.list.sortEmail') },
  { key: 'phone', label: t('dashboard.candidates.list.sortPhone') },
  { key: 'applications', label: t('dashboard.candidates.list.sortApplications') },
  { key: 'added', label: t('dashboard.candidates.list.colAdded') },
  { key: 'quickNotes', label: t('dashboard.candidates.list.colQuickNotes') },
  ...propertyDefs.value.map((d) => ({ key: `prop_${d.id}`, label: d.name })),
])

onMounted(() => {
  try {
    const raw = window.localStorage.getItem(COLUMNS_STORAGE_KEY)
    if (raw) visibleColumns.value = { ...defaultColumnVisibility, ...JSON.parse(raw) }
  } catch {}
})

watch(visibleColumns, (val) => {
  if (typeof window === 'undefined') return
  try { window.localStorage.setItem(COLUMNS_STORAGE_KEY, JSON.stringify(val)) } catch {}
}, { deep: true })

// ── Insights panel ────────────────────────────────────────────────────────────

// Hidden by default, then remembered: the list is what people come here for,
// so the insights panel only opens when they ask for it and stays how they left it.
const INSIGHTS_STORAGE_KEY = 'reqcore:insights:candidates'
const showInsights = ref(false)

onMounted(() => {
  try {
    const raw = window.localStorage.getItem(INSIGHTS_STORAGE_KEY)
    if (raw !== null) showInsights.value = raw === 'true'
  } catch {}
})

watch(showInsights, (val) => {
  try { window.localStorage.setItem(INSIGHTS_STORAGE_KEY, String(val)) } catch {}
})

const searchInput = ref('')
const debouncedSearch = ref<string | undefined>(undefined)
const PAGE_SIZE_OPTIONS = [20, 50, 100] as const
const page = ref(1)
const pageSize = ref<(typeof PAGE_SIZE_OPTIONS)[number]>(20)

let debounceTimer: ReturnType<typeof setTimeout>
watch(searchInput, (val) => {
  clearTimeout(debounceTimer)
  debounceTimer = setTimeout(() => {
    debouncedSearch.value = val.trim() || undefined
  }, 300)
})

// ── Filters ───────────────────────────────────────────────────────────────────

const drawerOpen = ref(false)
const isFullscreen = ref(false)
const filterGender = ref<string | undefined>(undefined)
const filterDobFrom = ref<string | undefined>(undefined)
const filterDobTo = ref<string | undefined>(undefined)
const propertyFilters = ref<import('~~/shared/properties').PropertyFilter[]>([])
// Deep-linkable (?talentBank=true) so the "browse the bank" links land filtered.
const filterTalentBank = ref<boolean>(useRoute().query.talentBank === 'true')

const activeFilterCount = computed(() =>
  [filterGender.value, filterDobFrom.value, filterDobTo.value].filter(Boolean).length
  + propertyFilters.value.length
  + (filterTalentBank.value ? 1 : 0)
)

function clearFilters() {
  filterGender.value = undefined
  filterDobFrom.value = undefined
  filterDobTo.value = undefined
  propertyFilters.value = []
  filterTalentBank.value = false
}

const { candidates, total, fetchStatus, error, refresh } = useCandidates({
  page,
  limit: pageSize,
  search: debouncedSearch,
  gender: filterGender,
  dobFrom: filterDobFrom,
  dobTo: filterDobTo,
  propertyFilters,
  talentBank: filterTalentBank,
})

watch([debouncedSearch, filterGender, filterDobFrom, filterDobTo, propertyFilters, filterTalentBank, pageSize], () => {
  page.value = 1
}, { deep: true })

const totalPages = computed(() => Math.max(1, Math.ceil(total.value / pageSize.value)))
const pageStart = computed(() => total.value === 0 ? 0 : ((page.value - 1) * pageSize.value) + 1)
const pageEnd = computed(() => Math.min(total.value, page.value * pageSize.value))

watch(totalPages, (next) => {
  if (page.value > next) page.value = next
})

// Org localization (name + date format)
const { formatCandidateName, formatDateTime } = useOrgSettings()

// ── Sorting ───────────────────────────────────────────────────────────────────

type SortKey = 'name' | 'email' | 'phone' | 'applications' | 'created'
type SortDir = 'asc' | 'desc'

const sortKey = ref<SortKey>('created')
const sortDir = ref<SortDir>('desc')

function toggleSort(key: SortKey) {
  if (sortKey.value === key) {
    sortDir.value = sortDir.value === 'asc' ? 'desc' : 'asc'
  } else {
    sortKey.value = key
    sortDir.value = key === 'created' || key === 'applications' ? 'desc' : 'asc'
  }
}

const sortedCandidates = computed(() => {
  const list = [...candidates.value]
  const dir = sortDir.value === 'asc' ? 1 : -1

  list.sort((a, b) => {
    switch (sortKey.value) {
      case 'name':
        return dir * formatCandidateName(a).localeCompare(formatCandidateName(b))
      case 'email':
        return dir * a.email.localeCompare(b.email)
      case 'phone':
        return dir * (a.phone ?? '').localeCompare(b.phone ?? '')
      case 'applications':
        return dir * ((a.applicationCount ?? 0) - (b.applicationCount ?? 0))
      case 'created':
        return dir * (new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
      default:
        return 0
    }
  })

  return list
})

// ── Quick notes inline editing ────────────────────────────────────────────────

const editingNotesId = ref<string | null>(null)
const editingNotesValue = ref('')
const isSavingNotes = ref(false)

function startEditNotes(candidateId: string, currentNotes: string | null) {
  editingNotesId.value = candidateId
  editingNotesValue.value = currentNotes ?? ''
}

async function saveNotes(candidateId: string) {
  isSavingNotes.value = true
  try {
    await $fetch(`/api/candidates/${candidateId}`, {
      method: 'PATCH',
      body: { quickNotes: editingNotesValue.value || null },
    })
    await refresh()
  } finally {
    isSavingNotes.value = false
    editingNotesId.value = null
  }
}

function cancelEditNotes() {
  editingNotesId.value = null
}

// ── Property value lookup helper ──────────────────────────────────────────────
// Avoids `as any` in the template and is null-safe.
function getPropertyValue(entity: { properties?: import('~~/shared/properties').PropertyEntry[] | null }, definitionId: string): unknown {
  return entity.properties?.find((p) => p.definition.id === definitionId)?.value ?? null
}

// ── Saved Views ──────────────────────────────────────────────────────────────────

type CandidatesViewSettings = {
  gender?: string
  dobFrom?: string
  dobTo?: string
  propertyFilters: import('~~/shared/properties').PropertyFilter[]
  talentBank?: boolean
  sortKey: SortKey
  sortDir: SortDir
  visibleColumns?: Record<string, boolean>
}

const defaultSettings: CandidatesViewSettings = {
  gender: undefined,
  dobFrom: undefined,
  dobTo: undefined,
  propertyFilters: [],
  talentBank: false,
  sortKey: 'created',
  sortDir: 'desc',
  visibleColumns: undefined,
}

const currentSettings = computed<CandidatesViewSettings>(() => ({
  gender: filterGender.value,
  dobFrom: filterDobFrom.value,
  dobTo: filterDobTo.value,
  propertyFilters: [...propertyFilters.value],
  talentBank: filterTalentBank.value,
  sortKey: sortKey.value,
  sortDir: sortDir.value,
  visibleColumns: { ...visibleColumns.value },
}))

function applySettings(s: CandidatesViewSettings) {
  filterGender.value = s.gender
  filterDobFrom.value = s.dobFrom
  filterDobTo.value = s.dobTo
  propertyFilters.value = [...(s.propertyFilters ?? [])]
  filterTalentBank.value = s.talentBank ?? false
  sortKey.value = s.sortKey
  sortDir.value = s.sortDir
  if (s.visibleColumns) visibleColumns.value = { ...defaultColumnVisibility, ...s.visibleColumns }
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
} = useSavedViews<CandidatesViewSettings>('candidates', defaultSettings)

onMounted(() => {
  nextTick(() => {
    if (activeViewId.value) {
      const s = applyView(activeViewId.value)
      if (s) applySettings(s)
    }
  })
})

function settingsEqual(a: CandidatesViewSettings, b: CandidatesViewSettings) {
  return a.gender === b.gender
    && (a.talentBank ?? false) === (b.talentBank ?? false)
    && a.dobFrom === b.dobFrom
    && a.dobTo === b.dobTo
    && a.sortKey === b.sortKey
    && a.sortDir === b.sortDir
    && JSON.stringify(a.propertyFilters ?? []) === JSON.stringify(b.propertyFilters ?? [])
    && JSON.stringify(a.visibleColumns ?? {}) === JSON.stringify(b.visibleColumns ?? {})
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

// ── Candidate detail drawer ───────────────────────────────────────────────────
const selectedCandidateId = ref<string | null>(null)

// ── More actions menu ─────────────────────────────────────────────────────────

const moreMenuOpen = ref(false)
const moreMenuRef = ref<HTMLElement | null>(null)

function handleMoreClickOutside(e: MouseEvent) {
  if (moreMenuRef.value && !moreMenuRef.value.contains(e.target as Node)) {
    moreMenuOpen.value = false
  }
}

watch(moreMenuOpen, (val) => {
  if (val) document.addEventListener('click', handleMoreClickOutside)
  else document.removeEventListener('click', handleMoreClickOutside)
})

onUnmounted(() => {
  document.removeEventListener('click', handleMoreClickOutside)
})

</script>

<template>
  <div
    :class="showInsights
      ? 'mx-auto max-w-6xl'
      : 'mx-auto -mb-6 flex h-[calc(100%+1.5rem)] max-w-6xl flex-col lg:-mb-8 lg:h-[calc(100%+2rem)]'"
  >
    <!-- Search + Views + Filters -->
    <div class="flex flex-wrap items-center gap-2 mb-4">
      <div class="relative basis-full sm:basis-auto sm:flex-1">
        <Search class="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-surface-400" />
        <input
          v-model="searchInput"
          type="text"
          :placeholder="tw('dashboard.candidates.list.searchPlaceholder')"
          class="w-full rounded-lg border border-surface-200 dark:border-surface-800 bg-white dark:bg-surface-900 pl-10 pr-3 py-2 text-sm text-surface-900 dark:text-surface-100 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
        />
      </div>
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
      <!-- Column and fullscreen controls steer the table, which only exists
           from sm up; on a phone the list is cards and both are dead weight. -->
      <ColumnsMenu
        v-model="visibleColumns"
        :columns="candidateColumns"
        class="hidden sm:block"
      />
      <button
        type="button"
        class="inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-medium transition-colors"
        :class="activeFilterCount > 0
          ? 'border-surface-400 bg-surface-100 text-surface-800 dark:border-surface-500 dark:bg-surface-800 dark:text-surface-200'
          : 'border-surface-200 dark:border-surface-800 bg-white dark:bg-surface-900 text-surface-600 dark:text-surface-400 hover:bg-surface-50 dark:hover:bg-surface-800'"
        @click="drawerOpen = true"
      >
        <SlidersHorizontal class="size-4" />
        {{ $t('dashboard.candidates.list.filters') }}
        <span
          v-if="activeFilterCount > 0"
          class="inline-flex items-center justify-center size-4 rounded-full bg-surface-700 dark:bg-surface-300 text-white dark:text-surface-900 text-xs font-semibold"
        >{{ activeFilterCount }}</span>
      </button>
      <button
        v-if="activeFilterCount > 0"
        class="inline-flex items-center gap-1 text-xs text-surface-400 hover:text-danger-600 transition-colors"
        @click="clearFilters"
      >
        <X class="size-3" />
        {{ $t('dashboard.candidates.list.clear') }}
      </button>
      <button
        type="button"
        class="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-2 transition-colors"
        :class="showInsights
          ? 'border-surface-400 bg-surface-100 text-surface-800 dark:border-surface-500 dark:bg-surface-800 dark:text-surface-200'
          : 'border-surface-200 dark:border-surface-800 bg-white dark:bg-surface-900 text-surface-500 dark:text-surface-400 hover:bg-surface-50 dark:hover:bg-surface-800 hover:text-surface-700 dark:hover:text-surface-200'"
        :aria-expanded="showInsights"
        aria-controls="candidate-insights"
        :title="showInsights ? $t('dashboard.candidates.analytics.toggleHide') : $t('dashboard.candidates.analytics.toggleShow')"
        @click="showInsights = !showInsights"
      >
        <BarChart3 class="size-4" />
      </button>
      <button
        type="button"
        class="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-surface-200 dark:border-surface-800 bg-white dark:bg-surface-900 px-2.5 py-2 text-surface-500 dark:text-surface-400 hover:bg-surface-50 dark:hover:bg-surface-800 hover:text-surface-700 dark:hover:text-surface-200 transition-colors"
        :title="isFullscreen ? $t('dashboard.candidates.list.exitFullscreen') : $t('dashboard.candidates.list.fullscreenTable')"
        @click="isFullscreen = !isFullscreen"
      >
        <Maximize2 v-if="!isFullscreen" class="size-4" />
        <Minimize2 v-else class="size-4" />
      </button>
      <div ref="moreMenuRef" class="relative">
        <button
          type="button"
          class="inline-flex items-center gap-1.5 rounded-lg border border-surface-200 dark:border-surface-800 bg-white dark:bg-surface-900 px-2.5 py-2 text-surface-500 dark:text-surface-400 hover:bg-surface-50 dark:hover:bg-surface-800 hover:text-surface-700 dark:hover:text-surface-200 transition-colors"
          :title="$t('dashboard.candidates.list.moreActions')"
          :aria-label="$t('dashboard.candidates.list.moreActions')"
          @click.stop="moreMenuOpen = !moreMenuOpen"
        >
          <MoreHorizontal class="size-4" />
        </button>

        <div
          v-if="moreMenuOpen"
          class="absolute right-0 z-50 mt-1 w-52 rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 shadow-lg py-1"
        >
          <NuxtLink
            :to="$localePath('/dashboard/candidates/import')"
            class="flex w-full items-center gap-2.5 px-3 py-2 text-sm text-surface-700 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-800 transition-colors"
            @click="moreMenuOpen = false"
          >
            <UploadCloud class="size-4 shrink-0 text-surface-400" />
            {{ $t('dashboard.candidates.list.importCsv') }}
          </NuxtLink>
          <NuxtLink
            :to="$localePath('/dashboard/candidates/new')"
            class="flex w-full items-center gap-2.5 px-3 py-2 text-sm text-surface-700 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-800 transition-colors"
            @click="moreMenuOpen = false"
          >
            <Plus class="size-4 shrink-0 text-surface-400" />
            {{ tw('dashboard.candidates.list.addCandidate') }}
          </NuxtLink>
        </div>
      </div>
    </div>

    <!-- Filter drawer -->
    <FilterDrawer
      v-model="drawerOpen"
      :title="tw('dashboard.candidates.list.filterCandidates')"
      description="Customize your view, then save it for quick access."
      :active-count="activeFilterCount"
      saveable
      :default-save-name="`View ${views.length + 1}`"
      @reset="applySettings(defaultSettings)"
      @save-view="onSaveView"
    >
      <div class="space-y-6">
        <!-- Talent bank -->
        <div>
          <label class="block text-xs font-semibold uppercase tracking-wide text-surface-500 dark:text-surface-400 mb-2">{{ $t('dashboard.talentBank.filterLabel') }}</label>
          <label class="flex items-start gap-2.5 cursor-pointer select-none">
            <input v-model="filterTalentBank" type="checkbox" class="mt-0.5 size-4 accent-brand-600" />
            <span>
              <span class="block text-sm text-surface-700 dark:text-surface-300">{{ tw('dashboard.talentBank.filterOnly') }}</span>
              <span class="block text-xs text-surface-400 mt-0.5">{{ tw('dashboard.talentBank.filterHelp') }}</span>
            </span>
          </label>
        </div>

        <!-- Gender -->
        <div>
          <label class="block text-xs font-semibold uppercase tracking-wide text-surface-500 dark:text-surface-400 mb-2">{{ $t('dashboard.candidates.list.gender') }}</label>
          <select
            v-model="filterGender"
            class="w-full rounded-lg border border-surface-300 dark:border-surface-700 px-3 py-2 text-sm bg-white dark:bg-surface-900 text-surface-900 dark:text-surface-100 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
          >
            <option :value="undefined">{{ $t('dashboard.candidates.list.any') }}</option>
            <option value="male">{{ $t('dashboard.candidates.list.male') }}</option>
            <option value="female">{{ $t('dashboard.candidates.list.female') }}</option>
            <option value="other">{{ $t('dashboard.candidates.list.other') }}</option>
            <option value="prefer_not_to_say">{{ $t('dashboard.candidates.list.preferNotToSay') }}</option>
          </select>
        </div>

        <!-- Date of birth range -->
        <div>
          <label class="block text-xs font-semibold uppercase tracking-wide text-surface-500 dark:text-surface-400 mb-2">{{ $t('dashboard.candidates.list.dateOfBirth') }}</label>
          <div class="grid grid-cols-2 gap-2">
            <div>
              <span class="block text-2xs text-surface-500 mb-1">{{ $t('dashboard.candidates.list.from') }}</span>
              <input
                v-model="filterDobFrom"
                type="date"
                class="w-full rounded-lg border border-surface-300 dark:border-surface-700 px-3 py-2 text-sm bg-white dark:bg-surface-900 text-surface-900 dark:text-surface-100 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
              />
            </div>
            <div>
              <span class="block text-2xs text-surface-500 mb-1">{{ $t('dashboard.candidates.list.to') }}</span>
              <input
                v-model="filterDobTo"
                type="date"
                class="w-full rounded-lg border border-surface-300 dark:border-surface-700 px-3 py-2 text-sm bg-white dark:bg-surface-900 text-surface-900 dark:text-surface-100 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
              />
            </div>
          </div>
        </div>

        <!-- Sort -->
        <div>
          <label class="block text-xs font-semibold uppercase tracking-wide text-surface-500 dark:text-surface-400 mb-2">{{ $t('dashboard.candidates.list.sortBy') }}</label>
          <div class="flex gap-2">
            <select
              v-model="sortKey"
              class="flex-1 rounded-lg border border-surface-300 dark:border-surface-700 px-3 py-2 text-sm bg-white dark:bg-surface-900 text-surface-900 dark:text-surface-100 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
            >
              <option value="created">{{ $t('dashboard.candidates.list.sortAdded') }}</option>
              <option value="name">{{ $t('dashboard.candidates.list.sortName') }}</option>
              <option value="email">{{ $t('dashboard.candidates.list.sortEmail') }}</option>
              <option value="phone">{{ $t('dashboard.candidates.list.sortPhone') }}</option>
              <option value="applications">{{ $t('dashboard.candidates.list.sortApplications') }}</option>
            </select>
            <select
              v-model="sortDir"
              class="w-32 rounded-lg border border-surface-300 dark:border-surface-700 px-3 py-2 text-sm bg-white dark:bg-surface-900 text-surface-900 dark:text-surface-100 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
            >
              <option value="asc">{{ $t('dashboard.candidates.list.ascending') }}</option>
              <option value="desc">{{ $t('dashboard.candidates.list.descending') }}</option>
            </select>
          </div>
        </div>

        <!-- Property filters -->
        <div v-if="propertyDefs.length > 0">
          <label class="block text-xs font-semibold uppercase tracking-wide text-surface-500 dark:text-surface-400 mb-2">{{ $t('dashboard.candidates.list.properties') }}</label>
          <PropertyFilterBar v-model="propertyFilters" entity-type="candidate" />
        </div>

        <!-- Columns -->
        <div>
          <label class="block text-xs font-semibold uppercase tracking-wide text-surface-500 dark:text-surface-400 mb-2">{{ $t('dashboard.candidates.list.columns') }}</label>
          <div class="space-y-1.5">
            <label
              v-for="col in candidateColumns.filter(c => !c.required)"
              :key="col.key"
              class="flex items-center gap-2.5 cursor-pointer select-none group"
            >
              <span
                class="flex size-4 shrink-0 items-center justify-center rounded border transition-colors"
                :class="visibleColumns[col.key] ? 'bg-brand-600 border-brand-600 text-white' : 'border-surface-300 dark:border-surface-600'"
                @click="visibleColumns = { ...visibleColumns, [col.key]: !visibleColumns[col.key] }"
              >
                <Check v-if="visibleColumns[col.key]" class="size-3" />
              </span>
              <span class="text-sm text-surface-700 dark:text-surface-300 group-hover:text-surface-900 dark:group-hover:text-surface-100 transition-colors">{{ col.label }}</span>
            </label>
          </div>
        </div>
      </div>
    </FilterDrawer>

    <!-- Insights: the same analytics surface the applications view draws, over
         the candidate file. Hidden in fullscreen, where the table is the point. -->
    <CandidateAnalyticsPanel v-if="showInsights && !isFullscreen" id="candidate-insights" />

    <!-- Loading state -->
    <div v-if="fetchStatus === 'pending'" class="text-center py-12 text-surface-400">
      {{ tw('dashboard.candidates.list.loading') }}
    </div>

    <!-- Error state -->
    <div
      v-else-if="error"
      class="rounded-lg border border-danger-200 bg-danger-50 p-4 text-sm text-danger-700"
    >
      {{ tw('dashboard.candidates.list.loadError') }}
      <button class="underline ml-1" @click="refresh()">{{ $t('dashboard.candidates.list.retry') }}</button>
    </div>

    <!-- Empty state -->
    <div
      v-else-if="candidates.length === 0"
      class="rounded-lg border border-surface-200 dark:border-surface-800 bg-white dark:bg-surface-900 p-12 text-center"
    >
      <Users class="size-10 text-surface-300 dark:text-surface-600 mx-auto mb-3" />
      <h3 class="text-base font-semibold text-surface-700 dark:text-surface-200 mb-1">
        {{ debouncedSearch ? tw('dashboard.candidates.list.emptySearchTitle') : tw('dashboard.candidates.list.emptyTitle') }}
      </h3>
      <p class="text-sm text-surface-500 dark:text-surface-400 mb-4">
        {{ debouncedSearch
          ? $t('dashboard.candidates.list.emptySearchBody')
          : tw('dashboard.candidates.list.emptyBody')
        }}
      </p>
      <NuxtLink
        v-if="!debouncedSearch"
        :to="$localePath('/dashboard/candidates/new')"
        class="btn btn-primary"
      >
        <Plus class="size-4" />
        {{ tw('dashboard.candidates.list.addCandidate') }}
      </NuxtLink>
    </div>

    <!-- Candidate table -->
    <!-- With the insights panel open the list gets a fixed 32rem scroll box, so
         panel and list share the desktop viewport. On a phone that box sits
         below the panel and turns into a scroll-within-a-scroll, so there the
         list just runs at its natural height and the page scrolls. -->
    <div v-else :class="showInsights ? 'h-auto sm:h-[32rem]' : 'min-h-0 flex-1'">
      <Teleport to="body" :disabled="!isFullscreen">
        <div :class="isFullscreen ? 'fixed inset-0 z-50 bg-white dark:bg-surface-950 flex flex-col' : 'flex h-full min-h-0 flex-col'">
          <!-- Fullscreen header -->
          <div v-if="isFullscreen" class="flex items-center justify-between px-4 py-3 border-b border-surface-200 dark:border-surface-800 shrink-0 bg-white dark:bg-surface-950">
            <span class="text-sm font-semibold text-surface-900 dark:text-surface-100">
              {{ tw('dashboard.candidates.list.fullscreenCaption', sortedCandidates.length) }}
            </span>
            <button
              type="button"
              class="inline-flex items-center gap-1.5 rounded-lg border border-surface-200 dark:border-surface-800 px-2.5 py-1.5 text-sm text-surface-500 dark:text-surface-400 hover:bg-surface-50 dark:hover:bg-surface-800 hover:text-surface-700 dark:hover:text-surface-200 transition-colors"
              @click="isFullscreen = false"
            >
              <Minimize2 class="size-4" />
              {{ $t('dashboard.candidates.list.exitFullscreen') }}
            </button>
          </div>
          <div :class="isFullscreen ? 'flex-1 min-h-0 overflow-hidden p-4' : 'min-h-0 flex-1'">
            <div class="flex h-full min-h-0 flex-col overflow-hidden rounded-lg border border-surface-200 dark:border-surface-800">
              <div class="min-h-0 flex-1 overflow-auto">
        <!-- Phone list. The table is ~550px wide at its narrowest, so on a
             390px screen it side-scrolls the name column — the one thing you
             scan for — off the left edge. Below sm the same rows stack as
             cards instead; tapping one opens the detail drawer, which is where
             mail/call/notes live. Sorting stays reachable from the filter
             drawer. -->
        <ul class="divide-y divide-surface-100 dark:divide-surface-800 sm:hidden">
          <li v-for="c in sortedCandidates" :key="c.id">
            <button
              type="button"
              class="flex w-full items-start justify-between gap-3 bg-white dark:bg-surface-900 px-4 py-3 text-left transition-colors active:bg-surface-50 dark:active:bg-surface-800/60"
              @click="selectedCandidateId = c.id"
            >
              <span class="min-w-0 flex-1">
                <span class="flex flex-wrap items-center gap-1.5">
                  <span class="font-semibold text-surface-900 dark:text-surface-100">{{ formatCandidateName(c) }}</span>
                  <AnonymousBadge v-if="c.anonymized" />
                  <TalentBankBadge :expires-at="c.talentBankExpiresAt" />
                </span>
                <span v-if="!c.anonymized && c.email" class="mt-1 flex items-center gap-1.5 text-xs text-surface-500 dark:text-surface-400">
                  <Mail class="size-3.5 shrink-0" />
                  <span class="truncate">{{ c.email }}</span>
                </span>
                <span v-if="!c.anonymized && c.phone" class="mt-0.5 flex items-center gap-1.5 text-xs text-surface-500 dark:text-surface-400">
                  <Phone class="size-3.5 shrink-0" />
                  <span class="truncate">{{ c.phone }}</span>
                </span>
                <span v-if="c.quickNotes" class="mt-1.5 flex items-start gap-1.5 text-xs text-surface-500 dark:text-surface-400">
                  <StickyNote class="mt-px size-3.5 shrink-0 text-surface-300 dark:text-surface-600" />
                  <span class="line-clamp-2">{{ c.quickNotes }}</span>
                </span>
              </span>
              <span class="flex shrink-0 flex-col items-end gap-1.5">
                <span
                  v-if="c.applicationCount > 0"
                  class="inline-flex items-center justify-center rounded-full bg-brand-50 dark:bg-brand-950 px-2.5 py-0.5 text-xs font-medium text-brand-700 dark:text-brand-400 tabular-nums"
                  :title="$t('dashboard.candidates.list.sortApplications')"
                >
                  {{ c.applicationCount }}
                </span>
                <span class="whitespace-nowrap text-2xs text-surface-400">{{ formatDateTime(c.createdAt) }}</span>
              </span>
            </button>
          </li>
        </ul>

        <table class="hidden w-full text-sm sm:table">
          <thead>
            <tr class="bg-surface-50 dark:bg-surface-800/50 border-b border-surface-200 dark:border-surface-800">
              <th class="text-left px-4 py-3 font-medium text-surface-500 dark:text-surface-400">
                <button class="inline-flex items-center gap-1 hover:text-surface-900 dark:hover:text-surface-100 transition-colors" @click="toggleSort('name')">
                  {{ $t('dashboard.candidates.list.sortName') }}
                  <ArrowUp v-if="sortKey === 'name' && sortDir === 'asc'" class="size-3.5" />
                  <ArrowDown v-else-if="sortKey === 'name' && sortDir === 'desc'" class="size-3.5" />
                  <ArrowUpDown v-else class="size-3.5 opacity-40" />
                </button>
              </th>
              <th v-if="visibleColumns.email" class="text-left px-4 py-3 font-medium text-surface-500 dark:text-surface-400">
                <button class="inline-flex items-center gap-1 hover:text-surface-900 dark:hover:text-surface-100 transition-colors" @click="toggleSort('email')">
                  {{ $t('dashboard.candidates.list.sortEmail') }}
                  <ArrowUp v-if="sortKey === 'email' && sortDir === 'asc'" class="size-3.5" />
                  <ArrowDown v-else-if="sortKey === 'email' && sortDir === 'desc'" class="size-3.5" />
                  <ArrowUpDown v-else class="size-3.5 opacity-40" />
                </button>
              </th>
              <th v-if="visibleColumns.phone" class="text-left px-4 py-3 font-medium text-surface-500 dark:text-surface-400 hidden md:table-cell">
                <button class="inline-flex items-center gap-1 hover:text-surface-900 dark:hover:text-surface-100 transition-colors" @click="toggleSort('phone')">
                  {{ $t('dashboard.candidates.list.sortPhone') }}
                  <ArrowUp v-if="sortKey === 'phone' && sortDir === 'asc'" class="size-3.5" />
                  <ArrowDown v-else-if="sortKey === 'phone' && sortDir === 'desc'" class="size-3.5" />
                  <ArrowUpDown v-else class="size-3.5 opacity-40" />
                </button>
              </th>
              <th v-if="visibleColumns.applications" class="text-center px-4 py-3 font-medium text-surface-500 dark:text-surface-400 hidden sm:table-cell">
                <button class="inline-flex items-center gap-1 hover:text-surface-900 dark:hover:text-surface-100 transition-colors" @click="toggleSort('applications')">
                  {{ $t('dashboard.candidates.list.sortApplications') }}
                  <ArrowUp v-if="sortKey === 'applications' && sortDir === 'asc'" class="size-3.5" />
                  <ArrowDown v-else-if="sortKey === 'applications' && sortDir === 'desc'" class="size-3.5" />
                  <ArrowUpDown v-else class="size-3.5 opacity-40" />
                </button>
              </th>
              <th v-if="visibleColumns.added" class="text-left px-4 py-3 font-medium text-surface-500 dark:text-surface-400">
                <button class="inline-flex items-center gap-1 hover:text-surface-900 dark:hover:text-surface-100 transition-colors" @click="toggleSort('created')">
                  {{ $t('dashboard.candidates.list.colAdded') }}
                  <ArrowUp v-if="sortKey === 'created' && sortDir === 'asc'" class="size-3.5" />
                  <ArrowDown v-else-if="sortKey === 'created' && sortDir === 'desc'" class="size-3.5" />
                  <ArrowUpDown v-else class="size-3.5 opacity-40" />
                </button>
              </th>
              <th v-if="visibleColumns.quickNotes" class="text-left px-4 py-3 font-medium text-surface-500 dark:text-surface-400 hidden lg:table-cell w-52">
                {{ $t('dashboard.candidates.list.colQuickNotes') }}
              </th>
              <template v-for="d in propertyDefs" :key="d.id">
                <th v-if="visibleColumns[`prop_${d.id}`]" class="text-left px-4 py-3 font-medium text-surface-500 dark:text-surface-400 whitespace-nowrap">
                  {{ d.name }}
                </th>
              </template>
            </tr>
          </thead>
          <tbody class="divide-y divide-surface-100 dark:divide-surface-800">
            <tr
              v-for="c in sortedCandidates"
              :key="c.id"
              class="group bg-white dark:bg-surface-900 hover:bg-surface-50 dark:hover:bg-surface-800/60 transition-colors cursor-pointer [&>td]:align-top"
              @click="selectedCandidateId = c.id"
            >
              <td class="px-4 py-3">
                <div class="flex items-center gap-2">
                  <button
                    type="button"
                    class="font-semibold text-surface-900 dark:text-surface-100 group-hover:text-brand-600 transition-colors whitespace-nowrap text-left"
                    @click.stop="selectedCandidateId = c.id"
                  >
                    {{ formatCandidateName(c) }}
                  </button>
                  <AnonymousBadge v-if="c.anonymized" />
                  <TalentBankBadge :expires-at="c.talentBankExpiresAt" />
                </div>
              </td>
              <td v-if="visibleColumns.email" class="px-4 py-3 text-surface-500 dark:text-surface-400">
                <!-- The address is not sent to the browser while this person is
                     being screened blind, so there is nothing to link to. -->
                <span v-if="c.anonymized" class="text-surface-300 dark:text-surface-600">—</span>
                <a
                  v-else
                  :href="`mailto:${c.email}`"
                  class="inline-flex items-center gap-1.5 hover:text-brand-600 dark:hover:text-brand-400 hover:underline transition-colors"
                  @click.stop
                >
                  <Mail class="size-3.5 shrink-0" />
                  <span class="truncate max-w-[200px]">{{ c.email }}</span>
                </a>
              </td>
              <td v-if="visibleColumns.phone" class="px-4 py-3 text-surface-500 dark:text-surface-400 hidden md:table-cell">
                <span v-if="!c.anonymized && c.phone" class="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <Phone class="size-3.5 shrink-0" />
                  {{ c.phone }}
                </span>
                <span v-else class="text-surface-300 dark:text-surface-600">—</span>
              </td>
              <td v-if="visibleColumns.applications" class="px-4 py-3 text-center hidden sm:table-cell">
                <span
                  v-if="c.applicationCount > 0"
                  class="inline-flex items-center justify-center rounded-full bg-brand-50 dark:bg-brand-950 px-2.5 py-0.5 text-xs font-medium text-brand-700 dark:text-brand-400 tabular-nums"
                >
                  {{ c.applicationCount }}
                </span>
                <span v-else class="text-surface-300 dark:text-surface-600">0</span>
              </td>
              <td v-if="visibleColumns.added" class="px-4 py-3 text-surface-500 dark:text-surface-400 whitespace-nowrap">
                <TimelineDateLink :date="c.createdAt">{{ formatDateTime(c.createdAt) }}</TimelineDateLink>
              </td>
              <!-- Quick notes — inline editable (must match header order) -->
              <td v-if="visibleColumns.quickNotes" class="px-4 py-3 hidden lg:table-cell w-52 align-top" @click.stop>
                <div v-if="editingNotesId === c.id" class="flex items-start gap-1.5">
                  <textarea
                    v-model="editingNotesValue"
                    rows="2"
                    maxlength="1000"
                    autofocus
                    class="flex-1 rounded border border-surface-300 dark:border-surface-700 bg-white dark:bg-surface-800 px-2 py-1 text-xs text-surface-900 dark:text-surface-100 focus:outline-none focus:ring-2 focus:ring-brand-500 resize-none"
                    @keydown.enter.exact.prevent="saveNotes(c.id)"
                    @keydown.escape="cancelEditNotes"
                  />
                  <div class="flex flex-col gap-1 shrink-0">
                    <button
                      type="button"
                      :disabled="isSavingNotes"
                      class="rounded bg-brand-600 px-2 py-0.5 text-xs text-white hover:bg-brand-700 disabled:opacity-50 transition-colors"
                      @click="saveNotes(c.id)"
                    >{{ $t('dashboard.candidates.list.save') }}</button>
                    <button
                      type="button"
                      class="rounded border border-surface-300 dark:border-surface-700 px-2 py-0.5 text-xs text-surface-500 hover:text-surface-700 transition-colors"
                      @click="cancelEditNotes"
                    >{{ $t('dashboard.candidates.list.cancel') }}</button>
                  </div>
                </div>
                <button
                  v-else
                  type="button"
                  class="group/notes flex items-start gap-1 text-left w-full min-h-[1.5rem]"
                  @click="startEditNotes(c.id, c.quickNotes ?? null)"
                >
                  <StickyNote class="size-3.5 shrink-0 mt-0.5 text-surface-300 dark:text-surface-600 group-hover/notes:text-brand-500 transition-colors" />
                  <span
                    v-if="c.quickNotes"
                    class="text-xs text-surface-600 dark:text-surface-400 line-clamp-2 group-hover/notes:text-surface-900 dark:group-hover/notes:text-surface-100 transition-colors"
                  >{{ c.quickNotes }}</span>
                  <span v-else class="text-xs text-surface-300 dark:text-surface-600 group-hover/notes:text-surface-400 transition-colors italic">{{ $t('dashboard.candidates.list.addNote') }}</span>
                </button>
              </td>
              <!-- Property columns (must come AFTER quick notes to match header order) -->
              <template v-for="d in propertyDefs" :key="d.id">
                <td v-if="visibleColumns[`prop_${d.id}`]" class="px-4 py-3 text-surface-500 dark:text-surface-400 align-top">
                  <PropertyTableCell
                    entity-type="candidate"
                    :entity-id="c.id"
                    :definition="d"
                    :value="getPropertyValue(c, d.id)"
                  />
                </td>
              </template>
            </tr>
          </tbody>
        </table>
      </div>

      <!-- Pagination -->
      <div class="shrink-0 flex flex-col gap-3 border-t border-surface-200 dark:border-surface-800 bg-surface-50/80 dark:bg-surface-900 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div class="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-surface-500 dark:text-surface-400">
          <span>
            {{ tw('dashboard.candidates.list.showingRange', { from: pageStart, to: pageEnd, total }) }}
          </span>
          <label class="inline-flex items-center gap-1.5">
            <span>{{ $t('dashboard.candidates.list.rows') }}</span>
            <select
              v-model.number="pageSize"
              class="h-8 rounded-md border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-950 px-2 text-xs text-surface-700 dark:text-surface-200 focus:outline-none focus:ring-2 focus:ring-brand-500"
            >
              <option v-for="size in PAGE_SIZE_OPTIONS" :key="size" :value="size">{{ size }}</option>
            </select>
          </label>
        </div>
        <div class="flex items-center justify-between gap-2 sm:justify-end">
          <span class="text-xs font-medium text-surface-500 dark:text-surface-400">
            {{ $t('dashboard.candidates.list.pageOf', { page, total: totalPages }) }}
          </span>
          <!-- Grouped so the phone layout's justify-between pushes the pair to
               the right edge instead of stranding "previous" in the middle. -->
          <div class="flex items-center gap-2">
            <button
              type="button"
              class="inline-flex size-9 sm:size-8 items-center justify-center rounded-md border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-950 text-surface-500 hover:bg-surface-100 dark:hover:bg-surface-800 disabled:opacity-40"
              :disabled="page <= 1"
              :title="$t('dashboard.candidates.list.previousPage')"
              @click="page--"
            >
              <ChevronLeft class="size-4" />
            </button>
            <button
              type="button"
              class="inline-flex size-9 sm:size-8 items-center justify-center rounded-md border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-950 text-surface-500 hover:bg-surface-100 dark:hover:bg-surface-800 disabled:opacity-40"
              :disabled="page >= totalPages"
              :title="$t('dashboard.candidates.list.nextPage')"
              @click="page++"
            >
              <ChevronRight class="size-4" />
            </button>
          </div>
        </div>
      </div>
            </div>
          </div>
        </div>
      </Teleport>
    </div>
  </div>

  <!-- Candidate detail drawer -->
  <CandidateDetailDrawer
    v-if="selectedCandidateId"
    :candidate-id="selectedCandidateId"
    @close="selectedCandidateId = null"
  />
</template>
