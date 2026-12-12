<script setup lang="ts">
import { Loader2, Trash2, UserPlus, Users, Clock, ExternalLink, X } from 'lucide-vue-next'
import { JOB_ROLES, type JobRole, type DepartmentRole } from '~~/shared/access'
import { ASSIGNABLE_ORG_ROLES, type AssignableOrgRole } from '~~/shared/permissions'

/** Grant wording in a grants workspace; recruiting copy otherwise. */
const { tw } = useAwardTerms()

definePageMeta({
  layout: 'dashboard',
  middleware: ['auth', 'require-org'],
})

const route = useRoute()
const jobId = route.params.id as string
const { t } = useI18n()
const toast = useToast()
const { handlePreviewReadOnlyError } = usePreviewReadOnly()

const { job } = useJob(jobId)
const { members, inherited, canManage, isLoading, error: loadError, addMember, removeMember } = useHiringTeam(jobId)

useSeoMeta({
  title: computed(() =>
    job.value
      ? `${tw('dashboard.jobs.hiringTeam.title')} — ${job.value.title}`
      : tw('dashboard.jobs.hiringTeam.title'),
  ),
})

// ─────────────────────────────────────────────
// Labels
// ─────────────────────────────────────────────

const jobRoleOptions = computed(() => JOB_ROLES.map(role => ({
  value: role,
  label: tw(`dashboard.jobs.hiringTeam.roles.${role}`),
  description: tw(`dashboard.jobs.hiringTeam.roleDesc.${role}`),
})))

const orgRoleOptions = computed(() => ASSIGNABLE_ORG_ROLES.map(role => ({
  value: role,
  label: tw(`dashboard.jobs.hiringTeam.orgRoles.${role}`),
})))

function jobRoleLabel(role: JobRole) {
  return tw(`dashboard.jobs.hiringTeam.roles.${role}`)
}

function departmentRoleLabel(role: DepartmentRole) {
  return tw(`dashboard.jobs.hiringTeam.departmentRoles.${role}`)
}

const jobRoleBadgeClasses: Record<JobRole, string> = {
  hiring_manager: 'bg-brand-50 text-brand-700 ring-brand-200 dark:bg-brand-950/60 dark:text-brand-300 dark:ring-brand-800',
  recruiter: 'bg-success-50 text-success-700 ring-success-200 dark:bg-success-950/60 dark:text-success-400 dark:ring-success-800',
  coordinator: 'bg-warning-50 text-warning-700 ring-warning-200 dark:bg-warning-950/60 dark:text-warning-400 dark:ring-warning-800',
  interviewer: 'bg-surface-100 text-surface-700 ring-surface-200 dark:bg-surface-800 dark:text-surface-300 dark:ring-surface-700',
}

function initials(person: { name: string | null, email: string }) {
  const source = person.name?.trim() || person.email
  return source.split(/[\s@.]+/).filter(Boolean).slice(0, 2).map(p => p[0]!.toUpperCase()).join('')
}

// ─────────────────────────────────────────────
// Add to the team
// ─────────────────────────────────────────────

const newRole = ref<JobRole>('hiring_manager')
const isAdding = ref(false)
const addError = ref('')

/** Mirrors server/utils/grants.ts `orgRoleForJobRole`. */
function defaultOrgRoleFor(role: JobRole): AssignableOrgRole {
  switch (role) {
    case 'hiring_manager': return 'hiringManager'
    case 'interviewer': return 'interviewer'
    default: return 'member'
  }
}

/** An email the picker did not recognise, waiting for an org role before it is invited. */
const pendingInvite = ref<{ email: string, orgRole: AssignableOrgRole } | null>(null)

// The org role follows the job role until the recruiter picks one by hand.
watch(newRole, (role) => {
  if (pendingInvite.value) pendingInvite.value.orgRole = defaultOrgRoleFor(role)
})

const memberUserIds = computed(() => members.value.map(m => m.userId).filter((id): id is string => !!id))

function errorMessage(err: unknown, fallback: string) {
  const data = (err as { data?: { statusMessage?: string } })?.data
  return data?.statusMessage || fallback
}

async function submitAdd(input: { userId?: string, email?: string, orgRole?: AssignableOrgRole }) {
  if (isAdding.value) return
  isAdding.value = true
  addError.value = ''
  try {
    await addMember({ ...input, role: newRole.value })
    pendingInvite.value = null
    toast.success(tw('dashboard.jobs.hiringTeam.added'))
  } catch (err) {
    if (handlePreviewReadOnlyError(err)) return
    addError.value = errorMessage(err, tw('dashboard.jobs.hiringTeam.errAdd'))
  } finally {
    isAdding.value = false
  }
}

function onSelectMember(member: { userId: string }) {
  pendingInvite.value = null
  submitAdd({ userId: member.userId })
}

function onInvite(email: string) {
  addError.value = ''
  pendingInvite.value = { email, orgRole: defaultOrgRoleFor(newRole.value) }
}

function confirmInvite() {
  if (!pendingInvite.value) return
  submitAdd({ email: pendingInvite.value.email, orgRole: pendingInvite.value.orgRole })
}

// ─────────────────────────────────────────────
// Remove
// ─────────────────────────────────────────────

const removingId = ref<string | null>(null)
const removeError = ref('')

async function onRemove(memberId: string) {
  removingId.value = memberId
  removeError.value = ''
  try {
    await removeMember(memberId)
  } catch (err) {
    if (handlePreviewReadOnlyError(err)) return
    removeError.value = errorMessage(err, tw('dashboard.jobs.hiringTeam.errRemove'))
  } finally {
    removingId.value = null
  }
}
</script>

<template>
  <div class="max-w-3xl mx-auto px-4 sm:px-6 py-8">
    <!-- Header -->
    <div class="mb-8">
      <h1 class="text-2xl font-bold text-surface-900 dark:text-surface-50">{{ tw('dashboard.jobs.hiringTeam.title') }}</h1>
      <p v-if="job" class="text-sm text-surface-500 dark:text-surface-400 mt-1">
        <i18n-t keypath="dashboard.jobs.hiringTeam.subtitle" tag="span" scope="global">
          <template #title><strong>{{ job.title }}</strong></template>
        </i18n-t>
      </p>
      <p class="text-sm text-surface-500 dark:text-surface-400 mt-2">{{ tw('dashboard.jobs.hiringTeam.explainer') }}</p>
    </div>

    <div v-if="isLoading && !members.length" class="flex items-center gap-2 text-sm text-surface-500">
      <Loader2 class="size-4 animate-spin" />
      {{ tw('dashboard.jobs.hiringTeam.loading') }}
    </div>

    <div
      v-else-if="loadError"
      class="rounded-lg border border-danger-200 dark:border-danger-800 bg-danger-50 dark:bg-danger-950 p-4 text-sm text-danger-700 dark:text-danger-400"
    >
      {{ errorMessage(loadError, tw('dashboard.jobs.hiringTeam.errLoad')) }}
    </div>

    <div v-else class="space-y-8">
      <!-- Direct members -->
      <section class="card">
        <div class="flex items-center gap-2 px-5 py-4 border-b border-surface-100 dark:border-surface-800">
          <Users class="size-4 text-surface-400" />
          <h2 class="text-sm font-semibold text-surface-900 dark:text-surface-100">{{ tw('dashboard.jobs.hiringTeam.membersTitle') }}</h2>
          <span class="ml-auto text-xs text-surface-400">{{ members.length }}</span>
        </div>

        <p v-if="!members.length" class="px-5 py-6 text-sm text-surface-500 dark:text-surface-400">
          {{ tw('dashboard.jobs.hiringTeam.empty') }}
        </p>

        <ul v-else class="divide-y divide-surface-100 dark:divide-surface-800">
          <li v-for="m in members" :key="m.id" class="flex items-center gap-3 px-5 py-3">
            <img v-if="m.image" :src="m.image" alt="" class="size-9 rounded-full object-cover flex-shrink-0">
            <span v-else class="flex size-9 flex-shrink-0 items-center justify-center rounded-full bg-surface-200 text-xs font-medium text-surface-700 dark:bg-surface-700 dark:text-surface-200">{{ initials(m) }}</span>

            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span class="truncate text-sm font-medium text-surface-900 dark:text-surface-100">{{ m.name || m.email }}</span>
                <span
                  class="inline-flex items-center rounded-full px-2 py-0.5 text-2xs font-medium ring-1 ring-inset"
                  :class="jobRoleBadgeClasses[m.role]"
                >{{ jobRoleLabel(m.role) }}</span>
                <span
                  v-if="m.pending"
                  class="inline-flex items-center gap-1 rounded-full bg-surface-100 px-2 py-0.5 text-2xs font-medium text-surface-500 ring-1 ring-inset ring-surface-200 dark:bg-surface-800 dark:text-surface-400 dark:ring-surface-700"
                >
                  <Clock class="size-3" />
                  {{ $t('dashboard.jobs.hiringTeam.pending') }}
                </span>
              </div>
              <p v-if="m.name" class="truncate text-xs text-surface-500">{{ m.email }}</p>
            </div>

            <button
              v-if="canManage"
              type="button"
              :disabled="removingId === m.id"
              :title="tw('dashboard.jobs.hiringTeam.remove')"
              class="p-1.5 rounded-md text-surface-400 hover:text-danger-600 hover:bg-danger-50 dark:hover:text-danger-400 dark:hover:bg-danger-950/40 transition-colors disabled:opacity-50"
              @click="onRemove(m.id)"
            >
              <Loader2 v-if="removingId === m.id" class="size-4 animate-spin" />
              <Trash2 v-else class="size-4" />
            </button>
          </li>
        </ul>

        <p v-if="removeError" class="px-5 pb-4 text-xs text-danger-600 dark:text-danger-400 font-medium">{{ removeError }}</p>
      </section>

      <!-- Add form -->
      <section v-if="canManage" class="card p-5">
        <div class="flex items-center gap-2 mb-4">
          <UserPlus class="size-4 text-brand-600 dark:text-brand-400" />
          <h2 class="text-sm font-semibold text-surface-900 dark:text-surface-100">{{ $t('dashboard.jobs.hiringTeam.addTitle') }}</h2>
        </div>

        <div class="grid gap-3 sm:grid-cols-[1fr_auto]">
          <div>
            <label class="block text-xs font-medium text-surface-600 dark:text-surface-400 mb-1">{{ $t('dashboard.jobs.hiringTeam.person') }}</label>
            <MemberPicker
              :exclude-user-ids="memberUserIds"
              :placeholder="$t('dashboard.jobs.hiringTeam.pickerPlaceholder')"
              :disabled="isAdding"
              @select="onSelectMember"
              @invite="onInvite"
            />
          </div>
          <div>
            <label for="hiring-team-role" class="block text-xs font-medium text-surface-600 dark:text-surface-400 mb-1">{{ tw('dashboard.jobs.hiringTeam.role') }}</label>
            <select
              id="hiring-team-role"
              v-model="newRole"
              :disabled="isAdding"
              class="w-full sm:w-48 rounded-lg border border-surface-300 dark:border-surface-700 px-3 py-2 text-sm bg-white dark:bg-surface-800 text-surface-900 dark:text-surface-100 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors disabled:opacity-50"
            >
              <option v-for="opt in jobRoleOptions" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
            </select>
          </div>
        </div>

        <ul class="mt-3 space-y-1 text-xs text-surface-500 dark:text-surface-400">
          <li
            v-for="opt in jobRoleOptions"
            :key="opt.value"
            :class="opt.value === newRole ? 'text-surface-700 dark:text-surface-200' : ''"
          >
            <span class="font-medium">{{ opt.label }}</span> — {{ opt.description }}
          </li>
        </ul>

        <!-- Invite by email: needs an org role before it goes out -->
        <div
          v-if="pendingInvite"
          class="mt-4 rounded-lg border border-brand-200 dark:border-brand-800 bg-brand-50/60 dark:bg-brand-950/40 p-4"
        >
          <div class="flex items-start justify-between gap-3">
            <div>
              <p class="text-sm font-medium text-surface-900 dark:text-surface-100">
                {{ $t('dashboard.jobs.hiringTeam.inviteTitle', { email: pendingInvite.email }) }}
              </p>
              <p class="text-xs text-surface-500 dark:text-surface-400 mt-0.5">{{ $t('dashboard.jobs.hiringTeam.inviteHint') }}</p>
            </div>
            <button
              type="button"
              class="p-1 rounded-md text-surface-400 hover:text-surface-600 dark:hover:text-surface-300 transition-colors"
              :title="$t('dashboard.jobs.hiringTeam.cancel')"
              @click="pendingInvite = null"
            >
              <X class="size-4" />
            </button>
          </div>
          <div class="mt-3 flex flex-col sm:flex-row sm:items-end gap-3">
            <div>
              <label for="hiring-team-org-role" class="block text-xs font-medium text-surface-600 dark:text-surface-400 mb-1">{{ $t('dashboard.jobs.hiringTeam.orgRole') }}</label>
              <select
                id="hiring-team-org-role"
                v-model="pendingInvite.orgRole"
                :disabled="isAdding"
                class="w-full sm:w-48 rounded-lg border border-surface-300 dark:border-surface-700 px-3 py-2 text-sm bg-white dark:bg-surface-800 text-surface-900 dark:text-surface-100 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors disabled:opacity-50"
              >
                <option v-for="opt in orgRoleOptions" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
              </select>
            </div>
            <button
              type="button"
              :disabled="isAdding"
              class="btn btn-primary whitespace-nowrap"
              @click="confirmInvite"
            >
              <Loader2 v-if="isAdding" class="size-4 animate-spin" />
              <UserPlus v-else class="size-4" />
              {{ $t('dashboard.jobs.hiringTeam.sendInvite') }}
            </button>
          </div>
        </div>

        <p v-if="addError" class="mt-3 text-xs text-danger-600 dark:text-danger-400 font-medium">{{ addError }}</p>
      </section>

      <p v-else class="text-xs text-surface-500 dark:text-surface-400">{{ tw('dashboard.jobs.hiringTeam.readOnly') }}</p>

      <!-- Inherited through departments -->
      <section class="card">
        <div class="px-5 py-4 border-b border-surface-100 dark:border-surface-800">
          <h2 class="text-sm font-semibold text-surface-900 dark:text-surface-100">{{ $t('dashboard.jobs.hiringTeam.inheritedTitle') }}</h2>
          <p class="text-xs text-surface-500 dark:text-surface-400 mt-0.5">{{ tw('dashboard.jobs.hiringTeam.inheritedBody') }}</p>
        </div>

        <p v-if="!inherited.length" class="px-5 py-6 text-sm text-surface-500 dark:text-surface-400">
          {{ job?.departmentId ? $t('dashboard.jobs.hiringTeam.inheritedEmpty') : $t('dashboard.jobs.hiringTeam.inheritedNoDepartment') }}
        </p>

        <ul v-else class="divide-y divide-surface-100 dark:divide-surface-800">
          <li v-for="m in inherited" :key="m.id" class="flex items-center gap-3 px-5 py-3">
            <img v-if="m.image" :src="m.image" alt="" class="size-9 rounded-full object-cover flex-shrink-0">
            <span v-else class="flex size-9 flex-shrink-0 items-center justify-center rounded-full bg-surface-200 text-xs font-medium text-surface-700 dark:bg-surface-700 dark:text-surface-200">{{ initials(m) }}</span>
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span class="truncate text-sm font-medium text-surface-900 dark:text-surface-100">{{ m.name || m.email }}</span>
                <span class="inline-flex items-center rounded-full bg-surface-100 px-2 py-0.5 text-2xs font-medium text-surface-600 ring-1 ring-inset ring-surface-200 dark:bg-surface-800 dark:text-surface-300 dark:ring-surface-700">
                  {{ departmentRoleLabel(m.role) }}
                </span>
                <span
                  v-if="m.pending"
                  class="inline-flex items-center gap-1 rounded-full bg-surface-100 px-2 py-0.5 text-2xs font-medium text-surface-500 ring-1 ring-inset ring-surface-200 dark:bg-surface-800 dark:text-surface-400 dark:ring-surface-700"
                >
                  <Clock class="size-3" />
                  {{ $t('dashboard.jobs.hiringTeam.pending') }}
                </span>
              </div>
              <p class="truncate text-xs text-surface-500">
                {{ $t('dashboard.jobs.hiringTeam.viaDepartment', { department: m.departmentName }) }}
              </p>
            </div>
          </li>
        </ul>

        <div class="px-5 py-3 border-t border-surface-100 dark:border-surface-800">
          <NuxtLink
            :to="$localePath('/dashboard/settings/departments')"
            class="inline-flex items-center gap-1.5 text-xs font-medium text-brand-600 hover:text-brand-700 dark:text-brand-400 dark:hover:text-brand-300"
          >
            {{ $t('dashboard.jobs.hiringTeam.manageDepartments') }}
            <ExternalLink class="size-3" />
          </NuxtLink>
        </div>
      </section>
    </div>
  </div>
</template>
