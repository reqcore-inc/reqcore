<script setup lang="ts">
import {
  AlertCircle,
  CalendarClock,
  CalendarCheck,
  CalendarX2,
  Check,
  Copy,
  Link2,
  MessageSquare,
  RefreshCw,
  X,
} from 'lucide-vue-next'
import type { InterviewBookingRequest } from '~/composables/useInterviewBookingRequests'

/**
 * One self-service booking request as the hiring team sees it: who it went
 * to, how many times were offered, whether the link is still live, and the
 * actions that make sense for its state. Used on the application detail and
 * the interviews page.
 */
const props = withDefaults(defineProps<{
  request: InterviewBookingRequest
  /** Show candidate + job (the interviews page); off inside an application. */
  showCandidate?: boolean
}>(), {
  showCandidate: false,
})

const emit = defineEmits<{ changed: [] }>()

const { t, locale } = useI18n()
const toast = useToast()
const { formatPersonName } = useOrgSettings()
const { handlePreviewReadOnlyError } = usePreviewReadOnly()

const status = computed(() => props.request.effectiveStatus)

const statusStyle = computed(() => ({
  open: { icon: CalendarClock, class: 'bg-brand-50 text-brand-700 ring-brand-200 dark:bg-brand-950/50 dark:text-brand-300 dark:ring-brand-800' },
  booked: { icon: CalendarCheck, class: 'bg-success-50 text-success-700 ring-success-200 dark:bg-success-950/50 dark:text-success-300 dark:ring-success-800' },
  declined: { icon: AlertCircle, class: 'bg-warning-50 text-warning-700 ring-warning-200 dark:bg-warning-950/50 dark:text-warning-300 dark:ring-warning-800' },
  cancelled: { icon: CalendarX2, class: 'bg-surface-100 text-surface-500 ring-surface-200 dark:bg-surface-800/50 dark:text-surface-400 dark:ring-surface-700' },
  expired: { icon: CalendarX2, class: 'bg-surface-100 text-surface-500 ring-surface-200 dark:bg-surface-800/50 dark:text-surface-400 dark:ring-surface-700' },
}[status.value]))

function formatDate(value: string) {
  return new Date(value).toLocaleDateString(locale.value, { weekday: 'short', month: 'short', day: 'numeric' })
}
function formatDateTime(value: string) {
  return new Date(value).toLocaleString(locale.value, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

const candidateName = computed(() => formatPersonName(props.request.candidateFirstName, props.request.candidateLastName))

// ─── Copy link ────────────────────────────────────────────────────
const copied = ref(false)
async function copyLink() {
  try {
    await navigator.clipboard.writeText(props.request.bookingUrl)
    copied.value = true
    toast.success(t('dashboard.bookingRequests.linkCopied'))
    setTimeout(() => { copied.value = false }, 2000)
  }
  catch {
    // Clipboard unavailable (insecure context): fall back to a prompt.
    window.prompt(t('dashboard.bookingRequests.copyLink'), props.request.bookingUrl)
  }
}

// ─── Resend ───────────────────────────────────────────────────────
const resending = ref(false)
async function resend() {
  resending.value = true
  try {
    const result = await $fetch<{ success: boolean, delivery: { errorMessage: string | null } }>(`/api/interview-booking-requests/${props.request.id}/send`, { method: 'POST' })
    if (result.success) toast.success(t('dashboard.bookingRequests.resent'))
    else toast.error(t('dashboard.bookingRequests.resendFailed'), { message: result.delivery.errorMessage ?? undefined })
    emit('changed')
  }
  catch (err: any) {
    if (handlePreviewReadOnlyError(err)) return
    toast.error(t('dashboard.bookingRequests.resendFailed'), { message: err?.data?.statusMessage, statusCode: err?.data?.statusCode })
  }
  finally {
    resending.value = false
  }
}

// ─── Withdraw ─────────────────────────────────────────────────────
const showWithdraw = ref(false)
const notifyOnWithdraw = ref(true)
const withdrawing = ref(false)
async function withdraw() {
  withdrawing.value = true
  try {
    const result = await $fetch<{ delivery: { messageStatus: 'sent' | 'failed', errorMessage: string | null } | null }>(`/api/interview-booking-requests/${props.request.id}/cancel`, {
      method: 'POST',
      body: { notifyCandidate: notifyOnWithdraw.value },
    })
    showWithdraw.value = false
    if (result.delivery?.messageStatus === 'failed') {
      toast.error(t('dashboard.bookingRequests.withdrawn'), { message: result.delivery.errorMessage ?? undefined })
    }
    else {
      toast.success(
        t('dashboard.bookingRequests.withdrawn'),
        result.delivery ? t('dashboard.bookingRequests.withdrawnNotified') : t('dashboard.bookingRequests.withdrawnSilent'),
      )
    }
    emit('changed')
  }
  catch (err: any) {
    if (handlePreviewReadOnlyError(err)) return
    toast.error(t('dashboard.bookingRequests.withdrawFailed'), { message: err?.data?.statusMessage, statusCode: err?.data?.statusCode })
  }
  finally {
    withdrawing.value = false
  }
}
</script>

<template>
  <div class="rounded-xl border border-surface-200 bg-white p-4 dark:border-surface-800 dark:bg-surface-900/70">
    <div class="flex items-start justify-between gap-3">
      <div class="min-w-0">
        <div class="flex flex-wrap items-center gap-2">
          <span class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-2xs font-medium ring-1 ring-inset" :class="statusStyle.class">
            <component :is="statusStyle.icon" class="size-3" />
            {{ $t(`dashboard.bookingRequests.status.${status}`) }}
          </span>
          <h3 class="truncate text-sm font-semibold text-surface-900 dark:text-white">{{ request.title }}</h3>
        </div>
        <p v-if="showCandidate" class="mt-1 truncate text-xs text-surface-600 dark:text-surface-300">
          {{ candidateName }} · {{ request.jobTitle }}
        </p>
        <p class="mt-1 text-xs text-surface-500 dark:text-surface-400">
          {{ $t('dashboard.bookingRequests.slotsOffered', { n: request.slotCount }) }}
          · {{ request.duration }} min
          <template v-if="status === 'open'"> · {{ $t('dashboard.bookingRequests.expires', { date: formatDate(request.expiresAt) }) }}</template>
          <template v-else-if="status === 'expired'"> · {{ $t('dashboard.bookingRequests.expiredOn', { date: formatDate(request.expiresAt) }) }}</template>
          <template v-else-if="status === 'booked' && request.bookedSlot"> · {{ $t('dashboard.bookingRequests.bookedHint', { date: formatDateTime(request.bookedSlot) }) }}</template>
        </p>
        <p class="mt-0.5 text-xs" :class="request.sentAt ? 'text-surface-400 dark:text-surface-500' : 'text-danger-600 dark:text-danger-400'">
          {{ request.sentAt ? $t('dashboard.bookingRequests.sentTo', { email: request.candidateEmail }) : $t('dashboard.bookingRequests.notSent') }}
        </p>
        <div v-if="status === 'declined'" class="mt-2 rounded-lg bg-warning-50 p-2.5 text-xs text-warning-800 dark:bg-warning-950/30 dark:text-warning-200">
          <p>{{ $t('dashboard.bookingRequests.declinedHint') }}</p>
          <p v-if="request.candidateNote" class="mt-1 whitespace-pre-wrap border-t border-warning-200/60 pt-1 dark:border-warning-800/60">
            <span class="font-medium">{{ $t('dashboard.bookingRequests.candidateNote') }}:</span> {{ request.candidateNote }}
          </p>
        </div>
      </div>

      <div class="flex shrink-0 items-center gap-1">
        <template v-if="status === 'open'">
          <button type="button" class="grid size-8 place-items-center rounded-lg text-surface-400 hover:bg-surface-100 hover:text-surface-700 dark:hover:bg-surface-800 dark:hover:text-surface-200" :title="$t('dashboard.bookingRequests.copyLink')" :aria-label="$t('dashboard.bookingRequests.copyLink')" @click="copyLink">
            <Check v-if="copied" class="size-4 text-success-600" />
            <Copy v-else class="size-4" />
          </button>
          <button type="button" class="grid size-8 place-items-center rounded-lg text-surface-400 hover:bg-surface-100 hover:text-surface-700 disabled:opacity-50 dark:hover:bg-surface-800 dark:hover:text-surface-200" :title="$t('dashboard.bookingRequests.resend')" :aria-label="$t('dashboard.bookingRequests.resend')" :disabled="resending" @click="resend">
            <RefreshCw class="size-4" :class="{ 'animate-spin': resending }" />
          </button>
          <button type="button" class="grid size-8 place-items-center rounded-lg text-surface-400 hover:bg-danger-50 hover:text-danger-600 dark:hover:bg-danger-950/30" :title="$t('dashboard.bookingRequests.withdraw')" :aria-label="$t('dashboard.bookingRequests.withdraw')" @click="showWithdraw = true">
            <X class="size-4" />
          </button>
        </template>
        <NuxtLink
          v-else-if="status === 'booked' && request.interviewId"
          :to="$localePath(`/dashboard/interviews/${request.interviewId}`)"
          class="inline-flex h-8 items-center gap-1.5 rounded-lg border border-surface-200 px-2.5 text-xs font-medium text-surface-700 hover:bg-surface-50 dark:border-surface-700 dark:text-surface-300 dark:hover:bg-surface-800"
        >
          <Link2 class="size-3.5" /> {{ $t('dashboard.bookingRequests.viewInterview') }}
        </NuxtLink>
        <NuxtLink
          v-else-if="status === 'declined'"
          :to="$localePath(`/dashboard/inbox?applicationId=${request.applicationId}`)"
          class="inline-flex h-8 items-center gap-1.5 rounded-lg border border-surface-200 px-2.5 text-xs font-medium text-surface-700 hover:bg-surface-50 dark:border-surface-700 dark:text-surface-300 dark:hover:bg-surface-800"
        >
          <MessageSquare class="size-3.5" /> {{ $t('dashboard.bookingRequests.viewConversation') }}
        </NuxtLink>
      </div>
    </div>

    <Teleport to="body">
      <div v-if="showWithdraw" class="fixed inset-0 z-[80] grid place-items-center px-4" role="dialog" aria-modal="true" :aria-label="$t('dashboard.bookingRequests.withdrawTitle')">
        <button class="absolute inset-0 bg-black/45" :aria-label="$t('dashboard.bookingRequests.keep')" @click="!withdrawing && (showWithdraw = false)" />
        <section class="relative w-full max-w-md rounded-lg border border-surface-200 bg-white p-5 shadow-2xl dark:border-surface-700 dark:bg-surface-900">
          <div class="flex items-start gap-3">
            <div class="grid size-10 shrink-0 place-items-center rounded-lg bg-danger-50 text-danger-600 dark:bg-danger-950/40 dark:text-danger-400">
              <CalendarX2 class="size-5" />
            </div>
            <div class="min-w-0">
              <h2 class="text-base font-semibold text-surface-900 dark:text-white">{{ $t('dashboard.bookingRequests.withdrawTitle') }}</h2>
              <p class="mt-1.5 text-sm leading-6 text-surface-600 dark:text-surface-300">{{ $t('dashboard.bookingRequests.withdrawBody') }}</p>
              <label class="mt-3 flex items-start gap-2 text-sm text-surface-700 dark:text-surface-300">
                <input v-model="notifyOnWithdraw" type="checkbox" class="mt-0.5 size-4 rounded border-surface-300 text-brand-600 focus:ring-brand-500 dark:border-surface-600 dark:bg-surface-800" />
                <span>{{ $t('dashboard.bookingRequests.withdrawNotify') }} ({{ request.candidateEmail }})</span>
              </label>
            </div>
          </div>
          <footer class="mt-5 flex justify-end gap-2">
            <button type="button" class="h-9 rounded-lg border border-surface-300 px-3 text-sm font-medium text-surface-700 hover:bg-surface-50 disabled:opacity-50 dark:border-surface-700 dark:text-surface-300 dark:hover:bg-surface-800" :disabled="withdrawing" @click="showWithdraw = false">{{ $t('dashboard.bookingRequests.keep') }}</button>
            <button type="button" class="h-9 rounded-lg bg-danger-600 px-3 text-sm font-semibold text-white hover:bg-danger-700 disabled:opacity-50" :disabled="withdrawing" @click="withdraw">
              {{ withdrawing ? $t('dashboard.actions.updating') : $t('dashboard.bookingRequests.withdrawConfirm') }}
            </button>
          </footer>
        </section>
      </div>
    </Teleport>
  </div>
</template>
