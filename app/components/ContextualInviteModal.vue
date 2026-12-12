<script setup lang="ts">
/**
 * ContextualInviteModal — invite someone to one job, candidate or interview.
 *
 * Opened from the page itself rather than from settings: an invitation
 * attached to a specific thing gets accepted, and the invitee lands on that
 * thing when they do (shared/invite-context.ts). Picking an existing member
 * grants access on the spot; typing an unknown email sends an org invitation
 * whose email names what it is about.
 */
import { Loader2, UserPlus, X, Check, Mail, Users } from 'lucide-vue-next'
import { JOB_ROLES, type JobRole } from '~~/shared/access'
import type { InviteContextType } from '~~/shared/invite-context'
import { ASSIGNABLE_ORG_ROLES, type AssignableOrgRole } from '~~/shared/permissions'
import type { ContextualInviteResult } from '~/composables/useContextualInvite'

const props = withDefaults(defineProps<{
  resourceType: InviteContextType
  resourceId: string
  /** Job title, candidate name or interview title — what the invite is about. */
  label: string
  /** For a candidate: the applications the access can go through. */
  applications?: Array<{ id: string, jobTitle: string }>
}>(), {
  applications: () => [],
})

const emit = defineEmits<{
  close: []
  sent: [result: ContextualInviteResult]
}>()

const { t } = useI18n()
const toast = useToast()
const { track } = useTrack()
const { sendContextualInvite } = useContextualInvite()
const { handlePreviewReadOnlyError } = usePreviewReadOnly()

// ─────────────────────────────────────────────
// Who
// ─────────────────────────────────────────────

type Pending =
  | { kind: 'member', userId: string, name: string | null, email: string }
  | { kind: 'email', email: string }

const pending = ref<Pending | null>(null)

function onSelectMember(m: { userId: string, name: string | null, email: string }) {
  pending.value = { kind: 'member', userId: m.userId, name: m.name, email: m.email }
  error.value = ''
}

function onInvite(email: string) {
  pending.value = { kind: 'email', email }
  error.value = ''
}

// ─────────────────────────────────────────────
// Roles
// ─────────────────────────────────────────────

/** Mirrors server/utils/grants.ts `orgRoleForJobRole`. */
function defaultOrgRoleFor(role: JobRole): AssignableOrgRole {
  switch (role) {
    case 'hiring_manager': return 'hiringManager'
    case 'interviewer': return 'interviewer'
    default: return 'member'
  }
}

const defaultJobRole: JobRole = props.resourceType === 'interview' ? 'interviewer' : 'hiring_manager'
const jobRole = ref<JobRole>(defaultJobRole)
const orgRole = ref<AssignableOrgRole>(defaultOrgRoleFor(defaultJobRole))
const orgRoleTouched = ref(false)

// The org role follows the job role until the inviter picks one by hand.
watch(jobRole, (role) => {
  if (!orgRoleTouched.value) orgRole.value = defaultOrgRoleFor(role)
})

const applicationId = ref<string | undefined>(props.applications[0]?.id)

/** A candidate with no application has no job to attach the access to. */
const hasJob = computed(() => props.resourceType !== 'candidate' || !!applicationId.value)

// Without a job, a scoped org role would open onto nothing.
const orgRoleChoices = computed<readonly AssignableOrgRole[]>(() =>
  hasJob.value ? ASSIGNABLE_ORG_ROLES : ['admin', 'member'],
)
watch(hasJob, (has) => {
  if (!has && !orgRoleChoices.value.includes(orgRole.value)) orgRole.value = 'member'
})

const jobRoleOptions = computed(() => JOB_ROLES.map(role => ({
  value: role,
  label: t(`dashboard.jobs.hiringTeam.roles.${role}`),
  description: t(`dashboard.jobs.hiringTeam.roleDesc.${role}`),
})))

const orgRoleOptions = computed(() => orgRoleChoices.value.map(role => ({
  value: role,
  label: t(`dashboard.jobs.hiringTeam.orgRoles.${role}`),
})))

const note = ref('')
const NOTE_MAX = 500

// ─────────────────────────────────────────────
// Send
// ─────────────────────────────────────────────

const isSending = ref(false)
const error = ref('')
const needsVerification = ref(false)

async function submit() {
  if (!pending.value || isSending.value) return
  isSending.value = true
  error.value = ''
  needsVerification.value = false
  try {
    const result = await sendContextualInvite({
      resourceType: props.resourceType,
      resourceId: props.resourceId,
      applicationId: props.resourceType === 'candidate' ? applicationId.value : undefined,
      userId: pending.value.kind === 'member' ? pending.value.userId : undefined,
      email: pending.value.kind === 'email' ? pending.value.email : undefined,
      jobRole: hasJob.value ? jobRole.value : undefined,
      orgRole: orgRole.value,
      note: pending.value.kind === 'email' && note.value.trim() ? note.value.trim() : undefined,
    })
    track('contextual_invite_sent', { resource_type: props.resourceType, kind: result.kind })
    if (result.kind === 'invited') {
      toast.success(t('dashboard.contextualInvite.sentTitle'), t('dashboard.contextualInvite.sentBody', { email: result.email }))
    } else {
      toast.success(t('dashboard.contextualInvite.grantedTitle'), t('dashboard.contextualInvite.grantedBody', { name: result.name || result.email }))
    }
    emit('sent', result)
  } catch (err: unknown) {
    if (handlePreviewReadOnlyError(err)) return
    const data = (err as { data?: { statusMessage?: string, data?: { code?: string } } })?.data
    if (data?.data?.code === 'EMAIL_VERIFICATION_REQUIRED') {
      needsVerification.value = true
    } else {
      error.value = data?.statusMessage || t('dashboard.contextualInvite.error')
    }
  } finally {
    isSending.value = false
  }
}

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape') emit('close')
}
onMounted(() => document.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => document.removeEventListener('keydown', onKeydown))

const selectClasses = 'w-full rounded-lg border border-surface-300 dark:border-surface-700 px-3 py-2 text-sm bg-white dark:bg-surface-800 text-surface-900 dark:text-surface-100 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors disabled:opacity-50'
</script>

<template>
  <Teleport to="body">
    <div class="fixed inset-0 z-50 flex items-center justify-center">
      <div class="absolute inset-0 bg-black/50" @click="emit('close')" />
      <div
        class="relative bg-white dark:bg-surface-900 rounded-xl shadow-xl w-full max-w-lg mx-4 max-h-[90vh] flex flex-col"
        role="dialog"
        aria-modal="true"
        :aria-label="$t(`dashboard.contextualInvite.title.${resourceType}`, { label })"
      >
        <!-- Header -->
        <div class="flex items-start justify-between gap-3 px-5 py-4 border-b border-surface-200 dark:border-surface-800">
          <div class="flex items-start gap-2.5 min-w-0">
            <Users class="size-5 shrink-0 mt-0.5 text-brand-600 dark:text-brand-400" />
            <div class="min-w-0">
              <h3 class="text-base font-semibold text-surface-900 dark:text-surface-50 leading-snug">
                {{ $t(`dashboard.contextualInvite.title.${resourceType}`, { label }) }}
              </h3>
              <p class="text-xs text-surface-500 dark:text-surface-400 mt-0.5">
                {{ $t(`dashboard.contextualInvite.intro.${resourceType}`) }}
              </p>
            </div>
          </div>
          <button
            type="button"
            class="shrink-0 text-surface-400 hover:text-surface-600 dark:hover:text-surface-200 transition-colors"
            :title="$t('dashboard.contextualInvite.cancel')"
            @click="emit('close')"
          >
            <X class="size-5" />
          </button>
        </div>

        <div class="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          <!-- Who -->
          <div v-if="!pending">
            <label class="block text-xs font-medium text-surface-600 dark:text-surface-400 mb-1">{{ $t('dashboard.contextualInvite.person') }}</label>
            <MemberPicker
              :placeholder="$t('dashboard.contextualInvite.pickerPlaceholder')"
              :disabled="isSending"
              @select="onSelectMember"
              @invite="onInvite"
            />
          </div>

          <template v-else>
            <div class="flex items-center gap-3 rounded-lg border border-surface-200 dark:border-surface-700 bg-surface-50 dark:bg-surface-800/60 px-3 py-2.5">
              <span class="flex size-8 shrink-0 items-center justify-center rounded-full bg-brand-100 text-brand-700 dark:bg-brand-950 dark:text-brand-300">
                <Mail v-if="pending.kind === 'email'" class="size-4" />
                <Check v-else class="size-4" />
              </span>
              <div class="min-w-0 flex-1">
                <p class="truncate text-sm font-medium text-surface-900 dark:text-surface-100">
                  {{ pending.kind === 'member' ? (pending.name || pending.email) : pending.email }}
                </p>
                <p class="text-xs text-surface-500 dark:text-surface-400">
                  {{ pending.kind === 'member'
                    ? $t('dashboard.contextualInvite.memberHint', { name: pending.name || pending.email })
                    : $t('dashboard.contextualInvite.inviteHint') }}
                </p>
              </div>
              <button
                type="button"
                class="shrink-0 text-xs font-medium text-brand-600 hover:text-brand-700 dark:text-brand-400 dark:hover:text-brand-300"
                :disabled="isSending"
                @click="pending = null"
              >
                {{ $t('dashboard.contextualInvite.change') }}
              </button>
            </div>

            <!-- Which application (candidates only) -->
            <div v-if="resourceType === 'candidate' && applications.length > 1">
              <label for="contextual-invite-application" class="block text-xs font-medium text-surface-600 dark:text-surface-400 mb-1">{{ $t('dashboard.contextualInvite.attachTo') }}</label>
              <select id="contextual-invite-application" v-model="applicationId" :disabled="isSending" :class="selectClasses">
                <option v-for="app in applications" :key="app.id" :value="app.id">{{ app.jobTitle }}</option>
              </select>
            </div>

            <!-- Role on the job -->
            <div v-if="hasJob">
              <label for="contextual-invite-job-role" class="block text-xs font-medium text-surface-600 dark:text-surface-400 mb-1">{{ $t('dashboard.contextualInvite.jobRole') }}</label>
              <select id="contextual-invite-job-role" v-model="jobRole" :disabled="isSending" :class="selectClasses">
                <option v-for="opt in jobRoleOptions" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
              </select>
              <p class="mt-1 text-xs text-surface-500 dark:text-surface-400">
                {{ jobRoleOptions.find(o => o.value === jobRole)?.description }}
              </p>
            </div>
            <p v-else class="text-xs text-surface-500 dark:text-surface-400">
              {{ $t('dashboard.contextualInvite.noApplication') }}
            </p>

            <!-- Org role + note: only when an invitation goes out -->
            <template v-if="pending.kind === 'email'">
              <div>
                <label for="contextual-invite-org-role" class="block text-xs font-medium text-surface-600 dark:text-surface-400 mb-1">{{ $t('dashboard.contextualInvite.orgRole') }}</label>
                <select
                  id="contextual-invite-org-role"
                  v-model="orgRole"
                  :disabled="isSending"
                  :class="selectClasses"
                  @change="orgRoleTouched = true"
                >
                  <option v-for="opt in orgRoleOptions" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
                </select>
              </div>
              <div>
                <label for="contextual-invite-note" class="block text-xs font-medium text-surface-600 dark:text-surface-400 mb-1">{{ $t('dashboard.contextualInvite.note') }}</label>
                <textarea
                  id="contextual-invite-note"
                  v-model="note"
                  rows="3"
                  :maxlength="NOTE_MAX"
                  :disabled="isSending"
                  :placeholder="$t('dashboard.contextualInvite.notePlaceholder')"
                  class="w-full rounded-lg border border-surface-300 dark:border-surface-700 px-3 py-2 text-sm bg-white dark:bg-surface-800 text-surface-900 dark:text-surface-100 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors disabled:opacity-50 resize-y"
                />
              </div>
            </template>
          </template>

          <div
            v-if="needsVerification"
            class="rounded-lg border border-warning-200 dark:border-warning-800 bg-warning-50 dark:bg-warning-950/40 p-3 text-sm text-warning-800 dark:text-warning-200"
          >
            {{ $t('dashboard.contextualInvite.verifyFirst') }}
          </div>
          <p v-else-if="error" class="text-sm text-danger-600 dark:text-danger-400 font-medium">{{ error }}</p>
        </div>

        <!-- Footer -->
        <div class="flex items-center justify-end gap-2 px-5 py-3 border-t border-surface-200 dark:border-surface-800">
          <button
            type="button"
            class="rounded-lg px-3 py-2 text-sm font-medium text-surface-600 dark:text-surface-300 hover:bg-surface-100 dark:hover:bg-surface-800 transition-colors"
            :disabled="isSending"
            @click="emit('close')"
          >
            {{ $t('dashboard.contextualInvite.cancel') }}
          </button>
          <button
            type="button"
            :disabled="!pending || isSending"
            class="btn btn-primary"
            @click="submit"
          >
            <Loader2 v-if="isSending" class="size-4 animate-spin" />
            <UserPlus v-else class="size-4" />
            {{ pending?.kind === 'member' ? $t('dashboard.contextualInvite.grant') : $t('dashboard.contextualInvite.send') }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
