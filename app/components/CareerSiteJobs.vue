<script setup lang="ts">
import { Briefcase, MapPin, ChevronRight, Search, X } from 'lucide-vue-next'
import { NuxtLink } from '#components'
import type { JobsData } from '~~/shared/career-site'
import { groupRolesByDepartment } from '~~/shared/career-site'
import { JOB_TYPES } from '~~/shared/job-types'

export interface CareerSiteJob {
  id: string
  title: string
  slug: string
  location?: string | null
  type?: string | null
  experienceLevel?: string | null
  remoteStatus?: string | null
  salaryMin?: number | null
  salaryMax?: number | null
  salaryCurrency?: string | null
  salaryUnit?: string | null
  salaryNegotiable?: boolean | null
  /** Department name, resolved from the department row where there is one. */
  department?: string | null
  /** The modelled department, when the role is on one. Groups key off it. */
  departmentId?: string | null
  createdAt: string
}

const props = withDefaults(defineProps<{
  data: JobsData
  jobs: CareerSiteJob[]
  state: 'loading' | 'empty' | 'ready'
  preview?: boolean
  sourceQuery?: Record<string, string>
}>(), {
  preview: false,
  sourceQuery: () => ({}),
})

const { t, locale } = useI18n()
const localePath = useLocalePath()

const typeLabels = computed<Record<string, string>>(() =>
  Object.fromEntries(JOB_TYPES.map(type => [type, t(`career.type.${type}`)])))
const experienceLabels = computed<Record<string, string>>(() => ({
  junior: t('career.experience.junior'),
  mid: t('career.experience.mid'),
  senior: t('career.experience.senior'),
  lead: t('career.experience.lead'),
}))
const remoteLabels = computed<Record<string, string>>(() => ({
  remote: t('career.remote.remote'),
  hybrid: t('career.remote.hybrid'),
  onsite: t('career.remote.onsite'),
}))

function formatDate(dateStr: string) {
  return new Date(dateStr).toLocaleDateString(locale.value, { month: 'short', day: 'numeric', year: 'numeric' })
}

function formatSalary(j: CareerSiteJob) {
  if (j.salaryNegotiable) return null
  if (j.salaryMin == null && j.salaryMax == null) return null
  const cur = j.salaryCurrency || 'USD'
  const symbol: Record<string, string> = { USD: '$', EUR: '€', GBP: '£' }
  const sym = symbol[cur] ?? `${cur} `
  const unit = j.salaryUnit === 'HOUR' ? '/hr' : j.salaryUnit === 'MONTH' ? '/mo' : '/yr'
  const fmt = (n: number) => (n >= 1000 ? `${Math.round(n / 1000)}k` : `${n}`)
  if (j.salaryMin != null && j.salaryMax != null) return `${sym}${fmt(j.salaryMin)}–${fmt(j.salaryMax)}${unit}`
  const single = j.salaryMin ?? j.salaryMax
  return `${sym}${fmt(single as number)}${unit}`
}

const displayJobs = computed<CareerSiteJob[]>(() => {
  if (props.jobs?.length) return props.jobs
  if (props.preview) {
    // Sample cards so the editor always shows layout when there are no open roles.
    return [
      { id: 's1', title: 'Senior Product Engineer', slug: 'sample-1', location: 'Berlin, DE', type: 'full_time', experienceLevel: 'senior', remoteStatus: 'remote', department: 'Engineering', departmentId: 'sample-eng', createdAt: new Date().toISOString() },
      { id: 's2', title: 'Customer Success Lead', slug: 'sample-2', location: 'Oslo, NO', type: 'full_time', experienceLevel: 'mid', remoteStatus: 'hybrid', department: 'Customer Success', departmentId: 'sample-cs', createdAt: new Date().toISOString() },
      { id: 's3', title: 'Finance Analyst', slug: 'sample-3', location: 'London, UK', type: 'full_time', experienceLevel: 'junior', remoteStatus: 'onsite', department: 'Finance', departmentId: 'sample-fin', createdAt: new Date().toISOString() },
    ]
  }
  return []
})

const totalRoles = computed(() => props.jobs?.length ?? 0)

// Filtering only surfaces once a list is long enough to warrant it, never in the editor.
const FILTER_MIN_ROLES = 6
const searchQuery = ref('')
const locationFilter = ref('')
const typeFilter = ref('')
const departmentFilter = ref('')
const showFilters = computed(() => !props.preview && displayJobs.value.length >= FILTER_MIN_ROLES)

const locationOptions = computed(() => {
  const set = new Set<string>()
  for (const j of displayJobs.value) if (j.location?.trim()) set.add(j.location.trim())
  return [...set].sort((a, b) => a.localeCompare(b))
})
const typeOptions = computed(() => {
  const set = new Set<string>()
  for (const j of displayJobs.value) if (j.type) set.add(j.type)
  return [...set]
})
/** Named departments only — "no department" is not something to filter to. */
const departmentOptions = computed(() =>
  groupRolesByDepartment(displayJobs.value)
    .filter((g) => g.name)
    .map((g) => ({ key: g.key, name: g.name as string })))

const filteredJobs = computed<CareerSiteJob[]>(() => {
  if (!showFilters.value) return displayJobs.value
  const q = searchQuery.value.trim().toLowerCase()
  return displayJobs.value.filter((j) => {
    if (locationFilter.value && j.location !== locationFilter.value) return false
    if (typeFilter.value && j.type !== typeFilter.value) return false
    if (departmentFilter.value && departmentKey(j) !== departmentFilter.value) return false
    if (q && !`${j.title} ${j.location ?? ''}`.toLowerCase().includes(q)) return false
    return true
  })
})
const hasActiveFilters = computed(() =>
  !!(searchQuery.value.trim() || locationFilter.value || typeFilter.value || departmentFilter.value))
function clearFilters() {
  searchQuery.value = ''
  locationFilter.value = ''
  typeFilter.value = ''
  departmentFilter.value = ''
}

/** The same key `groupRolesByDepartment` folds on, so filter and groups agree. */
function departmentKey(j: CareerSiteJob): string {
  return j.departmentId?.trim() || j.department?.trim() || ''
}

// ─────────────────────────────────────────────
// Grouping — the recruiter's choice in the builder (JobsData.groupBy).
// ─────────────────────────────────────────────

/**
 * Always a list of groups, so one piece of card markup serves both layouts:
 * ungrouped is a single unnamed group. Headings stay off when there is
 * nothing to name — an org that groups by department but has not put any open
 * role in one gets its flat list rather than a lone "Other roles" heading.
 */
const jobGroups = computed(() => {
  if (props.data.groupBy !== 'department') {
    return [{ key: '', name: null as string | null, anchor: '', roles: filteredJobs.value }]
  }
  return groupRolesByDepartment(filteredJobs.value)
})
const showGroupHeadings = computed(() =>
  props.data.groupBy === 'department' && (jobGroups.value.length > 1 || !!jobGroups.value[0]?.name))

const inputClass = 'w-full rounded-[var(--cs-radius)] border border-[var(--cs-border)] bg-[var(--cs-surface)] px-3 py-2.5 text-sm text-[var(--cs-text)] placeholder:text-[var(--cs-muted)] focus:outline-none focus:border-[var(--cs-accent)] focus:ring-2 focus:ring-[var(--cs-accent-ring)] transition-colors'
</script>

<template>
  <div class="mx-auto max-w-6xl px-6 @md:px-10">
    <div class="mb-10 flex flex-col gap-4 @md:flex-row @md:items-end @md:justify-between">
      <div class="max-w-2xl">
        <h2
          class="text-3xl leading-tight text-[var(--cs-text)] @md:text-4xl"
          :style="{ fontFamily: 'var(--cs-font-heading)', fontWeight: 'var(--cs-heading-weight)', letterSpacing: 'var(--cs-heading-tracking)' }"
        >
          {{ data.title.trim() || $t('career.openRoles') }}
        </h2>
        <p v-if="data.intro.trim()" class="mt-3 text-lg text-[var(--cs-muted)]">{{ data.intro }}</p>
      </div>
      <span v-if="totalRoles > 0" class="inline-flex w-fit items-center rounded-full px-3 py-1 text-xs font-semibold text-[var(--cs-accent)]" style="background: var(--cs-accent-soft)">
        <template v-if="showFilters && hasActiveFilters">{{ $t('career.filteredOf', { shown: filteredJobs.length, total: totalRoles }) }}</template>
        <template v-else>{{ $t('career.openRolesCount', { count: totalRoles }, totalRoles) }}</template>
      </span>
    </div>

    <!-- Filter bar — appears once the list is long enough to warrant it -->
    <div v-if="showFilters" class="mb-6 flex flex-col gap-2 @sm:flex-row @sm:items-center">
      <div class="relative min-w-0 flex-1">
        <Search class="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--cs-muted)]" />
        <input
          v-model="searchQuery"
          type="search"
          :placeholder="$t('career.searchPlaceholder')"
          :aria-label="$t('career.searchPlaceholder')"
          :class="inputClass"
          class="pl-9"
        >
      </div>
      <select v-if="locationOptions.length > 1" v-model="locationFilter" :aria-label="$t('career.allLocations')" :class="inputClass" class="@sm:w-auto">
        <option value="">{{ $t('career.allLocations') }}</option>
        <option v-for="loc in locationOptions" :key="loc" :value="loc">{{ loc }}</option>
      </select>
      <select v-if="typeOptions.length > 1" v-model="typeFilter" :aria-label="$t('career.allTypes')" :class="inputClass" class="@sm:w-auto">
        <option value="">{{ $t('career.allTypes') }}</option>
        <option v-for="opt in typeOptions" :key="opt" :value="opt">{{ typeLabels[opt] ?? opt }}</option>
      </select>
      <select v-if="departmentOptions.length > 1" v-model="departmentFilter" :aria-label="$t('career.allDepartments')" :class="inputClass" class="@sm:w-auto">
        <option value="">{{ $t('career.allDepartments') }}</option>
        <option v-for="dep in departmentOptions" :key="dep.key" :value="dep.key">{{ dep.name }}</option>
      </select>
      <button
        v-if="hasActiveFilters"
        type="button"
        class="inline-flex items-center justify-center gap-1 rounded-[var(--cs-radius)] px-3 py-2 text-sm font-medium text-[var(--cs-muted)] transition-colors hover:text-[var(--cs-text)]"
        @click="clearFilters"
      >
        <X class="size-3.5" />
        {{ $t('career.clear') }}
      </button>
    </div>

    <!-- Loading skeleton -->
    <div v-if="state === 'loading'" class="space-y-3">
      <div v-for="i in 3" :key="i" class="rounded-[var(--cs-radius)] border border-[var(--cs-border)] bg-[var(--cs-surface)] px-6 py-5">
        <div class="h-4 w-1/3 animate-pulse rounded bg-[var(--cs-bg-alt)]" />
        <div class="mt-3 h-3 w-1/2 animate-pulse rounded bg-[var(--cs-bg-alt)]" />
      </div>
    </div>

    <!-- Empty -->
    <div
      v-else-if="!displayJobs.length"
      class="rounded-[var(--cs-radius)] border border-dashed border-[var(--cs-border)] bg-[var(--cs-surface)] px-6 py-16 text-center"
    >
      <Briefcase class="mx-auto mb-4 size-10 text-[var(--cs-muted)] opacity-60" />
      <h3 class="mb-1 text-base font-semibold text-[var(--cs-text)]">{{ $t('career.emptyTitle') }}</h3>
      <p class="text-sm text-[var(--cs-muted)]">{{ $t('career.emptyBody') }}</p>
    </div>

    <!-- No matches for the active filters -->
    <div
      v-else-if="showFilters && !filteredJobs.length"
      class="rounded-[var(--cs-radius)] border border-[var(--cs-border)] bg-[var(--cs-surface)] px-6 py-14 text-center"
    >
      <Search class="mx-auto mb-3 size-8 text-[var(--cs-muted)] opacity-60" />
      <h3 class="mb-1 text-sm font-semibold text-[var(--cs-text)]">{{ $t('career.noMatchesTitle') }}</h3>
      <button type="button" class="mt-1 text-sm font-medium text-[var(--cs-accent)] hover:underline" @click="clearFilters">
        {{ $t('career.clearFilters') }}
      </button>
    </div>

    <!-- Job list. One group when ungrouped, one per department when the
         recruiter chose to group — the departments block links to the
         anchors below. -->
    <div v-else :class="showGroupHeadings ? 'space-y-10' : 'space-y-3'">
      <div v-for="group in jobGroups" :key="group.key || 'all'" :id="group.anchor || undefined" class="scroll-mt-24">
        <div v-if="showGroupHeadings" class="mb-4 flex items-baseline gap-3 border-b border-[var(--cs-border)] pb-2">
          <h3
            class="text-xl text-[var(--cs-text)] @md:text-2xl"
            :style="{ fontFamily: 'var(--cs-font-heading)', fontWeight: 'var(--cs-heading-weight)' }"
          >
            {{ group.name ?? $t('career.otherRoles') }}
          </h3>
          <span class="text-sm text-[var(--cs-muted)]">{{ group.roles.length }}</span>
        </div>
        <div class="space-y-3">
          <component
            :is="preview ? 'div' : NuxtLink"
            v-for="j in group.roles"
            :key="j.id"
            v-bind="preview ? {} : { to: { path: localePath(`/jobs/${j.slug}`), query: sourceQuery } }"
            class="group flex items-center justify-between gap-4 rounded-[var(--cs-radius)] border border-[var(--cs-border)] bg-[var(--cs-surface)] px-6 py-5 no-underline transition-all hover:-translate-y-0.5 hover:border-[var(--cs-accent)] hover:shadow-md"
          >
            <div class="min-w-0 flex-1">
              <component
                :is="showGroupHeadings ? 'h4' : 'h3'"
                class="text-lg font-semibold text-[var(--cs-text)] transition-colors group-hover:text-[var(--cs-accent)]"
                :style="{ fontFamily: 'var(--cs-font-heading)' }"
              >
                {{ j.title }}
              </component>
              <div class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-[var(--cs-muted)]">
                <span
                  v-if="j.type"
                  class="inline-flex items-center rounded-md px-2 py-0.5 text-xs font-semibold text-[var(--cs-accent)]"
                  style="background: var(--cs-accent-soft)"
                >{{ typeLabels[j.type] ?? j.type }}</span>
                <span v-if="j.experienceLevel">{{ experienceLabels[j.experienceLevel] ?? j.experienceLevel }}</span>
                <span v-if="j.location" class="inline-flex items-center gap-1"><MapPin class="size-3.5" />{{ j.location }}</span>
                <span v-if="j.remoteStatus" class="inline-flex items-center gap-1"><Briefcase class="size-3.5" />{{ remoteLabels[j.remoteStatus] ?? j.remoteStatus }}</span>
                <span v-if="formatSalary(j)" class="font-medium text-[var(--cs-text)]">{{ formatSalary(j) }}</span>
                <span class="opacity-70">· {{ $t('career.posted', { date: formatDate(j.createdAt) }) }}</span>
              </div>
            </div>
            <ChevronRight class="size-5 shrink-0 text-[var(--cs-muted)] transition-colors group-hover:text-[var(--cs-accent)]" />
          </component>
        </div>
      </div>
    </div>
  </div>
</template>
