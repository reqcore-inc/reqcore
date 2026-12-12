<script setup lang="ts">
import {
  ArrowLeft, Calendar, Clock, Video, Phone, Building2, Code2,
  FileText, UsersRound, CheckCircle2, XCircle, AlertTriangle,
  UserRound, Briefcase, Pencil, MapPin, Users, MessageSquare,
  Save, X, Mail, CheckCheck, ExternalLink, RefreshCw,
  AlertCircle, CalendarCheck, ClipboardCheck,
} from 'lucide-vue-next'

definePageMeta({
  layout: 'dashboard',
  middleware: ['auth', 'require-org'],
})

const route = useRoute()
const interviewId = route.params.id as string
const { handlePreviewReadOnlyError } = usePreviewReadOnly()
const toast = useToast()
const { track } = useTrack()
const { formatPersonName } = useOrgSettings()
const { reportStatus, reportCandidateUpdate } = useInterviewMutationFeedback()

const { interview, status: fetchStatus, error, updateInterview, deleteInterview, refresh } = useInterview(interviewId)

// ─── Invite someone to join ──────────────────────────────────────
// From the interview itself: the invitation names it and lands here on
// acceptance, and the invitee goes on the panel (shared/invite-context.ts).
const { allowed: canInvite } = usePermission({ invitation: ['create'] })
const showInviteModal = ref(false)

async function handleInviteSent() {
  showInviteModal.value = false
  await refresh()
}

const { t, locale } = useI18n()

/** Names the calendar an interview was synced to (Google Calendar or Microsoft 365). */
const calendarProviderName = useCalendarProviderName()

useSeoMeta({
  title: computed(() =>
    interview.value
      ? interview.value.title
      : t('dashboard.interviews.detail.seoTitle'),
  ),
  robots: 'noindex, nofollow',
})

// ─── Status config ──────────────────────────────────────────────
type InterviewStatus = 'scheduled' | 'completed' | 'cancelled' | 'no_show'

const statusConfig = computed<Record<InterviewStatus, { label: string; icon: any; class: string; dot: string }>>(() => ({
  scheduled: {
    label: t('dashboard.interviews.status.scheduled'),
    icon: Calendar,
    class: 'bg-brand-50 text-brand-700 ring-brand-200 dark:bg-brand-950/50 dark:text-brand-300 dark:ring-brand-800',
    dot: 'bg-brand-500',
  },
  completed: {
    label: t('dashboard.interviews.status.completed'),
    icon: CheckCircle2,
    class: 'bg-success-50 text-success-700 ring-success-200 dark:bg-success-950/50 dark:text-success-300 dark:ring-success-800',
    dot: 'bg-success-500',
  },
  cancelled: {
    label: t('dashboard.interviews.status.cancelled'),
    icon: XCircle,
    class: 'bg-surface-100 text-surface-500 ring-surface-200 dark:bg-surface-800/50 dark:text-surface-400 dark:ring-surface-700',
    dot: 'bg-surface-400',
  },
  no_show: {
    label: t('dashboard.interviews.status.no_show'),
    icon: AlertTriangle,
    class: 'bg-danger-50 text-danger-700 ring-danger-200 dark:bg-danger-950/50 dark:text-danger-300 dark:ring-danger-800',
    dot: 'bg-danger-500',
  },
}))

const typeIcons: Record<string, any> = {
  video: Video,
  phone: Phone,
  in_person: Building2,
  technical: Code2,
  panel: UsersRound,
  take_home: FileText,
}

const typeLabels = computed<Record<string, string>>(() => ({
  video: t('dashboard.interviews.types.video'),
  phone: t('dashboard.interviews.types.phone'),
  in_person: t('dashboard.interviews.types.in_person'),
  technical: t('dashboard.interviews.types.technical'),
  panel: t('dashboard.interviews.types.panel'),
  take_home: t('dashboard.interviews.types.take_home'),
}))

// ─── Status transitions (from shared single source of truth) ────
import { INTERVIEW_STATUS_TRANSITIONS } from '~~/shared/status-transitions'

const transitionClasses: Record<InterviewStatus, string> = {
  scheduled: 'border border-surface-300 dark:border-surface-700 bg-white/80 dark:bg-surface-900 text-surface-700 dark:text-surface-300 hover:border-surface-400 dark:hover:border-surface-600 hover:bg-surface-50 dark:hover:bg-surface-800',
  completed: 'bg-success-600 text-white shadow-sm shadow-success-900/20 hover:bg-success-700',
  cancelled: 'bg-surface-500 text-white shadow-sm shadow-surface-900/20 hover:bg-surface-600',
  no_show: 'bg-danger-600 text-white shadow-sm shadow-danger-900/20 hover:bg-danger-700',
}

const allowedTransitions = computed(() => {
  if (!interview.value) return [] as InterviewStatus[]
  return (INTERVIEW_STATUS_TRANSITIONS[interview.value.status] ?? []) as InterviewStatus[]
})

// Rescheduling (transition back to `scheduled`) is handled by the dedicated
// Reschedule button, so the status-mark buttons only cover forward marks.
const statusMarkTransitions = computed(
  () => allowedTransitions.value.filter(s => s !== 'scheduled') as Exclude<InterviewStatus, 'scheduled'>[],
)

const isTransitioning = ref(false)
const pendingTransition = ref<Exclude<InterviewStatus, 'scheduled'> | null>(null)

function requestTransition(newStatus: Exclude<InterviewStatus, 'scheduled'>) {
  pendingTransition.value = newStatus
}

async function handleTransition(newStatus: InterviewStatus) {
  if (!interview.value) return
  const fromStatus = interview.value.status
  const candidateEmail = interview.value.candidateEmail
  isTransitioning.value = true
  try {
    const result = await updateInterview({ status: newStatus })
    pendingTransition.value = null
    reportStatus(newStatus, result, candidateEmail)
    track('interview_status_changed', {
      interview_id: interviewId,
      from_status: fromStatus,
      to_status: newStatus,
    })
  } catch (err: any) {
    if (handlePreviewReadOnlyError(err)) return
    toast.error(t('dashboard.interviews.detail.errStatus'), { message: err.data?.statusMessage, statusCode: err.data?.statusCode })
  } finally {
    isTransitioning.value = false
  }
}

// ─── Display helpers ─────────────────────────────────────────────
function formatDateTime(dateStr: string) {
  return new Date(dateStr).toLocaleString(locale.value, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  })
}

function formatDate(dateStr: string) {
  return new Date(dateStr).toLocaleDateString(locale.value, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

function deliveryKindLabel(kind: NonNullable<Interview['latestDelivery']>['kind']) {
  const labels = {
    message: t('dashboard.interviews.detail.delivery.message'),
    interview_proposal: t('dashboard.interviews.detail.delivery.proposal'),
    interview_update: t('dashboard.interviews.detail.delivery.update'),
    interview_cancellation: t('dashboard.interviews.detail.delivery.cancellation'),
    interview_confirmation: t('dashboard.interviews.detail.delivery.confirmation'),
    interview_response: t('dashboard.interviews.detail.delivery.response'),
    interview_booking_request: t('dashboard.interviews.detail.delivery.bookingRequest'),
    interview_booking: t('dashboard.interviews.detail.delivery.booking'),
  }
  return labels[kind] ?? kind
}

function deliveryStatusLabel(status: NonNullable<Interview['latestDelivery']>['status']) {
  return status === 'complained'
    ? t('dashboard.interviews.detail.delivery.spam')
    : status.charAt(0).toUpperCase() + status.slice(1)
}

function isUpcoming(dateStr: string) {
  return new Date(dateStr) > new Date()
}

function getCandidateInitials(firstName?: string, lastName?: string) {
  const first = firstName?.trim().charAt(0) ?? ''
  const last = lastName?.trim().charAt(0) ?? ''
  return `${first}${last}`.toUpperCase() || 'C'
}

// ─── Notes editing ───────────────────────────────────────────────
const isEditingNotes = ref(false)
const notesInput = ref('')
const isSavingNotes = ref(false)

function startEditNotes() {
  notesInput.value = interview.value?.notes ?? ''
  isEditingNotes.value = true
}

async function saveNotes() {
  isSavingNotes.value = true
  try {
    await updateInterview({ notes: notesInput.value.trim() || null })
    isEditingNotes.value = false
  } catch (err: any) {
    if (handlePreviewReadOnlyError(err)) return
    toast.error(t('dashboard.interviews.detail.errNotes'), { message: err.data?.statusMessage, statusCode: err.data?.statusCode })
  } finally {
    isSavingNotes.value = false
  }
}

// ─── Reschedule ──────────────────────────────────────────────────
const showReschedule = ref(false)

function openReschedule() {
  if (!interview.value) return
  showReschedule.value = true
}

async function handleRescheduled() {
  showReschedule.value = false
  await refresh()
}

// ─── Edit details ────────────────────────────────────────────────
const showEditDetails = ref(false)
const editForm = reactive({
  title: '',
  type: 'video' as string,
  location: '',
  interviewers: [''] as string[],
})
const editErrors = ref<Record<string, string>>({})
const isSavingEdit = ref(false)

function openEditDetails() {
  if (!interview.value) return
  editForm.title = interview.value.title
  editForm.type = interview.value.type
  editForm.location = interview.value.location ?? ''
  editForm.interviewers = interview.value.interviewers?.length ? [...interview.value.interviewers] : ['']
  editErrors.value = {}
  showEditDetails.value = true
}

async function handleSaveDetails() {
  editErrors.value = {}
  if (!editForm.title.trim()) {
    editErrors.value.title = t('dashboard.interviews.detail.errTitleRequired')
    return
  }

  isSavingEdit.value = true
  try {
    const filteredInterviewers = editForm.interviewers.filter(i => i.trim())
    const result = await updateInterview({
      title: editForm.title.trim(),
      type: editForm.type as any,
      location: editForm.location.trim() || null,
      interviewers: filteredInterviewers.length > 0 ? filteredInterviewers : null,
    })
    showEditDetails.value = false
    if (result.notification.intent) {
      reportCandidateUpdate(result, interview.value!.candidateEmail)
    }
  } catch (err: any) {
    if (handlePreviewReadOnlyError(err)) return
    editErrors.value.submit = err.data?.statusMessage ?? t('dashboard.interviews.detail.errUpdate')
  } finally {
    isSavingEdit.value = false
  }
}

// ─── Delete ──────────────────────────────────────────────────────
const showDeleteConfirm = ref(false)
const isDeleting = ref(false)

async function handleDelete() {
  isDeleting.value = true
  try {
    await deleteInterview()
    await navigateTo(useLocalePath()('/dashboard/interviews'))
  } catch (err: any) {
    if (handlePreviewReadOnlyError(err)) return
    toast.error(t('dashboard.interviews.detail.errDelete'), { message: err.data?.statusMessage, statusCode: err.data?.statusCode })
  } finally {
    isDeleting.value = false
  }
}

// ─── Conversation delivery retry ─────────────────────────────────
const isRetryingDelivery = ref(false)

async function retryDelivery() {
  isRetryingDelivery.value = true
  try {
    const result = await $fetch<{ success: boolean, delivery: { errorMessage: string | null } }>(`/api/interviews/${interviewId}/send-invitation`, { method: 'POST' })
    await refresh()
    const isCancellation = interview.value?.latestDelivery?.kind === 'interview_cancellation'
    if (result.success) toast.success(isCancellation ? t('dashboard.interviews.detail.cancellationSent') : t('dashboard.interviews.detail.updateSent'))
    else toast.error(isCancellation ? t('dashboard.interviews.detail.cancellationNotSent') : t('dashboard.interviews.detail.updateNotSent'), { message: result.delivery.errorMessage ?? undefined })
  } catch (err: any) {
    if (handlePreviewReadOnlyError(err)) return
    toast.error(t('dashboard.interviews.detail.retryFailed'), { message: err?.data?.statusMessage ?? err?.message })
  } finally {
    isRetryingDelivery.value = false
  }
}
</script>

<template>
  <div class="mx-auto max-w-3xl px-6 py-8">
    <!-- Back link -->
    <NuxtLink
      :to="$localePath('/dashboard/interviews')"
      class="mb-4 inline-flex items-center gap-1 rounded-full border border-surface-200 dark:border-surface-800 bg-white dark:bg-surface-900 px-3 py-1.5 text-sm text-surface-600 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-800 transition-colors"
    >
      <ArrowLeft class="size-4" />
      {{ $t('dashboard.interviews.detail.back') }}
    </NuxtLink>

    <!-- Loading -->
    <div v-if="fetchStatus === 'pending'" class="flex flex-col items-center justify-center py-20">
      <div class="size-8 rounded-full border-2 border-brand-200 border-t-brand-600 dark:border-brand-800 dark:border-t-brand-400 animate-spin" />
      <p class="mt-3 text-sm text-surface-400">{{ $t('dashboard.interviews.detail.loading') }}</p>
    </div>

    <!-- Error -->
    <div
      v-else-if="error"
      class="rounded-xl border border-danger-200 bg-danger-50 p-5 text-sm text-danger-700 dark:border-danger-800/60 dark:bg-danger-950/40 dark:text-danger-300"
    >
      {{ (error as any).statusCode === 404 ? $t('dashboard.actions.interviewNotFound') : $t('dashboard.actions.interviewLoadFailed') }}
      <NuxtLink :to="$localePath('/dashboard/interviews')" class="underline ml-1">{{ $t('dashboard.interviews.detail.back') }}</NuxtLink>
    </div>

    <!-- Interview detail -->
    <template v-else-if="interview">
      <!-- Header card -->
      <div class="card mb-4 p-5">
        <div class="flex items-start justify-between gap-4">
          <div class="flex items-start gap-4 min-w-0">
            <div
              class="flex size-12 shrink-0 items-center justify-center rounded-xl text-sm font-bold"
              :class="isUpcoming(interview.scheduledAt)
                ? 'bg-gradient-to-br from-brand-400 to-brand-600 text-white shadow-sm shadow-brand-500/20 dark:from-brand-500 dark:to-brand-700'
                : 'bg-surface-100 text-surface-500 dark:bg-surface-800 dark:text-surface-400'"
            >
              {{ getCandidateInitials(interview.candidateFirstName, interview.candidateLastName) }}
            </div>
            <div class="min-w-0">
              <div class="flex items-center gap-2.5 flex-wrap">
                <h1 class="text-xl font-bold text-surface-900 dark:text-surface-50 truncate">
                  {{ interview.title }}
                </h1>
                <span
                  class="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold uppercase tracking-wide ring-1 ring-inset"
                  :class="statusConfig[interview.status as InterviewStatus]?.class"
                >
                  <span class="size-1.5 rounded-full" :class="statusConfig[interview.status as InterviewStatus]?.dot" />
                  {{ statusConfig[interview.status as InterviewStatus]?.label }}
                </span>
              </div>
              <div class="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-0.5 text-sm text-surface-500 dark:text-surface-400">
                <NuxtLink
                  :to="$localePath(`/dashboard/candidates/${interview.candidateId}`)"
                  class="inline-flex items-center gap-1.5 hover:text-brand-600 dark:hover:text-brand-400 transition-colors group"
                >
                  <UserRound class="size-4" />
                  {{ formatPersonName(interview.candidateFirstName, interview.candidateLastName) }}
                  <ExternalLink class="size-3 opacity-0 group-hover:opacity-100 transition-opacity" />
                </NuxtLink>
                <NuxtLink
                  :to="$localePath(`/dashboard/jobs/${interview.jobId}`)"
                  class="inline-flex items-center gap-1.5 hover:text-brand-600 dark:hover:text-brand-400 transition-colors group"
                >
                  <Briefcase class="size-4" />
                  {{ interview.jobTitle }}
                  <ExternalLink class="size-3 opacity-0 group-hover:opacity-100 transition-opacity" />
                </NuxtLink>
              </div>
            </div>
          </div>
          <div class="flex shrink-0 items-center gap-2">
            <button
              v-if="canInvite"
              class="inline-flex items-center gap-1.5 rounded-lg border border-brand-200 dark:border-brand-800 bg-brand-50 dark:bg-brand-950/30 px-3 py-2 text-sm font-medium text-brand-700 dark:text-brand-300 hover:bg-brand-100 dark:hover:bg-brand-950/50 transition-all"
              :title="$t('dashboard.contextualInvite.title.interview', { label: interview.title })"
              @click="showInviteModal = true"
            >
              <Users class="size-4" />
              <span class="hidden sm:inline">{{ $t('dashboard.interviews.detail.inviteToJoin') }}</span>
            </button>
            <button
              class="rounded-lg border border-surface-200 dark:border-surface-700 p-2 text-surface-400 hover:text-surface-600 hover:bg-surface-50 dark:hover:text-surface-300 dark:hover:bg-surface-800 transition-all"
              @click="openEditDetails"
            >
              <Pencil class="size-4" />
            </button>
          </div>
        </div>
        <!-- Self-service booking -->
        <div
          v-if="interview.bookedByCandidateAt"
          class="mt-3 inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-2.5 py-1 text-xs font-medium text-brand-700 ring-1 ring-brand-200 dark:bg-brand-950/40 dark:text-brand-300 dark:ring-brand-800"
        >
          <CalendarCheck class="size-3.5" />
          {{ $t('dashboard.interviews.detail.bookedByCandidate') }} · <TimelineDateLink :date="interview.bookedByCandidateAt" class="text-brand-700 dark:text-brand-300">{{ formatDate(interview.bookedByCandidateAt) }}</TimelineDateLink>
        </div>
        <!-- Invitation status -->
        <div
          v-if="interview.invitationSentAt"
          class="mt-3 flex items-center gap-1.5 text-xs text-success-600 dark:text-success-400"
        >
          <CheckCheck class="size-3.5" />
          {{ $t('dashboard.interviews.detail.invitationSent') }} <TimelineDateLink :date="interview.invitationSentAt" class="text-success-600 dark:text-success-400">{{ formatDate(interview.invitationSentAt) }}</TimelineDateLink>
        </div>
        <div
          v-if="interview.latestDelivery"
          class="mt-2 flex items-center gap-1.5 text-xs"
          :class="['failed', 'bounced', 'complained'].includes(interview.latestDelivery.status)
            ? 'text-danger-600 dark:text-danger-400'
            : 'text-surface-500 dark:text-surface-400'"
        >
          <Mail class="size-3.5" />
          {{ deliveryKindLabel(interview.latestDelivery.kind) }}: {{ deliveryStatusLabel(interview.latestDelivery.status) }}
        </div>
        <!-- Connected-calendar sync status -->
        <div
          v-if="interview.googleCalendarEventId"
          class="mt-2 flex items-center gap-1.5 text-xs text-emerald-600 dark:text-emerald-400"
        >
          <Calendar class="size-3.5" />
          <a
            v-if="interview.googleCalendarEventLink"
            :href="interview.googleCalendarEventLink"
            target="_blank"
            rel="noopener noreferrer"
            class="underline underline-offset-2 hover:text-emerald-700 dark:hover:text-emerald-300 transition-colors"
          >{{ $t('dashboard.interviews.detail.openInCalendar', { provider: calendarProviderName(interview.calendarProvider) }) }}</a>
          <span v-else>{{ $t('dashboard.interviews.detail.syncedToCalendar', { provider: calendarProviderName(interview.calendarProvider) }) }}</span>
        </div>
      </div>

      <ContextualInviteModal
        v-if="showInviteModal"
        resource-type="interview"
        :resource-id="interviewId"
        :label="interview.title"
        @close="showInviteModal = false"
        @sent="handleInviteSent"
      />

      <InterviewCandidateResponse
        class="mb-6"
        :response="interview.candidateResponse"
        :responded-at="interview.candidateRespondedAt"
        variant="panel"
      />

      <!-- Quick actions -->
      <div
        v-if="allowedTransitions.length > 0"
        class="mb-6 rounded-xl border border-surface-200 dark:border-surface-800 bg-white/80 dark:bg-surface-900/70 p-3"
      >
        <div class="flex flex-wrap items-center gap-2">
          <span class="inline-flex items-center rounded-full bg-surface-100 dark:bg-surface-800 px-2.5 py-1 text-xs font-medium text-surface-600 dark:text-surface-400">{{ $t('dashboard.interviews.detail.quickActions') }}</span>
          <button
            v-for="nextStatus in statusMarkTransitions"
            :key="nextStatus"
            :disabled="isTransitioning"
            class="inline-flex items-center rounded-full px-3.5 py-1.5 text-sm font-medium transition-all duration-150 focus:outline-none focus:ring-2 focus:ring-brand-500/40 disabled:opacity-50"
            :class="transitionClasses[nextStatus]"
            @click="requestTransition(nextStatus)"
          >
            <span
              class="mr-2 inline-flex size-1.5 rounded-full"
              :class="nextStatus === 'completed' ? 'bg-success-200' : nextStatus === 'cancelled' ? 'bg-surface-200' : 'bg-danger-200'"
            />
            {{ nextStatus === 'cancelled' && interview.invitationSentAt
              ? $t('dashboard.interviews.detail.cancelAndNotify')
              : $t('dashboard.interviews.detail.markAs', { status: statusConfig[nextStatus]?.label }) }}
          </button>
          <button
            class="inline-flex items-center rounded-full border border-brand-200 dark:border-brand-800 bg-brand-50 dark:bg-brand-950/30 px-3.5 py-1.5 text-sm font-medium text-brand-700 dark:text-brand-300 hover:bg-brand-100 dark:hover:bg-brand-950/50 transition-all duration-150"
            @click="openReschedule"
          >
            <Calendar class="mr-1.5 size-3.5" />
            {{ $t('dashboard.interviews.detail.reschedule') }}
          </button>
          <button
            v-if="['scheduled', 'cancelled'].includes(interview.status) && interview.latestDelivery?.status === 'failed'"
            class="inline-flex items-center rounded-full border border-success-200 dark:border-success-800 bg-success-50 dark:bg-success-950/30 px-3.5 py-1.5 text-sm font-medium text-success-700 dark:text-success-300 hover:bg-success-100 dark:hover:bg-success-950/50 transition-all duration-150"
            :disabled="isRetryingDelivery"
            @click="retryDelivery"
          >
            <RefreshCw class="mr-1.5 size-3.5" :class="isRetryingDelivery ? 'animate-spin' : ''" />
            {{ $t('dashboard.interviews.detail.retryDelivery') }}
          </button>
        </div>
      </div>

      <div
        v-if="interview.latestDelivery?.status === 'failed'"
        class="mb-6 flex items-start gap-3 rounded-lg border border-danger-200 bg-danger-50 p-4 text-sm text-danger-700 dark:border-danger-900 dark:bg-danger-950/30 dark:text-danger-300"
      >
        <AlertCircle class="mt-0.5 size-4 shrink-0" />
        <div>
          <p class="font-medium">{{ interview.latestDelivery.kind === 'interview_cancellation' ? $t('dashboard.interviews.detail.cancellationNotSentBody') : $t('dashboard.interviews.detail.updateNotSentBody') }}</p>
          <p class="mt-1">{{ interview.latestDelivery.errorMessage }}</p>
        </div>
      </div>

      <!-- Detail cards -->
      <div class="grid gap-4 md:grid-cols-2">
        <!-- Schedule info -->
        <div class="card p-5">
          <div class="flex items-center gap-2 mb-3">
            <Calendar class="size-4 text-surface-500 dark:text-surface-400" />
            <h2 class="text-sm font-semibold text-surface-700 dark:text-surface-200">{{ $t('dashboard.interviews.detail.schedule') }}</h2>
          </div>
          <dl class="grid grid-cols-1 gap-3 text-sm">
            <div>
              <dt class="text-surface-400">{{ $t('dashboard.interviews.detail.dateTime') }}</dt>
              <dd class="text-surface-700 dark:text-surface-200 font-medium">
                <TimelineDateLink :date="interview.scheduledAt">{{ formatDateTime(interview.scheduledAt) }}</TimelineDateLink>
              </dd>
            </div>
            <div>
              <dt class="text-surface-400">{{ $t('dashboard.interviews.detail.duration') }}</dt>
              <dd class="text-surface-700 dark:text-surface-200 font-medium">{{ interview.duration }} minutes</dd>
            </div>
            <div>
              <dt class="text-surface-400">{{ $t('dashboard.interviews.detail.type') }}</dt>
              <dd class="inline-flex items-center gap-1.5 text-surface-700 dark:text-surface-200 font-medium">
                <component :is="typeIcons[interview.type] || Video" class="size-4 text-surface-400" />
                {{ typeLabels[interview.type] ?? interview.type }}
              </dd>
            </div>
            <div v-if="interview.location">
              <dt class="text-surface-400">{{ $t('dashboard.interviews.detail.locationLink') }}</dt>
              <dd class="text-surface-700 dark:text-surface-200 font-medium break-all">{{ interview.location }}</dd>
            </div>
            <div v-if="interview.googleCalendarEventId">
              <dt class="text-surface-400">{{ $t('dashboard.interviews.detail.calendar') }}</dt>
              <dd>
                <a
                  v-if="interview.googleCalendarEventLink"
                  :href="interview.googleCalendarEventLink"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 px-2.5 py-1 text-sm font-medium text-emerald-700 dark:text-emerald-400 hover:bg-emerald-100 dark:hover:bg-emerald-950/50 transition-colors"
                >
                  <CheckCircle2 class="size-3.5" />
                  {{ $t('dashboard.interviews.detail.openInCalendar', { provider: calendarProviderName(interview.calendarProvider) }) }}
                  <ExternalLink class="size-3" />
                </a>
                <span v-else class="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 px-2.5 py-1 text-sm font-medium text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 class="size-3.5" />
                  {{ $t('dashboard.interviews.detail.syncedToCalendar', { provider: calendarProviderName(interview.calendarProvider) }) }}
                </span>
              </dd>
            </div>
          </dl>
        </div>

        <!-- Candidate info -->
        <div class="card p-5">
          <div class="flex items-center justify-between gap-2 mb-3">
            <div class="flex items-center gap-2">
              <UserRound class="size-4 text-surface-500 dark:text-surface-400" />
              <h2 class="text-sm font-semibold text-surface-700 dark:text-surface-200">{{ $t('dashboard.interviews.detail.candidate') }}</h2>
            </div>
            <NuxtLink
              :to="$localePath(`/dashboard/candidates/${interview.candidateId}`)"
              class="inline-flex items-center gap-1 text-xs font-medium text-brand-600 dark:text-brand-400 hover:text-brand-700 dark:hover:text-brand-300 transition-colors"
            >
              {{ $t('dashboard.interviews.detail.viewProfile') }}
              <ExternalLink class="size-3" />
            </NuxtLink>
          </div>
          <dl class="grid grid-cols-1 gap-3 text-sm">
            <div>
              <dt class="text-surface-400">{{ $t('dashboard.interviews.detail.name') }}</dt>
              <dd class="text-surface-700 dark:text-surface-200 font-medium">
                {{ formatPersonName(interview.candidateFirstName, interview.candidateLastName) }}
              </dd>
            </div>
            <div>
              <dt class="text-surface-400">{{ $t('dashboard.interviews.detail.email') }}</dt>
              <dd class="text-surface-700 dark:text-surface-200 font-medium">{{ interview.candidateEmail }}</dd>
            </div>
            <div v-if="interview.candidatePhone">
              <dt class="text-surface-400">{{ $t('dashboard.interviews.detail.phone') }}</dt>
              <dd class="text-surface-700 dark:text-surface-200 font-medium">{{ interview.candidatePhone }}</dd>
            </div>
            <div>
              <dt class="text-surface-400">{{ $t('dashboard.interviews.detail.job') }}</dt>
              <dd>
                <NuxtLink
                  :to="$localePath(`/dashboard/jobs/${interview.jobId}`)"
                  class="inline-flex items-center gap-1 font-medium text-brand-600 dark:text-brand-400 hover:text-brand-700 dark:hover:text-brand-300 transition-colors"
                >
                  {{ interview.jobTitle }}
                  <ExternalLink class="size-3" />
                </NuxtLink>
              </dd>
            </div>
          </dl>
        </div>

        <!-- Interviewers -->
        <div v-if="interview.interviewers?.length" class="card p-5 md:col-span-2">
          <div class="flex items-center gap-2 mb-3">
            <Users class="size-4 text-surface-500 dark:text-surface-400" />
            <h2 class="text-sm font-semibold text-surface-700 dark:text-surface-200">{{ $t('dashboard.interviews.detail.interviewers') }}</h2>
          </div>
          <div class="flex flex-wrap gap-2">
            <span
              v-for="(interviewer, idx) in interview.interviewers"
              :key="idx"
              class="inline-flex items-center gap-1.5 rounded-lg border border-surface-200 dark:border-surface-700 bg-surface-50 dark:bg-surface-800 px-3 py-1.5 text-sm text-surface-700 dark:text-surface-300"
            >
              <UserRound class="size-3.5 text-surface-400" />
              {{ interviewer }}
            </span>
          </div>
        </div>

        <!-- Timestamps -->
        <div class="card p-5 md:col-span-2">
          <dl class="flex flex-wrap gap-x-8 gap-y-2 text-sm">
            <div>
              <dt class="text-surface-400 inline-flex items-center gap-1"><Clock class="size-3.5" /> {{ $t('dashboard.interviews.detail.created') }}</dt>
              <dd class="text-surface-700 dark:text-surface-200 font-medium"><TimelineDateLink :date="interview.createdAt">{{ formatDate(interview.createdAt) }}</TimelineDateLink></dd>
            </div>
            <div>
              <dt class="text-surface-400 inline-flex items-center gap-1"><Clock class="size-3.5" /> {{ $t('dashboard.interviews.detail.updated') }}</dt>
              <dd class="text-surface-700 dark:text-surface-200 font-medium"><TimelineDateLink :date="interview.updatedAt">{{ formatDate(interview.updatedAt) }}</TimelineDateLink></dd>
            </div>
          </dl>
        </div>
      </div>

      <!-- Scorecard: the panel's independent evaluations of this interview -->
      <div class="mt-4">
        <div class="mb-3 flex items-center gap-2">
          <ClipboardCheck class="size-4 text-surface-500 dark:text-surface-400" />
          <h2 class="text-sm font-semibold text-surface-700 dark:text-surface-200">{{ $t('dashboard.scorecards.title') }}</h2>
        </div>
        <InterviewScorecard :interview-id="interviewId" :job-id="interview.jobId" @changed="refresh()" />
      </div>

      <!-- Notes -->
      <div class="card mt-4 p-5 mb-4">
        <div class="flex items-center justify-between mb-3">
          <div class="flex items-center gap-2">
            <MessageSquare class="size-4 text-surface-500 dark:text-surface-400" />
            <h2 class="text-sm font-semibold text-surface-700 dark:text-surface-200">{{ $t('dashboard.interviews.detail.notes') }}</h2>
          </div>
          <button
            v-if="!isEditingNotes"
            class="text-xs text-brand-600 hover:text-brand-700 dark:text-brand-400 dark:hover:text-brand-300 font-medium transition-colors"
            @click="startEditNotes"
          >
            {{ interview.notes ? $t('dashboard.actions.edit') : $t('dashboard.actions.addNotes') }}
          </button>
        </div>

        <div v-if="isEditingNotes">
          <textarea
            v-model="notesInput"
            rows="5"
            :placeholder="$t('dashboard.interviews.detail.phNotes')"
            class="w-full rounded-lg border border-surface-300 dark:border-surface-700 bg-white dark:bg-surface-800 px-3 py-2 text-sm text-surface-900 dark:text-surface-100 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors resize-none"
          />
          <div class="flex items-center gap-2 mt-2">
            <button
              :disabled="isSavingNotes"
              class="rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50 transition-colors"
              @click="saveNotes"
            >
              {{ isSavingNotes ? $t('dashboard.actions.saving') : $t('dashboard.actions.save') }}
            </button>
            <button
              class="rounded-lg border border-surface-300 dark:border-surface-600 px-3 py-1.5 text-sm font-medium text-surface-700 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-800 transition-colors"
              @click="isEditingNotes = false"
            >
              {{ $t('dashboard.interviews.detail.cancel') }}
            </button>
          </div>
        </div>

        <p
          v-else-if="interview.notes"
          class="text-sm text-surface-600 dark:text-surface-300 whitespace-pre-wrap"
        >
          {{ interview.notes }}
        </p>
        <p v-else class="text-sm text-surface-400 italic">{{ $t('dashboard.interviews.detail.noNotes') }}</p>
      </div>

      <!-- Danger zone -->
      <div class="rounded-xl border border-danger-200/60 dark:border-danger-900/40 bg-danger-50/30 dark:bg-danger-950/20 p-5">
        <h3 class="text-sm font-semibold text-danger-700 dark:text-danger-400 mb-1">{{ $t('dashboard.interviews.detail.dangerZone') }}</h3>
        <p class="text-xs text-danger-600/80 dark:text-danger-400/60 mb-3">{{ $t('dashboard.interviews.detail.dangerZoneBody') }}</p>
        <button
          class="btn btn-danger btn-sm"
          @click="showDeleteConfirm = true"
        >
          {{ $t('dashboard.interviews.detail.deleteInterview') }}
        </button>
      </div>
    </template>

    <!-- Reschedule Sidebar -->
    <InterviewScheduleSidebar
      v-if="showReschedule && interview"
      :application-id="interview.applicationId"
      :candidate-name="formatPersonName(interview.candidateFirstName, interview.candidateLastName)"
      :job-title="interview.jobTitle"
      :interview="interview"
      @close="showReschedule = false"
      @scheduled="handleRescheduled"
    />

    <!-- Edit Details Modal -->
    <Teleport to="body">
      <div v-if="showEditDetails" class="fixed inset-0 z-50 flex items-center justify-center">
        <div class="absolute inset-0 bg-black/40 backdrop-blur-sm" @click="showEditDetails = false" />
        <div class="relative bg-white dark:bg-surface-900 rounded-2xl shadow-2xl shadow-surface-900/10 dark:shadow-black/30 ring-1 ring-surface-200/80 dark:ring-surface-700/60 p-6 max-w-lg w-full mx-4 max-h-[90vh] overflow-y-auto">
          <h3 class="text-lg font-semibold text-surface-900 dark:text-surface-100 mb-5">{{ $t('dashboard.interviews.detail.editTitle') }}</h3>

          <div v-if="editErrors.submit" class="mb-4 rounded-lg border border-danger-200 bg-danger-50 p-3 text-sm text-danger-700 dark:border-danger-800 dark:bg-danger-950/40 dark:text-danger-300">
            {{ editErrors.submit }}
          </div>

          <form class="space-y-4" @submit.prevent="handleSaveDetails">
            <div>
              <label for="edit-title" class="field-label">
                {{ $t('dashboard.interviews.detail.fieldTitle') }} <span class="text-danger-500">*</span>
              </label>
              <input
                id="edit-title"
                v-model="editForm.title"
                type="text"
                class="w-full rounded-lg border px-3 py-2 text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-800 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
                :class="editErrors.title ? 'border-danger-300' : 'border-surface-300 dark:border-surface-700'"
              />
              <p v-if="editErrors.title" class="mt-1 text-xs text-danger-600">{{ editErrors.title }}</p>
            </div>

            <div>
              <label for="edit-type" class="field-label">{{ $t('dashboard.interviews.detail.type') }}</label>
              <select
                id="edit-type"
                v-model="editForm.type"
                class="w-full rounded-lg border border-surface-300 dark:border-surface-700 px-3 py-2 text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-800 focus:outline-none focus:ring-2 focus:ring-brand-500 transition-colors"
              >
                <option value="video">{{ $t('dashboard.interviews.types.video') }}</option>
                <option value="phone">{{ $t('dashboard.interviews.types.phone') }}</option>
                <option value="in_person">{{ $t('dashboard.interviews.types.in_person') }}</option>
                <option value="technical">{{ $t('dashboard.interviews.types.technical') }}</option>
                <option value="panel">{{ $t('dashboard.interviews.types.panel') }}</option>
                <option value="take_home">{{ $t('dashboard.interviews.types.take_home') }}</option>
              </select>
            </div>

            <div>
              <label for="edit-location" class="field-label">{{ $t('dashboard.interviews.detail.locationLink') }}</label>
              <input
                id="edit-location"
                v-model="editForm.location"
                type="text"
                :placeholder="$t('dashboard.interviews.detail.phLocation')"
                class="w-full rounded-lg border border-surface-300 dark:border-surface-700 px-3 py-2 text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-800 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-brand-500 transition-colors"
              />
            </div>

            <div>
              <label class="field-label">{{ $t('dashboard.interviews.detail.interviewers') }}</label>
              <div class="space-y-2">
                <div v-for="(_, idx) in editForm.interviewers" :key="idx" class="flex gap-2">
                  <input
                    v-model="editForm.interviewers[idx]"
                    type="text"
                    :placeholder="$t('dashboard.interviews.detail.phInterviewer')"
                    class="flex-1 rounded-lg border border-surface-300 dark:border-surface-700 px-3 py-2 text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-800 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-brand-500 transition-colors"
                  />
                  <button
                    v-if="editForm.interviewers.length > 1"
                    type="button"
                    class="rounded-lg border border-surface-300 dark:border-surface-700 p-2 text-surface-400 hover:text-danger-600 hover:bg-danger-50 dark:hover:bg-danger-950/30 transition-colors"
                    @click="editForm.interviewers.splice(idx, 1)"
                  >
                    <X class="size-4" />
                  </button>
                </div>
                <button
                  v-if="editForm.interviewers.length < 20"
                  type="button"
                  class="text-xs text-brand-600 hover:text-brand-700 dark:text-brand-400 dark:hover:text-brand-300 font-medium transition-colors"
                  @click="editForm.interviewers.push('')"
                >
                  {{ $t('dashboard.interviews.detail.addInterviewer') }}
                </button>
              </div>
            </div>

            <div class="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                class="btn btn-secondary"
                @click="showEditDetails = false"
              >
                {{ $t('dashboard.interviews.detail.cancel') }}
              </button>
              <button
                type="submit"
                :disabled="isSavingEdit"
                class="rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50 transition-colors"
              >
                {{ isSavingEdit ? $t('dashboard.actions.saving') : $t('dashboard.actions.saveChanges') }}
              </button>
            </div>
          </form>
        </div>
      </div>
    </Teleport>

    <!-- Delete Confirm Modal -->
    <Teleport to="body">
      <div v-if="showDeleteConfirm" class="fixed inset-0 z-50 flex items-center justify-center">
        <div class="absolute inset-0 bg-black/40 backdrop-blur-sm" @click="showDeleteConfirm = false" />
        <div class="relative bg-white dark:bg-surface-900 rounded-2xl shadow-2xl shadow-surface-900/10 dark:shadow-black/30 ring-1 ring-surface-200/80 dark:ring-surface-700/60 p-6 max-w-sm w-full mx-4">
          <h3 class="text-lg font-semibold text-surface-900 dark:text-surface-100 mb-2">{{ $t('dashboard.interviews.detail.deleteInterview') }}</h3>
          <p class="text-sm text-surface-600 dark:text-surface-400 mb-4">
            <i18n-t keypath="dashboard.interviews.list.deleteConfirm" tag="span" scope="global">
              <template #title><strong>{{ interview?.title }}</strong></template>
            </i18n-t>
          </p>
          <div class="flex justify-end gap-2">
            <button
              :disabled="isDeleting"
              class="btn btn-secondary btn-sm"
              @click="showDeleteConfirm = false"
            >
              {{ $t('dashboard.interviews.detail.cancel') }}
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

    <InterviewStatusActionDialog
      :open="!!pendingTransition"
      :action="pendingTransition"
      :candidate-name="formatPersonName(interview?.candidateFirstName, interview?.candidateLastName)"
      :candidate-email="interview?.candidateEmail ?? ''"
      :invitation-sent-at="interview?.invitationSentAt ?? null"
      :loading="isTransitioning"
      @close="pendingTransition = null"
      @confirm="pendingTransition && handleTransition(pendingTransition)"
    />

  </div>
</template>
