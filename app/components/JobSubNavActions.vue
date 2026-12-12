<script setup lang="ts">
import { UserPlus, Pencil, Trash2, MoreHorizontal, Brain, Settings2, Columns3, Copy, Users } from 'lucide-vue-next'
import { JOB_STATUS_TRANSITIONS } from '~~/shared/status-transitions'

const { t } = useI18n()
const { tw } = useAwardTerms()

const props = defineProps<{
  jobId: string
}>()

const toast = useToast()
const { track } = useTrack()
const localePath = useLocalePath()
const { handlePreviewReadOnlyError } = usePreviewReadOnly()

const { job, updateJob, deleteJob, refresh: refreshJob } = useJob(props.jobId)

// ─────────────────────────────────────────────
// Invite a colleague to this role
// ─────────────────────────────────────────────
// On the job itself, not in settings: an invitation attached to a specific
// role gets accepted, and the invitee lands here (shared/invite-context.ts).

const { allowed: canInvite } = usePermission({ invitation: ['create'] })
const showInviteModal = ref(false)

// ─────────────────────────────────────────────
// Job status transitions
// ─────────────────────────────────────────────

const jobTransitionLabels = computed<Record<string, string>>(() => ({
  draft: t('dashboard.jobSubNav.revertToDraft'),
  open: t('dashboard.jobSubNav.publish'),
  closed: t('dashboard.jobSubNav.close'),
  archived: t('dashboard.jobSubNav.archive'),
}))

const jobTransitionClasses: Record<string, string> = {
  open: 'bg-success-600 text-white hover:bg-success-700',
  closed: 'bg-warning-600 text-white hover:bg-warning-700',
  draft: 'border border-surface-300 dark:border-surface-600 text-surface-600 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-800',
  archived: 'border border-surface-300 dark:border-surface-600 text-surface-600 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-800',
}

const allowedJobTransitions = computed(() => {
  if (!job.value) return []
  return JOB_STATUS_TRANSITIONS[job.value.status] ?? []
})

const primaryJobTransition = computed(() => allowedJobTransitions.value[0] ?? null)
const secondaryJobTransitions = computed(() => allowedJobTransitions.value.slice(1))

const isJobTransitioning = ref(false)
const pendingCloseTransition = ref<string | null>(null)

// Publishing can be refused by a plan cap. That is not an error the recruiter
// can fix in the form, so it gets the same book-a-demo modal the create wizard
// shows instead of a red toast with nowhere to go.
const showLimitUpsell = ref(false)
const limitUpsellMax = ref(1)

// Closing pulls the role off the public board and starts rejecting new
// applications, so make it a deliberate choice rather than a stray click.
function requestJobTransition(newStatus: string) {
  if (newStatus === 'closed') {
    pendingCloseTransition.value = newStatus
    return
  }
  handleJobTransition(newStatus)
}

async function confirmCloseTransition() {
  const newStatus = pendingCloseTransition.value
  if (!newStatus) return
  await handleJobTransition(newStatus)
  pendingCloseTransition.value = null
}

async function handleJobTransition(newStatus: string) {
  isJobTransitioning.value = true
  try {
    const fromStatus = job.value?.status
    await updateJob({ status: newStatus as any })
    track('job_status_changed', { job_id: props.jobId, from_status: fromStatus, to_status: newStatus })
    await refreshJob()
  } catch (err: any) {
    if (handlePreviewReadOnlyError(err)) return
    // Opening this role would pass a plan cap — offer the demo rather than a
    // dead-end toast. The role stays a draft, so nothing is lost by declining.
    if (err.data?.data?.code === 'ACTIVE_ROLE_LIMIT') {
      limitUpsellMax.value = err.data.data.limit ?? 1
      showLimitUpsell.value = true
      track('job_limit_upsell_shown', { job_id: props.jobId })
      return
    }
    // The publish guard blocks roles the job boards would reject. It names the
    // field at fault, so point at the form that fixes it instead of dead-ending.
    if (err.data?.data?.field) {
      toast.add({
        type: 'warning',
        title: t('dashboard.jobSubNav.notReadyToPublish'),
        message: err.data.statusMessage,
        link: { label: tw('dashboard.jobSubNav.openJobSettings'), href: localePath(`/dashboard/jobs/${props.jobId}/settings`) },
        duration: 10000,
      })
      return
    }
    toast.error(t('dashboard.jobSubNav.errStatus'), { message: err.data?.statusMessage, statusCode: err.data?.statusCode })
  } finally {
    isJobTransitioning.value = false
  }
}

// ─────────────────────────────────────────────
// Delete
// ─────────────────────────────────────────────

const isDeleting = ref(false)
const showDeleteConfirm = ref(false)

async function handleDelete() {
  isDeleting.value = true
  try {
    track('job_deleted', { job_id: props.jobId })
    await deleteJob()
  } catch (err: any) {
    if (handlePreviewReadOnlyError(err)) return
    toast.error(tw('dashboard.jobSubNav.errDelete'), { message: err.data?.statusMessage, statusCode: err.data?.statusCode })
    isDeleting.value = false
    showDeleteConfirm.value = false
  }
}

// ─────────────────────────────────────────────
// Duplicate
// ─────────────────────────────────────────────

const isDuplicating = ref(false)

/**
 * A new draft with this role's details, form, scoring and rules. Lands on the
 * copy's settings page: the deadline and start date are deliberately not
 * copied, and that is where they get set before the copy is published.
 */
async function duplicateJob() {
  if (isDuplicating.value) return
  isDuplicating.value = true
  showMoreMenu.value = false
  try {
    const copy = await $fetch(`/api/jobs/${props.jobId}/duplicate`, { method: 'POST' })
    track('job_duplicated', { job_id: props.jobId, new_job_id: copy.id, dropped_rules: copy.droppedRules })
    await refreshNuxtData('jobs')
    toast.success(
      tw('dashboard.jobSubNav.jobDuplicated'),
      copy.droppedRules > 0
        ? t('dashboard.jobSubNav.duplicatedDroppedRules', copy.droppedRules)
        : t('dashboard.jobSubNav.duplicatedBody'),
    )
    await navigateTo(localePath(`/dashboard/jobs/${copy.id}/settings`))
  } catch (err: any) {
    if (handlePreviewReadOnlyError(err)) return
    toast.error(tw('dashboard.jobSubNav.errDuplicate'), { message: err.data?.statusMessage, statusCode: err.data?.statusCode })
  } finally {
    isDuplicating.value = false
  }
}

// ─────────────────────────────────────────────
// Add candidate modal
// ─────────────────────────────────────────────

const showApplyModal = ref(false)

function handleCandidateApplied() {
  showApplyModal.value = false
  refreshNuxtData(`pipeline-apps-${props.jobId}`)
}

// ─────────────────────────────────────────────
// Bulk AI scoring
// ─────────────────────────────────────────────

const { aiFeature } = useAiFeatures()
const isScoringAll = ref(false)
const scoringProgress = ref({ done: 0, total: 0 })

async function scoreAllCandidates() {
  isScoringAll.value = true
  scoringProgress.value = { done: 0, total: 0 }
  showMoreMenu.value = false
  try {
    const { applicationIds } = await $fetch(`/api/jobs/${props.jobId}/analyze-all`, {
      method: 'POST',
    })
    scoringProgress.value.total = applicationIds.length
    track('bulk_scoring_started', { job_id: props.jobId, candidate_count: applicationIds.length })
    if (applicationIds.length === 0) {
      toast.info(tw('dashboard.jobSubNav.allScored'), tw('dashboard.jobSubNav.allScoredBody'))
      return
    }

    let failed = 0
    for (const appId of applicationIds) {
      try {
        await $fetch(`/api/applications/${appId}/analyze`, {
          method: 'POST',
        })
      } catch {
        failed++
      }
      scoringProgress.value.done++
    }
    await refreshNuxtData(`pipeline-apps-${props.jobId}`)
    if (failed === 0) {
      toast.success(t('dashboard.jobSubNav.scoringComplete'), tw('dashboard.jobSubNav.scoringCompleteBody', applicationIds.length))
    } else {
      toast.warning(t('dashboard.jobSubNav.scoringPartial'), tw('dashboard.jobSubNav.scoringPartialBody', { scored: applicationIds.length - failed, failed }))
    }
  } catch (err: any) {
    const statusMessage = err?.data?.statusMessage ?? ''
    if (statusMessage.includes('AI provider not configured') || statusMessage.includes('No scoring criteria')) {
      toast.add({
        type: 'warning',
        title: tw('dashboard.jobSubNav.cannotScore'),
        message: statusMessage,
        link: statusMessage.includes('AI provider')
          ? { label: t('dashboard.jobSubNav.goToAiSettings'), href: '/dashboard/settings/ai' }
          : undefined,
        duration: 8000,
      })
    } else {
      toast.error(t('dashboard.jobSubNav.scoringFailed'), { message: statusMessage || t('dashboard.jobSubNav.unexpectedError'), statusCode: err?.data?.statusCode })
    }
  } finally {
    isScoringAll.value = false
  }
}

// ─────────────────────────────────────────────
// More menu
// ─────────────────────────────────────────────

const showMoreMenu = ref(false)
const moreMenuRef = ref<HTMLElement | null>(null)
const moreMenuPos = ref({ top: 0, right: 0 })

function openMoreMenu() {
  if (moreMenuRef.value) {
    const rect = moreMenuRef.value.getBoundingClientRect()
    moreMenuPos.value = {
      top: rect.bottom + 6,
      right: window.innerWidth - rect.right,
    }
  }
  showMoreMenu.value = !showMoreMenu.value
}

function handleClickOutside(event: MouseEvent) {
  if (moreMenuRef.value && !moreMenuRef.value.contains(event.target as Node)) {
    showMoreMenu.value = false
  }
}

watch(showMoreMenu, (val) => {
  if (val) {
    setTimeout(() => document.addEventListener('click', handleClickOutside), 0)
  } else {
    document.removeEventListener('click', handleClickOutside)
  }
})

onBeforeUnmount(() => {
  document.removeEventListener('click', handleClickOutside)
})

// ─────────────────────────────────────────────
// Property schema editor (per-job)
// ─────────────────────────────────────────────

const showPropertyEditor = ref(false)
const propertyEditorScope = ref<'org' | 'job'>('job')
function openPropertyEditor(scope: 'org' | 'job') {
  propertyEditorScope.value = scope
  showPropertyEditor.value = true
  showMoreMenu.value = false
}
</script>

<template>
  <!-- Quick actions teleported to sub-nav bar -->
  <Teleport to="#job-sub-nav-actions">
    <div class="flex items-center gap-2">
      <!-- Add Candidate -->
      <button
        class="hidden sm:inline-flex items-center gap-1.5 rounded-md border border-surface-200 dark:border-surface-700/80 px-2.5 py-1 text-2xs font-medium text-surface-600 dark:text-surface-300 hover:bg-white hover:border-surface-300 dark:hover:bg-surface-800 dark:hover:border-surface-600 transition-all duration-150"
        @click="showApplyModal = true"
      >
        <UserPlus class="size-3" />
        {{ tw('dashboard.jobSubNav.addCandidate') }}
      </button>

      <!-- Invite a colleague to this role -->
      <button
        v-if="canInvite"
        class="hidden sm:inline-flex items-center gap-1.5 rounded-md border border-surface-200 dark:border-surface-700/80 px-2.5 py-1 text-2xs font-medium text-surface-600 dark:text-surface-300 hover:bg-white hover:border-surface-300 dark:hover:bg-surface-800 dark:hover:border-surface-600 transition-all duration-150"
        @click="showInviteModal = true"
      >
        <Users class="size-3" />
        {{ $t('dashboard.jobSubNav.inviteColleague') }}
      </button>

      <!-- Primary job action (e.g., Publish) -->
      <button
        v-if="primaryJobTransition"
        :disabled="isJobTransitioning"
        class="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-2xs font-semibold transition-all duration-150 disabled:opacity-50"
        :class="jobTransitionClasses[primaryJobTransition] ?? 'border border-surface-300 text-surface-600 hover:bg-surface-50'"
        @click="requestJobTransition(primaryJobTransition)"
      >
        {{ jobTransitionLabels[primaryJobTransition] ?? primaryJobTransition }}
      </button>

      <!-- More menu -->
      <div ref="moreMenuRef">
        <button
          class="inline-flex items-center justify-center rounded-md border border-surface-200 dark:border-surface-700/80 p-1 text-surface-500 hover:bg-white hover:text-surface-700 dark:hover:bg-surface-800 dark:hover:text-surface-300 transition-all duration-150"
          @click="openMoreMenu"
        >
          <MoreHorizontal class="size-3.5" />
        </button>

        <Teleport to="body">
          <Transition
            enter-active-class="transition duration-150 ease-out"
            enter-from-class="opacity-0 scale-95 -translate-y-1"
            enter-to-class="opacity-100 scale-100 translate-y-0"
            leave-active-class="transition duration-100 ease-in"
            leave-from-class="opacity-100 scale-100 translate-y-0"
            leave-to-class="opacity-0 scale-95 -translate-y-1"
          >
            <div
              v-if="showMoreMenu"
              :style="{ position: 'fixed', top: moreMenuPos.top + 'px', right: moreMenuPos.right + 'px' }"
              class="z-[200] w-64 rounded-xl border border-surface-200 dark:border-surface-700/80 bg-white dark:bg-surface-900 shadow-xl shadow-surface-900/5 dark:shadow-black/20 py-1.5 origin-top-right"
            >
              <NuxtLink
                :to="localePath(`/dashboard/jobs/${jobId}/settings`)"
                class="flex w-full items-center gap-2.5 px-3.5 py-2 text-sm text-surface-700 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-800/80 transition-colors"
                @click="showMoreMenu = false"
              >
                <Pencil class="size-3.5 shrink-0 text-surface-400" />
                {{ tw('dashboard.jobSubNav.editJob') }}
              </NuxtLink>
              <button
                :disabled="isDuplicating"
                class="flex w-full items-center gap-2.5 px-3.5 py-2 text-sm text-surface-700 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-800/80 transition-colors disabled:opacity-50"
                @click="duplicateJob"
              >
                <Copy class="size-3.5 shrink-0 text-surface-400" />
                {{ isDuplicating ? $t('dashboard.actions.duplicating') : tw('dashboard.jobSubNav.duplicateJob') }}
              </button>
              <button
                class="flex w-full items-center gap-2.5 px-3.5 py-2 text-sm text-surface-700 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-800/80 transition-colors sm:hidden"
                @click="showApplyModal = true; showMoreMenu = false"
              >
                <UserPlus class="size-3.5 shrink-0 text-surface-400" />
                {{ tw('dashboard.jobSubNav.addCandidate') }}
              </button>
              <button
                v-if="canInvite"
                class="flex w-full items-center gap-2.5 px-3.5 py-2 text-sm text-surface-700 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-800/80 transition-colors sm:hidden"
                @click="showInviteModal = true; showMoreMenu = false"
              >
                <Users class="size-3.5 shrink-0 text-surface-400" />
                {{ $t('dashboard.jobSubNav.inviteColleague') }}
              </button>
              <div class="border-t border-surface-100 dark:border-surface-800 my-1.5 mx-2" />
              <button
                v-if="aiFeature('applicationScoring')"
                :disabled="isScoringAll"
                class="flex w-full items-center gap-2.5 px-3.5 py-2 text-sm text-surface-700 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-800/80 transition-colors disabled:opacity-50"
                @click="scoreAllCandidates()"
              >
                <Brain class="size-3.5 shrink-0 text-surface-400" />
                {{ isScoringAll ? `Scoring ${scoringProgress.done}/${scoringProgress.total}…` : tw('dashboard.jobSubNav.scoreAll') }}
              </button>
              <NuxtLink
                :to="localePath(`/dashboard/jobs/${jobId}/pipeline`)"
                class="flex w-full cursor-pointer items-center gap-2.5 px-3.5 py-2 text-sm text-surface-700 dark:text-surface-300 no-underline hover:bg-surface-50 dark:hover:bg-surface-800/80 transition-colors"
              >
                <Columns3 class="size-3.5 shrink-0 text-surface-400" />
                {{ $t('dashboard.jobSubNav.pipelineStages') }}
              </NuxtLink>
              <button
                class="flex w-full items-center gap-2.5 px-3.5 py-2 text-sm text-surface-700 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-800/80 transition-colors"
                @click="openPropertyEditor('job')"
              >
                <Settings2 class="size-3.5 shrink-0 text-surface-400" />
                {{ tw('dashboard.jobSubNav.jobProperties') }}
              </button>
              <button
                class="flex w-full items-center gap-2.5 px-3.5 py-2 text-sm text-surface-700 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-800/80 transition-colors"
                @click="openPropertyEditor('org')"
              >
                <Settings2 class="size-3.5 shrink-0 text-surface-400" />
                {{ $t('dashboard.jobSubNav.orgProperties') }}
              </button>
              <template v-if="secondaryJobTransitions.length > 0">
                <div class="border-t border-surface-100 dark:border-surface-800 my-1.5 mx-2" />
                <button
                  v-for="t in secondaryJobTransitions"
                  :key="t"
                  :disabled="isJobTransitioning"
                  class="flex w-full items-center gap-2.5 px-3.5 py-2 text-sm text-surface-700 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-800/80 transition-colors disabled:opacity-50"
                  @click="requestJobTransition(t); showMoreMenu = false"
                >
                  {{ jobTransitionLabels[t] ?? t }}
                </button>
              </template>
              <div class="border-t border-surface-100 dark:border-surface-800 my-1.5 mx-2" />
              <button
                class="flex w-full items-center gap-2.5 px-3.5 py-2 text-sm text-danger-600 dark:text-danger-400 hover:bg-danger-50 dark:hover:bg-danger-950/60 transition-colors"
                @click="showDeleteConfirm = true; showMoreMenu = false"
              >
                <Trash2 class="size-3.5 shrink-0" />
                {{ tw('dashboard.jobSubNav.deleteJob') }}
              </button>
            </div>
          </Transition>
        </Teleport>
      </div>
    </div>
  </Teleport>

  <!-- Property schema editor (per-job application properties) -->
  <PropertySchemaEditor
    :open="showPropertyEditor"
    entity-type="application"
    :job-id="propertyEditorScope === 'job' ? jobId : null"
    @close="showPropertyEditor = false"
  />

  <!-- Close Job Confirm -->
  <Teleport to="body">
    <div v-if="pendingCloseTransition" class="fixed inset-0 z-50 flex items-center justify-center">
      <div class="absolute inset-0 bg-black/40 backdrop-blur-sm" @click="pendingCloseTransition = null" />
      <div class="relative bg-white dark:bg-surface-900 rounded-2xl shadow-2xl shadow-surface-900/10 dark:shadow-black/30 ring-1 ring-surface-200/80 dark:ring-surface-700/60 p-6 max-w-sm w-full mx-4">
        <h3 class="text-lg font-semibold text-surface-900 dark:text-surface-100 mb-2">{{ tw('dashboard.jobSubNav.closeJob') }}</h3>
        <p class="text-sm text-surface-600 dark:text-surface-400 mb-4">
          <i18n-t keypath="dashboard.jobSubNav.closeConfirm" tag="span" scope="global">
            <template #title><strong>{{ job?.title }}</strong></template>
          </i18n-t>
        </p>
        <div class="flex justify-end gap-2">
          <button
            :disabled="isJobTransitioning"
            class="btn btn-secondary btn-sm"
            @click="pendingCloseTransition = null"
          >
            {{ $t('dashboard.jobSubNav.cancel') }}
          </button>
          <button
            :disabled="isJobTransitioning"
            class="rounded-lg bg-warning-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-warning-700 disabled:opacity-50 transition-colors"
            @click="confirmCloseTransition"
          >
            {{ isJobTransitioning ? $t('dashboard.actions.closing') : tw('dashboard.jobSubNav.closeJob') }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>

  <!-- Delete Job Confirm -->
  <Teleport to="body">
    <div v-if="showDeleteConfirm" class="fixed inset-0 z-50 flex items-center justify-center">
      <div class="absolute inset-0 bg-black/40 backdrop-blur-sm" @click="showDeleteConfirm = false" />
      <div class="relative bg-white dark:bg-surface-900 rounded-2xl shadow-2xl shadow-surface-900/10 dark:shadow-black/30 ring-1 ring-surface-200/80 dark:ring-surface-700/60 p-6 max-w-sm w-full mx-4">
        <h3 class="text-lg font-semibold text-surface-900 dark:text-surface-100 mb-2">{{ tw('dashboard.jobSubNav.deleteJob') }}</h3>
        <p class="text-sm text-surface-600 dark:text-surface-400 mb-4">
          <i18n-t keypath="dashboard.jobSubNav.deleteConfirm" tag="span" scope="global">
            <template #title><strong>{{ job?.title }}</strong></template>
          </i18n-t>
        </p>
        <div class="flex justify-end gap-2">
          <button
            :disabled="isDeleting"
            class="btn btn-secondary btn-sm"
            @click="showDeleteConfirm = false"
          >
            {{ $t('dashboard.jobSubNav.cancel') }}
          </button>
          <button
            :disabled="isDeleting"
            class="btn btn-danger btn-sm"
            @click="handleDelete"
          >
            {{ isDeleting ? $t('dashboard.actions.deleting') : $t('dashboard.actions.delete') }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>

  <!-- Plan cap reached on publish -->
  <JobLimitUpsellModal
    v-if="showLimitUpsell"
    :limit="limitUpsellMax"
    :save-draft="false"
    @close="showLimitUpsell = false"
  />

  <!-- Invite a colleague to this role -->
  <ContextualInviteModal
    v-if="showInviteModal && job"
    resource-type="job"
    :resource-id="jobId"
    :label="job.title"
    @close="showInviteModal = false"
    @sent="showInviteModal = false"
  />

  <!-- Apply Candidate Modal -->
  <ApplyCandidateModal
    v-if="showApplyModal"
    :job-id="jobId"
    @close="showApplyModal = false"
    @created="handleCandidateApplied"
  />
</template>
