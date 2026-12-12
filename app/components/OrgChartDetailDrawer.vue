<script setup lang="ts">
/**
 * The org chart's selection drawer.
 *
 * Slides in from the right when a box is clicked and shows who is in it. For
 * a department it is also the editor: rename, move it under another parent,
 * and add or remove members — the same writes as Settings → Departments, so
 * the chart doubles as the place you shape the organisation from.
 *
 * The backdrop is non-interactive on purpose: the chart stays clickable, so
 * you can walk from box to box without closing the drawer each time.
 */
import { Building2, ExternalLink, Loader2, Mail, Network, Save, Trash2, Users, X } from 'lucide-vue-next'
import { DEPARTMENT_NAME_MAX_LENGTH, DEPARTMENT_ROLES, type DepartmentRole } from '~~/shared/access'
import { ASSIGNABLE_ORG_ROLES, type AssignableOrgRole } from '~~/shared/permissions'
import type { OrgChartNode } from '~~/shared/org-chart'

const { hasPage } = useEdition()

const props = defineProps<{
  node: OrgChartNode
  currentUserId: string | null
}>()

const emit = defineEmits<{
  close: []
  /** A write landed — the page refetches the overview so the chart follows. */
  changed: []
}>()

const { t } = useI18n()
const localePath = useLocalePath()

const { allowed: canManageDepartments } = usePermission({ department: ['update'] })
const { hasFeature } = usePlanFeature()
const canEdit = computed(() => canManageDepartments.value && hasFeature('departments'))

const departmentId = computed(() => props.node.kind === 'department' ? props.node.id : null)

function errorMessageOf(err: unknown): string {
  const fetchErr = err as { data?: { statusMessage?: string }, message?: string }
  return fetchErr?.data?.statusMessage ?? fetchErr?.message ?? t('dashboard.departments.errGeneric')
}

// ─── Rename / move ──────────────────────────────────────────────────

const { departments, updateDepartment } = useDepartments()

/** The department row behind the selected node — carries parentId and path. */
const row = computed(() => departments.value.find(d => d.id === departmentId.value) ?? null)

const nameDraft = ref('')
const parentDraft = ref<string | null>(null)

// Joined into one string so an unrelated refetch of the same values does not
// wipe what is being typed — only a real change reseeds the drafts.
watch(
  () => `${props.node.id}|${row.value?.name ?? props.node.name}|${row.value?.parentId ?? ''}`,
  () => {
    nameDraft.value = row.value?.name ?? props.node.name
    parentDraft.value = row.value?.parentId ?? null
  },
  { immediate: true },
)

const dirty = computed(() =>
  !!row.value
  && (nameDraft.value.trim() !== row.value.name || parentDraft.value !== row.value.parentId))

/** Where this department may move: anywhere except itself and its own subtree. */
const moveTargets = computed(() => {
  const current = row.value
  if (!current) return []
  return departments.value
    .filter(d => !d.path.startsWith(current.path))
    .map(d => ({ id: d.id, label: `${'— '.repeat(d.path.split('/').filter(Boolean).length - 1)}${d.name}` }))
})

const detailsError = ref('')
const detailsBusy = ref(false)

async function saveDetails() {
  const current = row.value
  const name = nameDraft.value.trim()
  if (!current || !canEdit.value || detailsBusy.value || !dirty.value || !name) return
  detailsBusy.value = true
  detailsError.value = ''
  try {
    await updateDepartment(current.id, { name, parentId: parentDraft.value })
    emit('changed')
  }
  catch (err) {
    detailsError.value = errorMessageOf(err)
  }
  finally {
    detailsBusy.value = false
  }
}

// ─── Members ────────────────────────────────────────────────────────

const { members, isLoading: membersLoading, addMember, removeMember } = useDepartmentMembers(departmentId)

const membersError = ref('')
const membersBusy = ref(false)

async function runMembers(action: () => Promise<unknown>): Promise<boolean> {
  if (membersBusy.value) return false
  membersBusy.value = true
  membersError.value = ''
  try {
    await action()
    emit('changed')
    return true
  }
  catch (err) {
    membersError.value = errorMessageOf(err)
    return false
  }
  finally {
    membersBusy.value = false
  }
}

const newRole = ref<DepartmentRole>('recruiter')

/** Org role an invitee gets, mirroring the server default per department role. */
function defaultOrgRole(role: DepartmentRole): AssignableOrgRole {
  switch (role) {
    case 'head': return 'hiringManager'
    case 'recruiter': return 'member'
    case 'viewer': return 'interviewer'
  }
}

const pendingInvite = ref<{ email: string, orgRole: AssignableOrgRole } | null>(null)

const excludedUserIds = computed(() => members.value.map(m => m.userId).filter((id): id is string => !!id))

async function onPickMember(member: { userId: string }) {
  if (!canEdit.value) return
  pendingInvite.value = null
  await runMembers(() => addMember({ userId: member.userId, role: newRole.value }))
}

function onPickInvite(email: string) {
  if (!canEdit.value) return
  pendingInvite.value = { email, orgRole: defaultOrgRole(newRole.value) }
}

watch(newRole, (role) => {
  if (pendingInvite.value) pendingInvite.value.orgRole = defaultOrgRole(role)
})

async function submitInvite() {
  const invite = pendingInvite.value
  if (!invite || !canEdit.value) return
  const ok = await runMembers(() => addMember({ email: invite.email, role: newRole.value, orgRole: invite.orgRole }))
  if (ok) pendingInvite.value = null
}

const confirmRemoveId = ref<string | null>(null)

async function submitRemove(memberId: string) {
  if (!canEdit.value) return
  const ok = await runMembers(() => removeMember(memberId))
  if (ok) confirmRemoveId.value = null
}

// A different box was clicked — drop the half-finished forms.
watch(() => props.node.id, () => {
  pendingInvite.value = null
  confirmRemoveId.value = null
  membersError.value = ''
  detailsError.value = ''
})

// ─── Display helpers ────────────────────────────────────────────────

const roleBadgeClass: Record<DepartmentRole, string> = {
  head: 'bg-brand-50 dark:bg-brand-950/40 text-brand-700 dark:text-brand-300 border-brand-200 dark:border-brand-800',
  recruiter: 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800',
  viewer: 'bg-surface-100 dark:bg-surface-800 text-surface-600 dark:text-surface-300 border-surface-200 dark:border-surface-700',
}

function initials(name: string | null, email: string): string {
  const source = name?.trim() || email
  return source.split(/[\s@.]+/).filter(Boolean).slice(0, 2).map(p => p[0]!.toUpperCase()).join('')
}

const kindIcon = computed(() => props.node.kind === 'org' ? Building2 : props.node.kind === 'department' ? Network : Users)

const inputClass = 'w-full rounded-md border border-surface-300 dark:border-surface-600 bg-white dark:bg-surface-900 px-2.5 py-1.5 text-sm text-surface-800 dark:text-surface-200 focus:outline-none focus:ring-2 focus:ring-brand-500/40 disabled:opacity-50'
const primaryButtonClass = 'inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-brand-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed'
const secondaryButtonClass = 'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium text-surface-600 dark:text-surface-300 hover:bg-surface-100 dark:hover:bg-surface-800 transition-colors disabled:opacity-50'
const errorBoxClass = 'rounded-lg border border-danger-200 dark:border-danger-900 bg-danger-50 dark:bg-danger-950/40 px-3 py-2 text-sm text-danger-700 dark:text-danger-300'

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape') emit('close')
}

onMounted(() => document.addEventListener('keydown', onKeydown))
onUnmounted(() => document.removeEventListener('keydown', onKeydown))
</script>

<template>
  <Teleport to="body">
    <!-- Backdrop — dimmed but click-through, so the chart behind stays usable -->
    <Transition
      enter-active-class="transition-opacity duration-200"
      leave-active-class="transition-opacity duration-150"
      enter-from-class="opacity-0"
      leave-to-class="opacity-0"
    >
      <div class="fixed inset-0 z-[55] bg-surface-900/20 pointer-events-none" />
    </Transition>

    <Transition
      enter-active-class="transition-transform duration-300 ease-out"
      leave-active-class="transition-transform duration-200 ease-in"
      enter-from-class="translate-x-full"
      leave-to-class="translate-x-full"
    >
      <aside
        class="fixed inset-y-0 right-0 z-[60] flex w-full max-w-md flex-col border-l border-surface-200 dark:border-surface-800 bg-white dark:bg-surface-900 shadow-2xl"
        role="dialog"
        :aria-label="$t('dashboard.organization.chart.drawerAria')"
      >
        <!-- Header -->
        <header class="flex items-start justify-between gap-3 border-b border-surface-200 dark:border-surface-800 px-5 py-4">
          <div class="min-w-0">
            <div class="flex items-center gap-1.5 text-xs font-medium text-surface-500 dark:text-surface-400">
              <component :is="kindIcon" class="size-3.5" />
              <template v-if="node.kind === 'org'">{{ $t('dashboard.organization.chart.kind.org') }}</template>
              <template v-else-if="node.kind === 'department'">{{ $t('dashboard.organization.chart.kind.department') }}</template>
              <template v-else>{{ $t('dashboard.organization.chart.kind.group') }}</template>
            </div>
            <h2 class="mt-0.5 truncate text-base font-semibold text-surface-900 dark:text-surface-100">{{ node.name }}</h2>
            <p v-if="node.kind === 'department'" class="text-xs text-surface-500 dark:text-surface-400">
              {{ $t('dashboard.organization.chart.openRoles', { count: node.openJobCount }, node.openJobCount) }}
            </p>
          </div>
          <button
            type="button"
            class="shrink-0 rounded-lg p-1.5 text-surface-500 hover:bg-surface-100 dark:hover:bg-surface-800 hover:text-surface-700 dark:hover:text-surface-200 transition-colors"
            :aria-label="$t('dashboard.organization.chart.closeDrawer')"
            @click="emit('close')"
          >
            <X class="size-4" />
          </button>
        </header>

        <div class="flex-1 overflow-y-auto px-5 py-4 space-y-6">
          <!-- ─── Department details ─── -->
          <section v-if="node.kind === 'department'" class="space-y-3">
            <h3 class="text-xs font-semibold uppercase tracking-wider text-surface-400 dark:text-surface-500">
              {{ $t('dashboard.organization.chart.detailsTitle') }}
            </h3>

            <div>
              <label :for="`dept-name-${node.id}`" class="mb-1 block text-xs font-medium text-surface-500 dark:text-surface-400">
                {{ $t('dashboard.organization.chart.nameLabel') }}
              </label>
              <input
                :id="`dept-name-${node.id}`"
                v-model="nameDraft"
                type="text"
                :class="inputClass"
                :maxlength="DEPARTMENT_NAME_MAX_LENGTH"
                :disabled="!canEdit || detailsBusy"
                @keyup.enter="saveDetails"
              >
            </div>

            <div>
              <label :for="`dept-parent-${node.id}`" class="mb-1 block text-xs font-medium text-surface-500 dark:text-surface-400">
                {{ $t('dashboard.departments.tree.moveTo') }}
              </label>
              <select
                :id="`dept-parent-${node.id}`"
                v-model="parentDraft"
                :class="inputClass"
                :disabled="!canEdit || detailsBusy"
              >
                <option :value="null">{{ $t('dashboard.departments.tree.topLevel') }}</option>
                <option v-for="target in moveTargets" :key="target.id" :value="target.id">
                  {{ target.label }}
                </option>
              </select>
            </div>

            <p v-if="detailsError" :class="errorBoxClass">{{ detailsError }}</p>

            <div v-if="canEdit" class="flex items-center gap-2">
              <button
                type="button"
                :class="primaryButtonClass"
                :disabled="!dirty || detailsBusy || !nameDraft.trim()"
                @click="saveDetails"
              >
                <Loader2 v-if="detailsBusy" class="size-4 animate-spin" />
                <Save v-else class="size-4" />
                {{ $t('dashboard.departments.tree.save') }}
              </button>
              <NuxtLink
                v-if="hasPage('/dashboard/settings/departments')"
                :to="localePath('/dashboard/settings/departments')"
                :class="secondaryButtonClass"
                class="no-underline"
              >
                {{ $t('dashboard.organization.chart.manageDepartments') }}
                <ExternalLink class="size-3.5" />
              </NuxtLink>
            </div>
            <p v-else class="text-xs text-surface-400 dark:text-surface-500">
              {{ $t('dashboard.departments.tree.readOnly') }}
            </p>
          </section>

          <!-- ─── People ─── -->
          <section class="space-y-3">
            <div class="flex items-center justify-between gap-2">
              <h3 class="text-xs font-semibold uppercase tracking-wider text-surface-400 dark:text-surface-500">
                {{ $t('dashboard.organization.chart.peopleTitle') }}
              </h3>
              <NuxtLink
                v-if="node.kind === 'department' && node.openJobCount > 0"
                :to="localePath('/dashboard/jobs')"
                class="inline-flex items-center gap-1 text-xs font-medium text-brand-600 dark:text-brand-400 no-underline hover:underline"
              >
                {{ $t('dashboard.organization.chart.viewRoles') }}
                <ExternalLink class="size-3" />
              </NuxtLink>
            </div>

            <div v-if="node.kind === 'department' && membersLoading" class="flex items-center gap-2 text-sm text-surface-400">
              <Loader2 class="size-4 animate-spin" />
            </div>

            <!-- A department's people come from the members endpoint, so a
                 removal shows immediately without waiting for the overview. -->
            <ul v-else-if="node.kind === 'department'" class="space-y-2">
              <li
                v-for="m in members"
                :key="m.id"
                class="flex items-center gap-2.5 rounded-lg border border-surface-200 dark:border-surface-800 px-3 py-2"
              >
                <span class="inline-flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-surface-200 dark:bg-surface-700 text-2xs font-semibold text-surface-700 dark:text-surface-200" :class="m.pending && 'opacity-60'">
                  <img v-if="m.image" :src="m.image" :alt="m.name ?? m.email" class="size-full object-cover">
                  <template v-else>{{ initials(m.name, m.email) }}</template>
                </span>
                <div class="min-w-0 flex-1">
                  <div class="truncate text-sm font-medium text-surface-900 dark:text-surface-100">
                    {{ m.name ?? m.email }}
                    <span v-if="m.userId === currentUserId" class="ml-1 text-xs font-normal text-brand-600 dark:text-brand-400">
                      {{ $t('dashboard.organization.chart.you') }}
                    </span>
                  </div>
                  <div class="truncate text-xs text-surface-500 dark:text-surface-400">
                    <template v-if="m.pending">{{ $t('dashboard.organization.chart.pending') }}</template>
                    <template v-else>{{ m.email }}</template>
                  </div>
                </div>
                <span
                  class="shrink-0 rounded-full border px-2 py-0.5 text-2xs"
                  :class="roleBadgeClass[m.role]"
                >
                  {{ $t(`dashboard.departments.members.role.${m.role}`) }}
                </span>
                <template v-if="canEdit">
                  <template v-if="confirmRemoveId === m.id">
                    <button
                      type="button"
                      class="shrink-0 rounded px-2 py-1 text-xs font-medium text-danger-600 dark:text-danger-400 bg-danger-50 dark:bg-danger-950/40 hover:bg-danger-100 dark:hover:bg-danger-950/60 transition-colors disabled:opacity-50"
                      :disabled="membersBusy"
                      @click="submitRemove(m.id)"
                    >
                      <Loader2 v-if="membersBusy" class="size-3 animate-spin" />
                      <span v-else>{{ $t('dashboard.departments.members.confirmRemove') }}</span>
                    </button>
                    <button
                      type="button"
                      class="shrink-0 rounded px-2 py-1 text-xs font-medium text-surface-500 hover:bg-surface-100 dark:hover:bg-surface-800 transition-colors"
                      @click="confirmRemoveId = null"
                    >
                      {{ $t('dashboard.departments.members.cancel') }}
                    </button>
                  </template>
                  <button
                    v-else
                    type="button"
                    class="shrink-0 rounded p-1.5 text-surface-400 hover:text-danger-500 hover:bg-surface-100 dark:hover:bg-surface-800 transition-colors disabled:opacity-40"
                    :title="$t('dashboard.departments.members.remove')"
                    :disabled="membersBusy"
                    @click="confirmRemoveId = m.id"
                  >
                    <Trash2 class="size-4" />
                  </button>
                </template>
              </li>
              <li v-if="!members.length" class="text-sm text-surface-400 dark:text-surface-500">
                {{ $t('dashboard.departments.members.empty') }}
              </li>
            </ul>

            <!-- The org root and the role groups are read-only. -->
            <ul v-else-if="node.people.length" class="space-y-2">
              <li v-for="person in node.people" :key="person.key" class="flex items-center gap-2.5">
                <span class="inline-flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-surface-200 dark:bg-surface-700 text-2xs font-semibold text-surface-700 dark:text-surface-200">
                  <img v-if="person.image" :src="person.image" :alt="person.name" class="size-full object-cover">
                  <template v-else>{{ initials(person.name, person.email) }}</template>
                </span>
                <div class="min-w-0 flex-1">
                  <div class="truncate text-sm font-medium text-surface-900 dark:text-surface-100">
                    {{ person.name }}
                    <span v-if="person.userId === currentUserId" class="ml-1 text-xs font-normal text-brand-600 dark:text-brand-400">
                      {{ $t('dashboard.organization.chart.you') }}
                    </span>
                  </div>
                  <div class="truncate text-xs text-surface-500 dark:text-surface-400">
                    {{ person.title || person.email }}
                  </div>
                </div>
              </li>
            </ul>
            <p v-else class="text-sm text-surface-400 dark:text-surface-500">
              {{ $t('dashboard.organization.chart.nobodyYet') }}
            </p>

            <p v-if="membersError" :class="errorBoxClass">{{ membersError }}</p>
          </section>

          <!-- ─── Add a member ─── -->
          <section
            v-if="node.kind === 'department' && canEdit"
            class="rounded-xl border border-brand-200 dark:border-brand-900 bg-brand-50/40 dark:bg-brand-950/20 p-4 space-y-3"
          >
            <h3 class="text-sm font-semibold text-surface-900 dark:text-surface-100">
              {{ $t('dashboard.departments.members.addTitle') }}
            </h3>

            <div>
              <label class="mb-1 block text-xs font-medium text-surface-500 dark:text-surface-400">
                {{ $t('dashboard.departments.members.person') }}
              </label>
              <MemberPicker
                :exclude-user-ids="excludedUserIds"
                :placeholder="$t('dashboard.departments.members.pickerPlaceholder')"
                :disabled="membersBusy"
                @select="onPickMember"
                @invite="onPickInvite"
              />
            </div>

            <div>
              <label :for="`dept-role-${node.id}`" class="mb-1 block text-xs font-medium text-surface-500 dark:text-surface-400">
                {{ $t('dashboard.departments.members.roleLabel') }}
              </label>
              <select :id="`dept-role-${node.id}`" v-model="newRole" :class="inputClass" :disabled="membersBusy">
                <option v-for="role in DEPARTMENT_ROLES" :key="role" :value="role">
                  {{ $t(`dashboard.departments.members.role.${role}`) }}
                </option>
              </select>
              <p class="mt-1 text-xs text-surface-500 dark:text-surface-400">
                {{ $t(`dashboard.departments.members.roleHelp.${newRole}`) }}
              </p>
            </div>

            <!-- Invite by email: confirm with an org role -->
            <div
              v-if="pendingInvite"
              class="rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 p-3 space-y-3"
            >
              <p class="text-sm text-surface-800 dark:text-surface-200">
                <Mail class="mr-1 -mt-0.5 inline size-4 text-surface-400" />
                {{ $t('dashboard.departments.members.inviteTitle', { email: pendingInvite.email, role: $t(`dashboard.departments.members.role.${newRole}`) }) }}
              </p>
              <div>
                <label class="mb-1 block text-xs font-medium text-surface-500 dark:text-surface-400">
                  {{ $t('dashboard.departments.members.orgRole') }}
                </label>
                <select v-model="pendingInvite.orgRole" :class="inputClass" :disabled="membersBusy">
                  <option v-for="role in ASSIGNABLE_ORG_ROLES" :key="role" :value="role">
                    {{ $t(`dashboard.departments.members.orgRoles.${role}`) }}
                  </option>
                </select>
                <p class="mt-1 text-xs text-surface-400">{{ $t('dashboard.departments.members.orgRoleHelp') }}</p>
              </div>
              <div class="flex items-center gap-1.5">
                <button type="button" :class="primaryButtonClass" :disabled="membersBusy" @click="submitInvite">
                  <Loader2 v-if="membersBusy" class="size-4 animate-spin" />
                  <Mail v-else class="size-4" />
                  {{ $t('dashboard.departments.members.sendInvite') }}
                </button>
                <button type="button" :class="secondaryButtonClass" @click="pendingInvite = null">
                  {{ $t('dashboard.departments.members.cancel') }}
                </button>
              </div>
            </div>
          </section>

          <!-- ─── Org root: point at the places that own these people ─── -->
          <NuxtLink
            v-if="node.kind !== 'department'"
            :to="localePath('/dashboard/settings/members')"
            :class="secondaryButtonClass"
            class="no-underline"
          >
            <Users class="size-4" />
            {{ $t('dashboard.organization.chart.manageMembers') }}
          </NuxtLink>
        </div>
      </aside>
    </Transition>
  </Teleport>
</template>
