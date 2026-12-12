<script setup lang="ts">
/**
 * Organization — one place for everything about the workspace a member is in.
 *
 * Four tabs, all read from a single payload (useOrgOverview):
 *   overview  the org, headline counts, and everyone grouped by role;
 *   access    the signed-in member's role, reach and permission matrix,
 *             with a comparison of all five roles on request;
 *   chart     the org chart — departments and who holds a role in each;
 *   settings  every settings page and app area, marked with what the
 *             member's role and the org's plan let them do there.
 *
 * The page describes access; it never grants it. Every link goes to the
 * page that does the editing, which enforces its own permission.
 */
import type { Component } from 'vue'
import {
  AlertTriangle, ArrowRight, Briefcase, Building2, Check, ClipboardList, Crown, Eye, KeyRound,
  LayoutGrid, Loader2, Lock, Mail, Minus, Network, Pencil, RefreshCw, Settings, Shield, ShieldCheck, Users,
} from 'lucide-vue-next'
import { ORG_ROLES, type OrgRole } from '~~/shared/permissions'
import { tierDisplayName } from '~~/shared/billing'
import {
  heldOrgRoles, permissionMatrix, primaryOrgRole, rolesAllow, roleActions, PERMISSION_RESOURCES,
  type PermissionResource,
} from '~~/shared/org-overview'
import { buildOrgChart, findOrgChartNode } from '~~/shared/org-chart'
import type { SettingsNavItem } from '~/composables/useSettingsNav'

const { hasPage } = useEdition()

definePageMeta({
  layout: 'dashboard',
  middleware: ['auth', 'require-org'],
})

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const localePath = useLocalePath()

useSeoMeta({
  title: () => t('dashboard.organization.seoTitle'),
  description: () => t('dashboard.organization.seoDescription'),
})

const { overview, isLoading, error, refresh } = useOrgOverview()
const { groups: settingsGroups } = useSettingsNav()
const { navItems } = useDashboardNav()
const { hasFeature, billingEnabled, tier } = usePlanFeature()
const { formatDate } = useOrgSettings()

// ─── Tabs ───────────────────────────────────────────────────────────

type Tab = 'overview' | 'access' | 'chart' | 'settings'
const TABS: Tab[] = ['overview', 'access', 'chart', 'settings']

const tabs = computed<Array<{ key: Tab, label: string, icon: Component }>>(() => [
  { key: 'overview', label: t('dashboard.organization.tabs.overview'), icon: Building2 },
  { key: 'access', label: t('dashboard.organization.tabs.access'), icon: KeyRound },
  { key: 'chart', label: t('dashboard.organization.tabs.chart'), icon: Network },
  { key: 'settings', label: t('dashboard.organization.tabs.settings'), icon: LayoutGrid },
])

const activeTab = computed<Tab>({
  get: () => {
    const raw = route.query.tab
    return typeof raw === 'string' && (TABS as string[]).includes(raw) ? raw as Tab : 'overview'
  },
  set: (tab) => {
    const query = { ...route.query }
    if (tab === 'overview') delete query.tab
    else query.tab = tab
    router.replace({ query })
  },
})

// ─── Role & permissions ─────────────────────────────────────────────

const heldRoles = computed(() => heldOrgRoles(overview.value?.me.role))
const primaryRole = computed(() => primaryOrgRole(overview.value?.me.role))

const roleConfig = computed<Record<OrgRole, { label: string, description: string, color: string, bg: string, icon: Component }>>(() => ({
  owner: { label: t('dashboard.settings.members.roleOwner'), description: t('dashboard.organization.roleDesc.owner'), color: 'text-warning-700 dark:text-warning-400', bg: 'bg-warning-50 dark:bg-warning-950', icon: Crown },
  admin: { label: t('dashboard.settings.members.roleAdmin'), description: t('dashboard.settings.members.roleDescAdmin'), color: 'text-brand-700 dark:text-brand-400', bg: 'bg-brand-50 dark:bg-brand-950', icon: ShieldCheck },
  member: { label: t('dashboard.settings.members.roleRecruiter'), description: t('dashboard.settings.members.roleDescRecruiter'), color: 'text-surface-700 dark:text-surface-300', bg: 'bg-surface-100 dark:bg-surface-800', icon: Shield },
  hiringManager: { label: t('dashboard.settings.members.roleHiringManager'), description: t('dashboard.settings.members.roleDescHiringManager'), color: 'text-success-700 dark:text-success-400', bg: 'bg-success-50 dark:bg-success-950', icon: Briefcase },
  interviewer: { label: t('dashboard.settings.members.roleInterviewer'), description: t('dashboard.settings.members.roleDescInterviewer'), color: 'text-surface-600 dark:text-surface-400', bg: 'bg-surface-50 dark:bg-surface-800/60', icon: ClipboardList },
}))

function roleOf(role: string) {
  return roleConfig.value[primaryOrgRole(role)]
}

/** Whether the member's role(s) satisfy a request — client-side mirror of requirePermission(). */
function can(request: Partial<Record<PermissionResource, readonly string[]>>): boolean {
  return rolesAllow(heldRoles.value, request)
}

const matrix = computed(() => permissionMatrix(heldRoles.value))
const compareRoles = ref(false)

/** One letter per allowed action for the all-roles comparison cells; `cancel` gets X so it cannot be read as create. */
function actionInitials(role: OrgRole, resource: PermissionResource): string {
  return roleActions(role, resource).map(a => (a === 'cancel' ? 'X' : a[0]!.toUpperCase())).join(' ')
}

const reachSummary = computed(() => {
  const me = overview.value?.me
  if (!me) return ''
  if (me.orgWide) {
    return primaryRole.value === 'member'
      ? t('dashboard.organization.reach.everyoneSetting')
      : t('dashboard.organization.reach.orgWide')
  }
  return t('dashboard.organization.reach.assigned', {
    departments: me.departments.length,
    jobs: me.jobs.length,
  })
})

const departmentRoleLabel = computed<Record<string, string>>(() => ({
  head: t('dashboard.jobs.hiringTeam.departmentRoles.head'),
  recruiter: t('dashboard.jobs.hiringTeam.departmentRoles.recruiter'),
  viewer: t('dashboard.jobs.hiringTeam.departmentRoles.viewer'),
}))

const jobRoleLabel = computed<Record<string, string>>(() => ({
  hiring_manager: t('dashboard.jobs.hiringTeam.roles.hiring_manager'),
  recruiter: t('dashboard.jobs.hiringTeam.roles.recruiter'),
  coordinator: t('dashboard.jobs.hiringTeam.roles.coordinator'),
  interviewer: t('dashboard.jobs.hiringTeam.roles.interviewer'),
}))

// ─── People ─────────────────────────────────────────────────────────

const peopleByRole = computed(() => {
  const members = overview.value?.members ?? []
  return ORG_ROLES
    .map(role => ({ role, people: members.filter(m => primaryOrgRole(m.role) === role) }))
    .filter(group => group.people.length > 0)
})

/** Department names a person holds a role in, for the people list. */
function departmentsOf(userId: string): string[] {
  const data = overview.value
  if (!data) return []
  const names = new Map(data.departments.map(d => [d.id, d.name]))
  return data.departmentMembers
    .filter(dm => dm.userId === userId)
    .map(dm => names.get(dm.departmentId) ?? '')
    .filter(Boolean)
}

function initials(name: string | null | undefined, email?: string): string {
  const parts = (name ?? '').split(' ').filter(Boolean)
  if (parts.length >= 2) return `${parts[0]![0]}${parts[parts.length - 1]![0]}`.toUpperCase()
  return (name?.[0] ?? email?.[0] ?? '?').toUpperCase()
}

// ─── Org chart ──────────────────────────────────────────────────────

const chartRoot = computed(() => {
  const data = overview.value
  if (!data) return null
  return buildOrgChart(data, {
    member: t('dashboard.organization.chart.groups.member'),
    hiringManager: t('dashboard.organization.chart.groups.hiringManager'),
    interviewer: t('dashboard.organization.chart.groups.interviewer'),
  })
})

const selectedNodeId = ref<string | null>(null)
const selectedNode = computed(() => chartRoot.value ? findOrgChartNode(chartRoot.value, selectedNodeId.value) : null)

// ─── Settings directory ─────────────────────────────────────────────

type ItemStatus = 'locked' | 'manage' | 'view' | 'personal'

function itemStatus(item: SettingsNavItem): ItemStatus {
  if (item.feature && !hasFeature(item.feature)) return 'locked'
  if (!item.manage) return 'personal'
  return can(item.manage) ? 'manage' : 'view'
}

const statusMeta = computed<Record<ItemStatus, { label: string, class: string, icon: Component }>>(() => ({
  manage: { label: t('dashboard.organization.status.manage'), class: 'text-success-700 dark:text-success-400 bg-success-50 dark:bg-success-950/50', icon: Pencil },
  view: { label: t('dashboard.organization.status.view'), class: 'text-surface-600 dark:text-surface-400 bg-surface-100 dark:bg-surface-800', icon: Eye },
  personal: { label: t('dashboard.organization.status.personal'), class: 'text-brand-700 dark:text-brand-400 bg-brand-50 dark:bg-brand-950/50', icon: Check },
  locked: { label: t('dashboard.organization.status.locked'), class: 'text-warning-700 dark:text-warning-400 bg-warning-50 dark:bg-warning-950/50', icon: Lock },
}))

/** The app areas, minus this page and settings (listed above). */
const viewItems = computed(() => navItems.value.filter(item => !['organization', 'settings'].includes(item.key)))

const planName = computed(() => billingEnabled.value ? tierDisplayName(tier.value) : null)
</script>

<template>
  <!-- The chart is a wide tree, so that tab drops the reading-width cap and
       spans the whole main column instead of scrolling sideways early. -->
  <div :class="activeTab === 'chart' ? 'w-full' : 'mx-auto max-w-6xl'">
    <!-- ─── Page header ─── -->
    <div class="mb-6 flex flex-wrap items-start justify-between gap-4">
      <div class="flex items-center gap-4 min-w-0">
        <div class="card flex size-14 shrink-0 items-center justify-center overflow-hidden">
          <img v-if="overview?.org.logo" :src="overview.org.logo" :alt="overview.org.name" class="size-full object-contain" />
          <Building2 v-else class="size-6 text-surface-400" />
        </div>
        <div class="min-w-0">
          <h1 class="truncate text-xl font-bold tracking-tight text-surface-900 dark:text-surface-50">
            {{ overview?.org.name ?? $t('dashboard.organization.title') }}
          </h1>
          <div class="mt-1 flex flex-wrap items-center gap-2 text-sm text-surface-500 dark:text-surface-400">
            <span v-if="overview" class="font-mono text-xs">/{{ overview.org.slug }}</span>
            <span
              v-if="planName"
              class="inline-flex items-center rounded-full border border-brand-200 dark:border-brand-800 bg-brand-50 dark:bg-brand-950/40 px-2 py-0.5 text-xs font-medium text-brand-700 dark:text-brand-300"
            >
              {{ $t('dashboard.organization.planChip', { plan: planName }) }}
            </span>
            <span v-if="overview" class="text-xs">
              {{ $t('dashboard.organization.createdOn', { date: formatDate(String(overview.org.createdAt).slice(0, 10)) }) }}
            </span>
          </div>
        </div>
      </div>
      <div class="flex items-center gap-2">
        <NuxtLink
          v-if="can({ organization: ['update'] })"
          :to="$localePath('/dashboard/settings')"
          class="inline-flex items-center gap-1.5 rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 px-3 py-1.5 text-sm font-medium text-surface-700 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-800 transition-colors no-underline"
        >
          <Settings class="size-4" />
          {{ $t('dashboard.organization.editOrg') }}
        </NuxtLink>
        <NuxtLink
          v-if="can({ invitation: ['create'] })"
          :to="$localePath('/dashboard/settings/members')"
          class="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-700 transition-colors no-underline"
        >
          <Users class="size-4" />
          {{ $t('dashboard.organization.invite') }}
        </NuxtLink>
      </div>
    </div>

    <!-- ─── Tabs ─── -->
    <div class="mb-6 flex gap-1 overflow-x-auto scrollbar-none border-b border-surface-200 dark:border-surface-800">
      <button
        v-for="tab in tabs"
        :key="tab.key"
        type="button"
        class="-mb-px inline-flex shrink-0 items-center gap-2 border-b-2 px-3 py-2.5 text-sm font-medium transition-colors"
        :class="activeTab === tab.key
          ? 'border-brand-600 text-brand-700 dark:text-brand-300'
          : 'border-transparent text-surface-500 dark:text-surface-400 hover:text-surface-900 dark:hover:text-surface-100'"
        :aria-current="activeTab === tab.key ? 'page' : undefined"
        @click="activeTab = tab.key"
      >
        <component :is="tab.icon" class="size-4" />
        {{ tab.label }}
      </button>
    </div>

    <!-- ─── Loading / error ─── -->
    <div v-if="isLoading && !overview" class="flex items-center justify-center py-20 text-surface-400">
      <Loader2 class="size-6 animate-spin" />
    </div>
    <div
      v-else-if="error && !overview"
      class="rounded-xl border border-danger-200 dark:border-danger-900 bg-danger-50/50 dark:bg-danger-950/30 p-6"
    >
      <div class="flex items-center gap-3">
        <AlertTriangle class="size-5 text-danger-500" />
        <p class="text-sm text-danger-700 dark:text-danger-300">{{ $t('dashboard.organization.errLoad') }}</p>
        <button
          type="button"
          class="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-danger-200 dark:border-danger-800 px-3 py-1.5 text-sm font-medium text-danger-700 dark:text-danger-300 hover:bg-danger-100 dark:hover:bg-danger-900/40 transition-colors"
          @click="refresh()"
        >
          <RefreshCw class="size-3.5" />
          {{ $t('dashboard.organization.retry') }}
        </button>
      </div>
    </div>

    <template v-else-if="overview">
      <!-- ═══════════════ OVERVIEW ═══════════════ -->
      <div v-if="activeTab === 'overview'" class="space-y-6">
        <!-- Stats -->
        <div class="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <NuxtLink
            :to="$localePath('/dashboard/settings/members')"
            class="card p-4 no-underline hover:border-brand-300 dark:hover:border-brand-700 transition-colors"
          >
            <div class="flex items-center gap-2 text-xs font-medium text-surface-500 dark:text-surface-400">
              <Users class="size-3.5" />
              {{ $t('dashboard.organization.stats.members') }}
            </div>
            <div class="mt-1 text-2xl font-bold tabular-nums text-surface-900 dark:text-surface-50">{{ overview.org.memberCount }}</div>
          </NuxtLink>
          <NuxtLink
            :to="$localePath('/dashboard/settings/members')"
            class="card p-4 no-underline hover:border-brand-300 dark:hover:border-brand-700 transition-colors"
          >
            <div class="flex items-center gap-2 text-xs font-medium text-surface-500 dark:text-surface-400">
              <Mail class="size-3.5" />
              {{ $t('dashboard.organization.stats.pendingInvitations') }}
            </div>
            <div class="mt-1 text-2xl font-bold tabular-nums text-surface-900 dark:text-surface-50">{{ overview.org.pendingInvitations }}</div>
          </NuxtLink>
          <NuxtLink
            v-if="hasPage('/dashboard/settings/departments')"
            :to="$localePath('/dashboard/settings/departments')"
            class="card p-4 no-underline hover:border-brand-300 dark:hover:border-brand-700 transition-colors"
          >
            <div class="flex items-center gap-2 text-xs font-medium text-surface-500 dark:text-surface-400">
              <Network class="size-3.5" />
              {{ $t('dashboard.organization.stats.departments') }}
            </div>
            <div class="mt-1 text-2xl font-bold tabular-nums text-surface-900 dark:text-surface-50">{{ overview.org.departmentCount }}</div>
          </NuxtLink>
          <NuxtLink
            :to="$localePath('/dashboard/jobs')"
            class="card p-4 no-underline hover:border-brand-300 dark:hover:border-brand-700 transition-colors"
          >
            <div class="flex items-center gap-2 text-xs font-medium text-surface-500 dark:text-surface-400">
              <Briefcase class="size-3.5" />
              {{ $t('dashboard.organization.stats.openRoles') }}
            </div>
            <div class="mt-1 text-2xl font-bold tabular-nums text-surface-900 dark:text-surface-50">{{ overview.org.openJobCount }}</div>
          </NuxtLink>
        </div>

        <div class="grid gap-6 lg:grid-cols-3">
          <!-- Your role, in brief -->
          <section class="card p-5 lg:col-span-1">
            <h2 class="text-sm font-semibold text-surface-900 dark:text-surface-100">{{ $t('dashboard.organization.yourRole') }}</h2>
            <div class="mt-3 flex items-center gap-3">
              <div class="flex size-10 items-center justify-center rounded-lg" :class="roleConfig[primaryRole].bg">
                <component :is="roleConfig[primaryRole].icon" class="size-5" :class="roleConfig[primaryRole].color" />
              </div>
              <div>
                <div class="text-base font-semibold" :class="roleConfig[primaryRole].color">{{ roleConfig[primaryRole].label }}</div>
                <div class="text-xs text-surface-500 dark:text-surface-400">{{ roleConfig[primaryRole].description }}</div>
              </div>
            </div>
            <p class="mt-3 text-sm text-surface-600 dark:text-surface-400">{{ reachSummary }}</p>
            <p class="mt-1 text-xs text-surface-400 dark:text-surface-500">
              {{ $t('dashboard.organization.memberSince', { date: formatDate(String(overview.me.joinedAt).slice(0, 10)) }) }}
            </p>
            <button
              type="button"
              class="mt-4 inline-flex items-center gap-1 text-sm font-medium text-brand-600 dark:text-brand-400 hover:underline"
              @click="activeTab = 'access'"
            >
              {{ $t('dashboard.organization.seePermissions') }}
              <ArrowRight class="size-3.5" />
            </button>
          </section>

          <!-- People by role -->
          <section class="card lg:col-span-2 overflow-hidden">
            <div class="flex items-center justify-between border-b border-surface-200 dark:border-surface-800 px-5 py-4">
              <h2 class="text-sm font-semibold text-surface-900 dark:text-surface-100">{{ $t('dashboard.organization.people') }}</h2>
              <NuxtLink
                :to="$localePath('/dashboard/settings/members')"
                class="inline-flex items-center gap-1 text-xs font-medium text-brand-600 dark:text-brand-400 no-underline hover:underline"
              >
                {{ $t('dashboard.organization.manageMembers') }}
                <ArrowRight class="size-3" />
              </NuxtLink>
            </div>
            <div class="divide-y divide-surface-100 dark:divide-surface-800">
              <div v-for="group in peopleByRole" :key="group.role" class="px-5 py-3">
                <div class="mb-2 flex items-center gap-2">
                  <component :is="roleConfig[group.role].icon" class="size-3.5" :class="roleConfig[group.role].color" />
                  <span class="text-xs font-semibold uppercase tracking-wider text-surface-500 dark:text-surface-400">
                    {{ roleConfig[group.role].label }}
                  </span>
                  <span class="text-xs text-surface-400 dark:text-surface-500 tabular-nums">{{ group.people.length }}</span>
                </div>
                <ul class="grid gap-2 sm:grid-cols-2">
                  <li
                    v-for="person in group.people"
                    :key="person.memberId"
                    class="flex items-center gap-2.5 rounded-lg px-2 py-1.5"
                    :class="person.userId === overview.me.userId && 'bg-brand-50/60 dark:bg-brand-950/30'"
                  >
                    <span class="inline-flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-surface-200 dark:bg-surface-700 text-2xs font-semibold text-surface-700 dark:text-surface-200">
                      <img v-if="person.image" :src="person.image" :alt="person.name" class="size-full object-cover" />
                      <template v-else>{{ initials(person.name, person.email) }}</template>
                    </span>
                    <div class="min-w-0">
                      <div class="truncate text-sm font-medium text-surface-900 dark:text-surface-100">
                        {{ person.name }}
                        <span v-if="person.userId === overview.me.userId" class="ml-1 text-xs font-normal text-brand-600 dark:text-brand-400">{{ $t('dashboard.organization.chart.you') }}</span>
                      </div>
                      <div class="truncate text-xs text-surface-500 dark:text-surface-400">
                        {{ person.title || person.email }}
                        <template v-if="departmentsOf(person.userId).length"> · {{ departmentsOf(person.userId).join(', ') }}</template>
                      </div>
                    </div>
                  </li>
                </ul>
              </div>
            </div>
          </section>
        </div>
      </div>

      <!-- ═══════════════ ACCESS ═══════════════ -->
      <div v-else-if="activeTab === 'access'" class="space-y-6">
        <div class="grid gap-6 lg:grid-cols-3">
          <!-- Role card -->
          <section class="card p-5">
            <h2 class="text-sm font-semibold text-surface-900 dark:text-surface-100">{{ $t('dashboard.organization.yourRole') }}</h2>
            <div class="mt-3 flex flex-wrap gap-2">
              <span
                v-for="role in heldRoles"
                :key="role"
                class="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium"
                :class="[roleConfig[role].bg, roleConfig[role].color]"
              >
                <component :is="roleConfig[role].icon" class="size-3.5" />
                {{ roleConfig[role].label }}
              </span>
            </div>
            <p class="mt-3 text-sm text-surface-600 dark:text-surface-400">{{ roleConfig[primaryRole].description }}</p>
            <p class="mt-3 text-xs text-surface-400 dark:text-surface-500">{{ $t('dashboard.organization.roleChangeHint') }}</p>
          </section>

          <!-- Reach -->
          <section class="card p-5 lg:col-span-2">
            <h2 class="text-sm font-semibold text-surface-900 dark:text-surface-100">{{ $t('dashboard.organization.reach.title') }}</h2>
            <p class="mt-2 text-sm text-surface-600 dark:text-surface-400">{{ reachSummary }}</p>
            <p v-if="!overview.me.talentBank" class="mt-1 text-xs text-surface-500 dark:text-surface-400">
              {{ $t('dashboard.organization.reach.noTalentBank') }}
            </p>

            <div class="mt-4 grid gap-4 sm:grid-cols-2">
              <div>
                <h3 class="text-xs font-semibold uppercase tracking-wider text-surface-500 dark:text-surface-400">
                  {{ $t('dashboard.organization.reach.departments') }}
                </h3>
                <ul v-if="overview.me.departments.length" class="mt-2 space-y-1.5">
                  <li v-for="d in overview.me.departments" :key="d.id" class="flex items-center justify-between gap-2 text-sm">
                    <span class="truncate text-surface-800 dark:text-surface-200">{{ d.name }}</span>
                    <span class="shrink-0 rounded-full bg-surface-100 dark:bg-surface-800 px-2 py-0.5 text-xs text-surface-600 dark:text-surface-400">
                      {{ departmentRoleLabel[d.role] }}
                    </span>
                  </li>
                </ul>
                <p v-else class="mt-2 text-sm text-surface-400 dark:text-surface-500">{{ $t('dashboard.organization.reach.noDepartments') }}</p>
              </div>
              <div>
                <h3 class="text-xs font-semibold uppercase tracking-wider text-surface-500 dark:text-surface-400">
                  {{ $t('dashboard.organization.reach.hiringTeams') }}
                </h3>
                <ul v-if="overview.me.jobs.length" class="mt-2 space-y-1.5">
                  <li v-for="j in overview.me.jobs" :key="j.jobId" class="flex items-center justify-between gap-2 text-sm">
                    <NuxtLink :to="$localePath(`/dashboard/jobs/${j.jobId}`)" class="truncate text-surface-800 dark:text-surface-200 no-underline hover:text-brand-600 dark:hover:text-brand-400">
                      {{ j.title }}
                    </NuxtLink>
                    <span class="shrink-0 rounded-full bg-surface-100 dark:bg-surface-800 px-2 py-0.5 text-xs text-surface-600 dark:text-surface-400">
                      {{ jobRoleLabel[j.role] }}
                    </span>
                  </li>
                </ul>
                <p v-else class="mt-2 text-sm text-surface-400 dark:text-surface-500">{{ $t('dashboard.organization.reach.noHiringTeams') }}</p>
              </div>
            </div>
          </section>
        </div>

        <!-- Permission matrix -->
        <section class="card overflow-hidden">
          <div class="flex flex-wrap items-center justify-between gap-3 border-b border-surface-200 dark:border-surface-800 px-5 py-4">
            <div>
              <h2 class="text-sm font-semibold text-surface-900 dark:text-surface-100">{{ $t('dashboard.organization.permissions.title') }}</h2>
              <p class="mt-0.5 text-xs text-surface-500 dark:text-surface-400">{{ $t('dashboard.organization.permissions.subtitle') }}</p>
            </div>
            <label class="inline-flex cursor-pointer items-center gap-2 text-sm text-surface-600 dark:text-surface-400">
              <input v-model="compareRoles" type="checkbox" class="size-4 rounded border-surface-300 text-brand-600 focus:ring-brand-500" />
              {{ $t('dashboard.organization.permissions.compareAll') }}
            </label>
          </div>

          <div class="overflow-x-auto">
            <table v-if="!compareRoles" class="w-full text-sm">
              <thead class="bg-surface-50 dark:bg-surface-950/40 text-xs uppercase tracking-wider text-surface-500 dark:text-surface-400">
                <tr>
                  <th class="px-5 py-2.5 text-left font-semibold">{{ $t('dashboard.organization.permissions.resource') }}</th>
                  <th class="px-3 py-2.5 text-left font-semibold">{{ $t('dashboard.organization.permissions.allowed') }}</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-surface-100 dark:divide-surface-800">
                <tr v-for="row in matrix" :key="row.resource" :class="!row.any && 'opacity-60'">
                  <td class="px-5 py-2.5 font-medium text-surface-800 dark:text-surface-200 whitespace-nowrap">
                    {{ $t(`dashboard.organization.resources.${row.resource}`) }}
                  </td>
                  <td class="px-3 py-2.5">
                    <div class="flex flex-wrap gap-1.5">
                      <span
                        v-for="cell in row.actions"
                        :key="cell.action"
                        class="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium"
                        :class="cell.allowed
                          ? 'bg-success-50 dark:bg-success-950/50 text-success-700 dark:text-success-400'
                          : 'bg-surface-100 dark:bg-surface-800 text-surface-400 dark:text-surface-500 line-through'"
                      >
                        <Check v-if="cell.allowed" class="size-3" />
                        <Minus v-else class="size-3" />
                        {{ $t(`dashboard.organization.actions.${cell.action}`) }}
                      </span>
                    </div>
                  </td>
                </tr>
              </tbody>
            </table>

            <table v-else class="w-full text-sm">
              <thead class="bg-surface-50 dark:bg-surface-950/40 text-xs uppercase tracking-wider text-surface-500 dark:text-surface-400">
                <tr>
                  <th class="px-5 py-2.5 text-left font-semibold">{{ $t('dashboard.organization.permissions.resource') }}</th>
                  <th
                    v-for="role in ORG_ROLES"
                    :key="role"
                    class="px-3 py-2.5 text-left font-semibold whitespace-nowrap"
                    :class="heldRoles.includes(role) && 'text-brand-700 dark:text-brand-300'"
                  >
                    {{ roleConfig[role].label }}
                  </th>
                </tr>
              </thead>
              <tbody class="divide-y divide-surface-100 dark:divide-surface-800">
                <tr v-for="resource in PERMISSION_RESOURCES" :key="resource">
                  <td class="px-5 py-2 font-medium text-surface-800 dark:text-surface-200 whitespace-nowrap">
                    {{ $t(`dashboard.organization.resources.${resource}`) }}
                  </td>
                  <td
                    v-for="role in ORG_ROLES"
                    :key="role"
                    class="px-3 py-2 font-mono text-xs tabular-nums"
                    :class="heldRoles.includes(role)
                      ? 'bg-brand-50/50 dark:bg-brand-950/20 text-brand-800 dark:text-brand-200'
                      : 'text-surface-600 dark:text-surface-400'"
                  >
                    {{ actionInitials(role, resource) || '—' }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p v-if="compareRoles" class="border-t border-surface-100 dark:border-surface-800 px-5 py-3 text-xs text-surface-400 dark:text-surface-500">
            {{ $t('dashboard.organization.permissions.legend') }}
          </p>
        </section>
      </div>

      <!-- ═══════════════ ORG CHART ═══════════════ -->
      <div v-else-if="activeTab === 'chart'">
        <OrgChart
          v-if="chartRoot"
          v-model:selected-id="selectedNodeId"
          :root="chartRoot"
          :current-user-id="overview.me.userId"
        />
        <OrgChartDetailDrawer
          v-if="selectedNode"
          :node="selectedNode"
          :current-user-id="overview.me.userId"
          @close="selectedNodeId = null"
          @changed="refresh()"
        />
      </div>

      <!-- ═══════════════ SETTINGS & VIEWS ═══════════════ -->
      <div v-else-if="activeTab === 'settings'" class="space-y-6">
        <p class="text-sm text-surface-500 dark:text-surface-400">{{ $t('dashboard.organization.settingsIntro') }}</p>

        <section
          v-for="group in settingsGroups"
          :key="group.key"
          class="card overflow-hidden"
        >
          <h2 class="border-b border-surface-200 dark:border-surface-800 px-5 py-3 text-xs font-semibold uppercase tracking-wider text-surface-500 dark:text-surface-400">
            {{ group.label }}
          </h2>
          <ul class="grid sm:grid-cols-2 xl:grid-cols-3 divide-y sm:divide-y-0 divide-surface-100 dark:divide-surface-800">
            <li v-for="item in group.items" :key="item.key">
              <NuxtLink
                :to="$localePath(item.to)"
                class="group flex h-full items-start gap-3 px-5 py-4 no-underline hover:bg-surface-50 dark:hover:bg-surface-800/40 transition-colors"
              >
                <div class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface-100 dark:bg-surface-800 text-surface-500 dark:text-surface-400 group-hover:text-brand-600 dark:group-hover:text-brand-400 transition-colors">
                  <component :is="item.icon" class="size-4" />
                </div>
                <div class="min-w-0 flex-1">
                  <div class="flex items-center gap-1.5">
                    <span class="truncate text-sm font-medium text-surface-900 dark:text-surface-100">{{ item.label }}</span>
                    <span v-if="item.badge" class="shrink-0 rounded-full border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-1.5 py-0.5 text-3xs font-medium text-amber-700 dark:text-amber-400">{{ item.badge }}</span>
                  </div>
                  <p class="mt-0.5 truncate text-xs text-surface-500 dark:text-surface-400">{{ item.description }}</p>
                  <span
                    class="mt-2 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-2xs font-medium"
                    :class="statusMeta[itemStatus(item)].class"
                  >
                    <component :is="statusMeta[itemStatus(item)].icon" class="size-3" />
                    {{ statusMeta[itemStatus(item)].label }}
                  </span>
                </div>
              </NuxtLink>
            </li>
          </ul>
        </section>

        <!-- App areas -->
        <section class="card overflow-hidden">
          <div class="border-b border-surface-200 dark:border-surface-800 px-5 py-3">
            <h2 class="text-xs font-semibold uppercase tracking-wider text-surface-500 dark:text-surface-400">{{ $t('dashboard.organization.views.title') }}</h2>
            <p class="mt-0.5 text-xs text-surface-400 dark:text-surface-500">{{ $t('dashboard.organization.views.subtitle') }}</p>
          </div>
          <ul class="grid sm:grid-cols-2 xl:grid-cols-4">
            <li v-for="item in viewItems" :key="item.key">
              <NuxtLink
                :to="$localePath(item.to)"
                class="group flex items-center gap-3 px-5 py-3.5 no-underline hover:bg-surface-50 dark:hover:bg-surface-800/40 transition-colors"
              >
                <component :is="item.icon" class="size-4 shrink-0 text-surface-400 group-hover:text-brand-600 dark:group-hover:text-brand-400 transition-colors" />
                <span class="flex-1 truncate text-sm text-surface-800 dark:text-surface-200">{{ item.label }}</span>
                <Lock
                  v-if="item.feature && !hasFeature(item.feature)"
                  class="size-3.5 shrink-0 text-warning-500"
                  :aria-label="$t('dashboard.organization.status.locked')"
                />
                <Check v-else class="size-3.5 shrink-0 text-success-500" />
              </NuxtLink>
            </li>
          </ul>
        </section>
      </div>
    </template>
  </div>
</template>
