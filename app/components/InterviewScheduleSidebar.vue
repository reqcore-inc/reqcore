<script setup lang="ts">
import {
  AlertCircle,
  Calendar,
  CalendarClock,
  CalendarDays,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Globe,
  Mail,
  MapPin,
  Plus,
  RefreshCw,
  Send,
  Users,
  X,
} from 'lucide-vue-next'
import type { Interview, InterviewDelivery, InterviewMutationResult } from '~/composables/useInterviews'
import type { BookingRequestMutationResult } from '~/composables/useInterviewBookingRequests'
import {
  INTERVIEW_BOOKING_DEFAULT_EXPIRY_DAYS,
  INTERVIEW_BOOKING_DEFAULT_MIN_NOTICE_HOURS,
  INTERVIEW_BOOKING_EXPIRY_DAYS,
  INTERVIEW_BOOKING_MAX_SLOTS,
  INTERVIEW_BOOKING_MAX_WINDOWS,
  generateBookingSlots,
  groupSlotsByDay,
  validateAvailabilityRules,
} from '~~/shared/interview-booking'

const { hasPage } = useEdition()

const { t, locale } = useI18n()

const props = withDefaults(defineProps<{
  applicationId: string
  candidateName: string
  jobTitle: string
  interview?: Interview | null
  teleportTarget?: string | HTMLElement
  /**
   * Opened from the "Interview" status transition — offer moving the candidate
   * into the interview stage without scheduling anything here (teams that book
   * interviews outside reqcore).
   */
  allowSkip?: boolean
}>(), {
  interview: null,
  teleportTarget: 'body',
  allowSkip: false,
})

const emit = defineEmits<{
  close: []
  scheduled: [createdInterview?: { id: string, googleCalendarEventLink?: string | null }]
  skip: []
}>()

const canSkip = computed(() => props.allowSkip && !props.interview)

/**
 * Two ways to schedule: the recruiter picks one time and proposes it, or the
 * recruiter offers availability and the candidate books a slot themselves.
 * Rescheduling an existing interview always uses the fixed-time form.
 */
type ScheduleMode = 'fixed' | 'self_service'
const mode = ref<ScheduleMode>('fixed')
const isRescheduling = computed(() => !!props.interview)
const isSelfService = computed(() => mode.value === 'self_service' && !isRescheduling.value)

type SavedInterview = {
  kind: 'interview'
  id: string
  googleCalendarEventLink?: string | null
  delivery: InterviewDelivery | null
}
type SavedBooking = {
  kind: 'booking'
  id: string
  bookingUrl: string
  slotCount: number
  removedSlotCount: number
  delivery: InterviewDelivery | null
}

const form = reactive({
  date: '',
  time: '10:00',
  duration: 60,
  type: 'video',
  location: '',
  interviewers: [''],
  personalNote: '',
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
})

const availability = reactive({
  startDate: '',
  endDate: '',
  weekdays: [1, 2, 3, 4, 5] as number[],
  windows: [{ start: '09:00', end: '12:00' }, { start: '13:00', end: '16:00' }],
  stepMinutes: null as number | null,
  minNoticeHours: INTERVIEW_BOOKING_DEFAULT_MIN_NOTICE_HOURS,
  excludedSlots: [] as string[],
  excludeBusy: false,
  expiresInDays: INTERVIEW_BOOKING_DEFAULT_EXPIRY_DAYS as number,
})

const errors = ref<Record<string, string>>({})
const isSubmitting = ref(false)
const isRetrying = ref(false)
const saved = ref<SavedInterview | SavedBooking | null>(null)

const interviewTypes = [
  { value: 'video', label: t('dashboard.interviews.types.video') },
  { value: 'phone', label: t('dashboard.interviews.types.phone') },
  { value: 'in_person', label: t('dashboard.interviews.types.in_person') },
  { value: 'technical', label: t('dashboard.interviews.types.technical') },
  { value: 'panel', label: t('dashboard.interviews.types.panel') },
  { value: 'take_home', label: t('dashboard.interviews.types.take_home') },
]
const durations = [15, 30, 45, 60, 90, 120]
const stepOptions = [15, 30, 45, 60]
const noticeOptions = [0, 2, 12, 24, 48]
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// Connected calendar: busy-time exclusion is offered when the plan allows it and
// the recruiter has connected a calendar. Reqcore's own interviews are always
// checked server-side regardless.
const { calendarStatus } = useCalendarIntegration()
const { hasFeature } = usePlanFeature()
const canUseCalendar = computed(() => hasFeature('calendar'))
const calendarConnected = computed(() => calendarStatus.value.connected)

function localDate(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

onMounted(() => {
  if (props.interview) {
    const scheduledAt = new Date(props.interview.scheduledAt)
    form.date = localDate(scheduledAt)
    form.time = `${String(scheduledAt.getHours()).padStart(2, '0')}:${String(scheduledAt.getMinutes()).padStart(2, '0')}`
    form.duration = props.interview.duration
    form.type = props.interview.type
    form.location = props.interview.location ?? ''
    form.interviewers = props.interview.interviewers?.length ? [...props.interview.interviewers] : ['']
    form.personalNote = props.interview.personalNote ?? ''
    form.timezone = props.interview.timezone || form.timezone
    return
  }

  const tomorrow = new Date()
  tomorrow.setDate(tomorrow.getDate() + 1)
  form.date = localDate(tomorrow)
  availability.startDate = localDate(tomorrow)
  const weekLater = new Date(tomorrow)
  weekLater.setDate(weekLater.getDate() + 6)
  availability.endDate = localDate(weekLater)
})

const formattedSchedule = computed(() => {
  if (!form.date || !form.time) return ''
  return new Date(`${form.date}T${form.time}`).toLocaleString([], {
    weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit',
  })
})

// ─── Self-service: slot preview ───────────────────────────────────
const weekdayOptions = computed(() => {
  const formatter = new Intl.DateTimeFormat(locale.value, { weekday: 'short' })
  // 2026-09-06 is a Sunday; build Mon..Sun labels from it.
  return [1, 2, 3, 4, 5, 6, 0].map(day => ({
    value: day,
    label: formatter.format(new Date(Date.UTC(2026, 8, 6 + day, 12))),
  }))
})

function toggleWeekday(day: number) {
  const index = availability.weekdays.indexOf(day)
  if (index === -1) availability.weekdays.push(day)
  else availability.weekdays.splice(index, 1)
}

const availabilityRules = computed(() => ({
  startDate: availability.startDate,
  endDate: availability.endDate,
  weekdays: availability.weekdays,
  windows: availability.windows,
  durationMinutes: form.duration,
  stepMinutes: availability.stepMinutes ?? undefined,
  timezone: form.timezone,
  minNoticeHours: availability.minNoticeHours,
}))

const availabilityErrors = computed(() => validateAvailabilityRules(availabilityRules.value))
/** Every slot the rules produce, before the recruiter's manual exclusions. */
const allPreviewSlots = computed(() => generateBookingSlots(availabilityRules.value))
const excludedSet = computed(() => new Set(availability.excludedSlots))
const offeredSlots = computed(() => allPreviewSlots.value.filter(slot => !excludedSet.value.has(slot)))
const groupedPreview = computed(() => groupSlotsByDay(allPreviewSlots.value, form.timezone, locale.value))
const slotTimeFormatter = computed(() => new Intl.DateTimeFormat(locale.value, { timeZone: form.timezone, hour: 'numeric', minute: '2-digit' }))

function toggleSlot(slot: string) {
  const index = availability.excludedSlots.indexOf(slot)
  if (index === -1) availability.excludedSlots.push(slot)
  else availability.excludedSlots.splice(index, 1)
}

function addWindow() {
  if (availability.windows.length >= INTERVIEW_BOOKING_MAX_WINDOWS) return
  const last = availability.windows[availability.windows.length - 1]
  availability.windows.push({ start: last?.end ?? '13:00', end: '17:00' })
}

function removeWindow(index: number) {
  availability.windows.splice(index, 1)
}

const manualFallbackHref = computed(() => {
  const fallback = saved.value?.delivery?.manualFallback
  if (!fallback) return '#'
  return `mailto:${encodeURIComponent(fallback.to)}?subject=${encodeURIComponent(fallback.subject)}&body=${encodeURIComponent(fallback.body)}`
})

function addInterviewer() {
  form.interviewers.push('')
}

function removeInterviewer(index: number) {
  form.interviewers.splice(index, 1)
}

function validateInterviewers(): string[] | null {
  const interviewers = form.interviewers.map(value => value.trim()).filter(Boolean)
  if (interviewers.some(value => !emailPattern.test(value))) {
    errors.value.interviewers = t('dashboard.interviewSchedule.errInterviewerEmail')
    return null
  }
  return interviewers
}

async function handleSubmit() {
  errors.value = {}
  if (isSelfService.value) return submitBookingRequest()

  const scheduledAt = new Date(`${form.date}T${form.time}`)
  if (!form.date || !form.time || Number.isNaN(scheduledAt.getTime())) {
    errors.value.schedule = t('dashboard.interviewSchedule.errDateTime')
  }
  else if (scheduledAt <= new Date()) {
    errors.value.schedule = t('dashboard.interviewSchedule.errFutureTime')
  }

  const interviewers = validateInterviewers()
  if (Object.keys(errors.value).length || !interviewers) return

  isSubmitting.value = true
  try {
    const details = {
      type: form.type,
      scheduledAt: scheduledAt.toISOString(),
      duration: form.duration,
      timezone: form.timezone,
    }
    if (props.interview) {
      const result = await $fetch<InterviewMutationResult>(`/api/interviews/${props.interview.id}`, {
        method: 'PATCH',
        body: {
          ...details,
          location: form.location.trim() || null,
          interviewers: interviewers.length ? interviewers : null,
          personalNote: form.personalNote.trim() || null,
          status: 'scheduled',
          notifyCandidate: true,
        },
      })
      saved.value = {
        kind: 'interview',
        id: props.interview.id,
        googleCalendarEventLink: props.interview.googleCalendarEventLink,
        delivery: result.delivery,
      }
    }
    else {
      const created = await $fetch<Omit<SavedInterview, 'kind'>>('/api/interviews', {
        method: 'POST',
        body: {
          applicationId: props.applicationId,
          ...details,
          location: form.location.trim() || undefined,
          interviewers: interviewers.length ? interviewers : undefined,
          personalNote: form.personalNote.trim() || undefined,
        },
      })
      saved.value = { kind: 'interview', ...created }
    }
    await refreshNuxtData('interviews')
  }
  catch (error: any) {
    errors.value.submit = error?.data?.statusMessage
      ?? t('dashboard.interviewSchedule.errSave')
  }
  finally {
    isSubmitting.value = false
  }
}

async function submitBookingRequest() {
  const interviewers = validateInterviewers()
  if (availabilityErrors.value.length) errors.value.availability = availabilityErrors.value[0]!.message
  else if (offeredSlots.value.length === 0) errors.value.availability = t('dashboard.interviewSchedule.noSlots')
  else if (offeredSlots.value.length > INTERVIEW_BOOKING_MAX_SLOTS) {
    errors.value.availability = t('dashboard.interviewSchedule.tooManySlots', { n: offeredSlots.value.length, max: INTERVIEW_BOOKING_MAX_SLOTS })
  }
  if (Object.keys(errors.value).length || !interviewers) return

  isSubmitting.value = true
  try {
    const created = await $fetch<BookingRequestMutationResult & { removedSlots: string[] }>('/api/interview-booking-requests', {
      method: 'POST',
      body: {
        applicationId: props.applicationId,
        type: form.type,
        duration: form.duration,
        timezone: form.timezone,
        location: form.location.trim() || undefined,
        interviewers: interviewers.length ? interviewers : undefined,
        personalNote: form.personalNote.trim() || undefined,
        availability: {
          startDate: availability.startDate,
          endDate: availability.endDate,
          weekdays: availability.weekdays,
          windows: availability.windows,
          stepMinutes: availability.stepMinutes ?? undefined,
          minNoticeHours: availability.minNoticeHours,
          excludedSlots: availability.excludedSlots,
        },
        excludeBusy: availability.excludeBusy && canUseCalendar.value && calendarConnected.value,
        expiresInDays: availability.expiresInDays,
      },
    })
    saved.value = {
      kind: 'booking',
      id: created.id,
      bookingUrl: created.bookingUrl,
      slotCount: created.slotCount,
      removedSlotCount: created.removedSlots?.length ?? 0,
      delivery: created.delivery,
    }
    await refreshBookingRequests()
  }
  catch (error: any) {
    errors.value.submit = error?.data?.statusMessage
      ?? t('dashboard.interviewSchedule.errSave')
  }
  finally {
    isSubmitting.value = false
  }
}

async function retryDelivery() {
  const current = saved.value
  if (!current) return

  isRetrying.value = true
  errors.value.delivery = ''
  try {
    const url = current.kind === 'booking'
      ? `/api/interview-booking-requests/${current.id}/send`
      : `/api/interviews/${current.id}/send-invitation`
    const result = await $fetch<{ success: boolean, delivery: InterviewDelivery }>(url, { method: 'POST' })
    saved.value = { ...current, delivery: result.delivery }
    if (current.kind === 'booking') await refreshBookingRequests()
    else await refreshNuxtData('interviews')
  }
  catch (error: any) {
    errors.value.delivery = error?.data?.statusMessage ?? t('dashboard.interviewSchedule.errRetry')
  }
  finally {
    isRetrying.value = false
  }
}

const linkCopied = ref(false)
async function copyBookingLink() {
  if (saved.value?.kind !== 'booking') return
  try {
    await navigator.clipboard.writeText(saved.value.bookingUrl)
    linkCopied.value = true
    setTimeout(() => { linkCopied.value = false }, 2000)
  }
  catch {
    window.prompt(t('dashboard.interviewSchedule.copyBookingLink'), saved.value.bookingUrl)
  }
}

const savedSent = computed(() => saved.value?.delivery?.messageStatus === 'sent')

const savedHeading = computed(() => {
  if (!saved.value) return ''
  if (saved.value.kind === 'booking') return t('dashboard.interviewSchedule.bookingRequestCreated')
  return isRescheduling.value ? t('dashboard.interviewSchedule.rescheduled') : t('dashboard.interviewSchedule.scheduled')
})

const savedTitle = computed(() => {
  if (!saved.value) return ''
  if (saved.value.kind === 'booking') {
    return savedSent.value ? t('dashboard.interviewSchedule.bookingLinkSent') : t('dashboard.interviewSchedule.bookingSavedNotSent')
  }
  if (savedSent.value) return isRescheduling.value ? t('dashboard.interviewSchedule.updateSent') : t('dashboard.interviewSchedule.proposalSent')
  return isRescheduling.value ? t('dashboard.interviewSchedule.rescheduledNotSent') : t('dashboard.interviewSchedule.savedNotSent')
})

function finish() {
  const current = saved.value
  emit('scheduled', current?.kind === 'interview' ? { id: current.id, googleCalendarEventLink: current.googleCalendarEventLink } : undefined)
}

const inputClass = 'h-10 min-w-0 rounded-lg border border-surface-300 bg-white px-3 text-sm text-surface-900 focus:border-brand-500 focus:outline-none dark:border-surface-700 dark:bg-surface-800 dark:text-white'
</script>

<template>
  <Teleport :to="teleportTarget">
    <div class="fixed inset-0 z-[70] flex justify-end">
      <button class="absolute inset-0 bg-black/45" :aria-label="$t('dashboard.interviewSchedule.ariaCloseScheduling')" @click="saved ? finish() : emit('close')" />

      <section class="relative flex h-full w-full max-w-xl flex-col border-l border-surface-200 bg-white shadow-2xl dark:border-surface-800 dark:bg-surface-900">
        <header class="flex shrink-0 items-start justify-between border-b border-surface-200 px-5 py-4 dark:border-surface-800">
          <div class="min-w-0">
            <div class="flex items-center gap-2">
              <Calendar class="size-4 text-brand-600 dark:text-brand-400" />
              <h2 class="text-base font-semibold text-surface-900 dark:text-white">
                {{ saved
                  ? savedHeading
                  : isRescheduling ? $t('dashboard.interviewSchedule.rescheduleTitle') : $t('dashboard.interviewSchedule.scheduleTitle') }}
              </h2>
            </div>
            <p class="mt-1 truncate text-sm text-surface-500 dark:text-surface-400">
              {{ candidateName }} · {{ jobTitle }}
            </p>
          </div>
          <button
            type="button"
            class="grid size-8 shrink-0 place-items-center rounded-lg text-surface-400 hover:bg-surface-100 hover:text-surface-700 dark:hover:bg-surface-800 dark:hover:text-surface-200"
            :aria-label="$t('dashboard.interviewSchedule.close')"
            @click="saved ? finish() : emit('close')"
          >
            <X class="size-4" />
          </button>
        </header>

        <template v-if="saved">
          <div class="flex flex-1 flex-col items-center justify-center overflow-y-auto px-6 py-10 text-center">
            <div
              class="grid size-12 place-items-center rounded-lg"
              :class="savedSent
                ? 'bg-success-50 text-success-600 dark:bg-success-950/40 dark:text-success-400'
                : 'bg-warning-50 text-warning-700 dark:bg-warning-950/40 dark:text-warning-400'"
            >
              <CheckCircle2 v-if="savedSent" class="size-6" />
              <AlertCircle v-else class="size-6" />
            </div>

            <h3 class="mt-4 text-lg font-semibold text-surface-900 dark:text-white">{{ savedTitle }}</h3>
            <p class="mt-2 max-w-sm text-sm leading-6 text-surface-500 dark:text-surface-400">
              <template v-if="savedSent && saved.kind === 'booking'">
                {{ $t('dashboard.interviewSchedule.bookingLinkSentBody') }}
              </template>
              <template v-else-if="savedSent">
                The {{ isRescheduling ? 'update' : 'proposal' }} is in the candidate conversation with a calendar invitation attached.
              </template>
              <template v-else>
                {{ saved.delivery?.errorMessage ?? $t('dashboard.interviewSchedule.savedNoNotification') }}
              </template>
            </p>
            <p v-if="saved.kind === 'booking' && saved.removedSlotCount > 0" class="mt-2 max-w-sm text-xs text-surface-400 dark:text-surface-500">
              {{ $t('dashboard.interviewSchedule.removedSlots', { n: saved.removedSlotCount }) }}
            </p>
            <p v-if="errors.delivery" class="mt-3 max-w-sm text-sm text-danger-600 dark:text-danger-400">
              {{ errors.delivery }}
            </p>

            <div class="mt-6 flex w-full max-w-sm flex-col gap-2">
              <button
                v-if="!savedSent && saved.delivery?.errorCode !== 'candidate_message_limit'"
                type="button"
                :disabled="isRetrying"
                class="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
                @click="retryDelivery"
              >
                <RefreshCw class="size-4" :class="{ 'animate-spin': isRetrying }" />
                {{ isRetrying ? $t('dashboard.actions.retrying') : $t('dashboard.interviewSchedule.retryNotification') }}
              </button>
              <NuxtLink
                v-if="saved.delivery?.errorCode === 'candidate_message_limit'"
                :to="$localePath('/dashboard/settings/billing')"
                class="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700"
              >
                {{ $t('dashboard.interviewSchedule.upgradeTitle') }}
                <ExternalLink class="size-4" />
              </NuxtLink>
              <button
                v-if="saved.kind === 'booking'"
                type="button"
                class="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-surface-300 px-4 text-sm font-medium text-surface-700 hover:bg-surface-50 dark:border-surface-700 dark:text-surface-300 dark:hover:bg-surface-800"
                @click="copyBookingLink"
              >
                <Check v-if="linkCopied" class="size-4 text-success-600" />
                <Copy v-else class="size-4" />
                {{ linkCopied ? $t('dashboard.interviewSchedule.bookingLinkCopied') : $t('dashboard.interviewSchedule.copyBookingLink') }}
              </button>
              <a
                v-if="saved.delivery?.manualFallback"
                :href="manualFallbackHref"
                class="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-surface-300 px-4 text-sm font-medium text-surface-700 hover:bg-surface-50 dark:border-surface-700 dark:text-surface-300 dark:hover:bg-surface-800"
              >
                <Mail class="size-4" />
                {{ $t('dashboard.interviewSchedule.openManualEmail') }}
              </a>
              <NuxtLink
                :to="$localePath(`/dashboard/inbox?applicationId=${applicationId}`)"
                class="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-surface-300 px-4 text-sm font-medium text-surface-700 hover:bg-surface-50 dark:border-surface-700 dark:text-surface-300 dark:hover:bg-surface-800"
              >
                {{ $t('dashboard.interviewSchedule.viewConversation') }}
              </NuxtLink>
            </div>
          </div>

          <footer class="shrink-0 border-t border-surface-200 p-4 dark:border-surface-800">
            <button type="button" class="h-10 w-full rounded-lg bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700" @click="finish">
              {{ $t('dashboard.interviewSchedule.done') }}
            </button>
          </footer>
        </template>

        <template v-else>
          <form class="flex min-h-0 flex-1 flex-col" @submit.prevent="handleSubmit">
            <div class="flex-1 space-y-5 overflow-y-auto px-5 py-5">
              <div v-if="errors.submit" class="flex gap-2 rounded-lg border border-danger-200 bg-danger-50 p-3 text-sm text-danger-700 dark:border-danger-900 dark:bg-danger-950/30 dark:text-danger-300">
                <AlertCircle class="mt-0.5 size-4 shrink-0" />
                {{ errors.submit }}
              </div>

              <!-- Mode -->
              <div v-if="!isRescheduling" class="grid grid-cols-2 gap-2" role="radiogroup" :aria-label="$t('dashboard.interviewSchedule.scheduleTitle')">
                <button
                  v-for="option in ([
                    { value: 'fixed', icon: Calendar, label: $t('dashboard.interviewSchedule.modePick'), hint: $t('dashboard.interviewSchedule.modePickHint') },
                    { value: 'self_service', icon: CalendarClock, label: $t('dashboard.interviewSchedule.modeSelfService'), hint: $t('dashboard.interviewSchedule.modeSelfServiceHint') },
                  ] as const)"
                  :key="option.value"
                  type="button"
                  role="radio"
                  :aria-checked="mode === option.value"
                  class="rounded-lg border p-3 text-left transition-colors"
                  :class="mode === option.value
                    ? 'border-brand-500 bg-brand-50 dark:border-brand-400 dark:bg-brand-950/40'
                    : 'border-surface-200 hover:border-surface-300 dark:border-surface-700 dark:hover:border-surface-600'"
                  @click="mode = option.value"
                >
                  <div class="flex items-center gap-2 text-sm font-medium" :class="mode === option.value ? 'text-brand-700 dark:text-brand-300' : 'text-surface-800 dark:text-surface-200'">
                    <component :is="option.icon" class="size-4" />
                    {{ option.label }}
                  </div>
                  <p class="mt-1 text-xs leading-5 text-surface-500 dark:text-surface-400">{{ option.hint }}</p>
                </button>
              </div>

              <!-- Fixed time -->
              <fieldset v-if="!isSelfService">
                <legend class="mb-2 flex items-center gap-2 text-sm font-medium text-surface-700 dark:text-surface-300">
                  <Calendar class="size-4 text-surface-400" /> {{ $t('dashboard.interviewSchedule.dateAndTime') }}
                </legend>
                <div class="grid grid-cols-2 gap-3">
                  <input v-model="form.date" type="date" required :class="inputClass" />
                  <input v-model="form.time" type="time" required :class="inputClass" />
                </div>
                <p v-if="errors.schedule" class="mt-1.5 text-xs text-danger-600 dark:text-danger-400">{{ errors.schedule }}</p>
                <p class="mt-2 flex items-center gap-1.5 text-xs text-surface-400 dark:text-surface-500">
                  <Globe class="size-3.5" /> {{ form.timezone }}
                </p>
              </fieldset>

              <!-- Self-service availability -->
              <fieldset v-else class="space-y-4 rounded-lg border border-surface-200 p-4 dark:border-surface-700">
                <legend class="flex items-center gap-2 px-1 text-sm font-medium text-surface-700 dark:text-surface-300">
                  <CalendarDays class="size-4 text-surface-400" /> {{ $t('dashboard.interviewSchedule.availability') }}
                </legend>

                <div class="grid grid-cols-2 gap-3">
                  <label class="block">
                    <span class="mb-1 block text-xs font-medium text-surface-500">{{ $t('dashboard.interviewSchedule.from') }}</span>
                    <input v-model="availability.startDate" type="date" required class="w-full" :class="inputClass" />
                  </label>
                  <label class="block">
                    <span class="mb-1 block text-xs font-medium text-surface-500">{{ $t('dashboard.interviewSchedule.to') }}</span>
                    <input v-model="availability.endDate" type="date" required class="w-full" :class="inputClass" />
                  </label>
                </div>

                <div>
                  <span class="mb-1.5 block text-xs font-medium text-surface-500">{{ $t('dashboard.interviewSchedule.weekdays') }}</span>
                  <div class="flex flex-wrap gap-1.5">
                    <button
                      v-for="day in weekdayOptions"
                      :key="day.value"
                      type="button"
                      :aria-pressed="availability.weekdays.includes(day.value)"
                      class="h-8 min-w-11 rounded-lg border px-2 text-xs font-medium transition-colors"
                      :class="availability.weekdays.includes(day.value)
                        ? 'border-brand-500 bg-brand-600 text-white'
                        : 'border-surface-300 text-surface-600 hover:border-surface-400 dark:border-surface-700 dark:text-surface-300'"
                      @click="toggleWeekday(day.value)"
                    >
                      {{ day.label }}
                    </button>
                  </div>
                </div>

                <div>
                  <div class="mb-1.5 flex items-center justify-between">
                    <span class="text-xs font-medium text-surface-500">{{ $t('dashboard.interviewSchedule.timeWindows') }}</span>
                    <button v-if="availability.windows.length < INTERVIEW_BOOKING_MAX_WINDOWS" type="button" class="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-brand-600 hover:bg-brand-50 dark:text-brand-400 dark:hover:bg-brand-950/30" @click="addWindow">
                      <Plus class="size-3.5" /> {{ $t('dashboard.interviewSchedule.addWindow') }}
                    </button>
                  </div>
                  <div class="space-y-2">
                    <div v-for="(window, index) in availability.windows" :key="index" class="flex items-center gap-2">
                      <input v-model="window.start" type="time" required class="flex-1" :class="inputClass" />
                      <span class="text-xs text-surface-400">–</span>
                      <input v-model="window.end" type="time" required class="flex-1" :class="inputClass" />
                      <button v-if="availability.windows.length > 1" type="button" class="grid size-10 shrink-0 place-items-center rounded-lg text-surface-400 hover:bg-danger-50 hover:text-danger-600 dark:hover:bg-danger-950/30" :aria-label="$t('dashboard.interviewSchedule.ariaRemoveWindow')" @click="removeWindow(index)">
                        <X class="size-4" />
                      </button>
                    </div>
                  </div>
                </div>

                <div class="grid grid-cols-2 gap-3">
                  <label class="block">
                    <span class="mb-1 block text-xs font-medium text-surface-500">{{ $t('dashboard.interviewSchedule.slotSpacing') }}</span>
                    <select v-model="availability.stepMinutes" class="w-full" :class="inputClass">
                      <option :value="null">{{ $t('dashboard.interviewSchedule.spacingSameAsDuration') }}</option>
                      <option v-for="step in stepOptions" :key="step" :value="step">{{ $t('dashboard.interviewSchedule.everyMinutes', { n: step }) }}</option>
                    </select>
                  </label>
                  <label class="block">
                    <span class="mb-1 block text-xs font-medium text-surface-500">{{ $t('dashboard.interviewSchedule.minNotice') }}</span>
                    <select v-model="availability.minNoticeHours" class="w-full" :class="inputClass">
                      <option v-for="hours in noticeOptions" :key="hours" :value="hours">{{ $t('dashboard.interviewSchedule.hours', { n: hours }, hours) }}</option>
                    </select>
                  </label>
                </div>

                <label class="block">
                  <span class="mb-1 block text-xs font-medium text-surface-500">{{ $t('dashboard.interviewSchedule.linkValid') }}</span>
                  <select v-model="availability.expiresInDays" class="w-full" :class="inputClass">
                    <option v-for="days in INTERVIEW_BOOKING_EXPIRY_DAYS" :key="days" :value="days">{{ $t('dashboard.interviewSchedule.days', { n: days }) }}</option>
                  </select>
                </label>

                <div class="rounded-lg bg-surface-50 p-3 dark:bg-surface-800/60">
                  <label class="flex items-start gap-2 text-sm text-surface-700 dark:text-surface-300" :class="{ 'opacity-60': !canUseCalendar || !calendarConnected }">
                    <input v-model="availability.excludeBusy" type="checkbox" :disabled="!canUseCalendar || !calendarConnected" class="mt-0.5 size-4 rounded border-surface-300 text-brand-600 focus:ring-brand-500 dark:border-surface-600 dark:bg-surface-800" />
                    <span>{{ $t('dashboard.interviewSchedule.excludeBusy') }}</span>
                  </label>
                  <p class="mt-1.5 pl-6 text-xs text-surface-500 dark:text-surface-400">
                    <template v-if="!canUseCalendar">{{ $t('dashboard.interviewSchedule.excludeBusyUpgrade') }}</template>
                    <template v-else-if="!calendarConnected">
                      {{ $t('dashboard.interviewSchedule.excludeBusyConnect') }}
                      <NuxtLink v-if="hasPage('/dashboard/settings/integrations')" :to="$localePath('/dashboard/settings/integrations')" class="underline">{{ $t('dashboard.interviewSchedule.excludeBusyConnectLink') }}</NuxtLink>
                    </template>
                    <template v-else>{{ $t('dashboard.interviewSchedule.excludeBusyHint') }}</template>
                  </p>
                </div>

                <!-- Preview -->
                <div>
                  <div class="mb-1.5 flex items-center justify-between gap-2">
                    <span class="text-xs font-medium" :class="offeredSlots.length > INTERVIEW_BOOKING_MAX_SLOTS ? 'text-danger-600 dark:text-danger-400' : 'text-surface-500'">
                      {{ $t('dashboard.interviewSchedule.slotsPreview', { n: offeredSlots.length }) }}
                      <template v-if="offeredSlots.length > INTERVIEW_BOOKING_MAX_SLOTS"> · max {{ INTERVIEW_BOOKING_MAX_SLOTS }}</template>
                    </span>
                    <button v-if="availability.excludedSlots.length" type="button" class="text-xs font-medium text-brand-600 hover:underline dark:text-brand-400" @click="availability.excludedSlots = []">
                      {{ $t('dashboard.interviewSchedule.restoreSlots') }}
                    </button>
                  </div>
                  <p v-if="availabilityErrors.length" class="text-xs text-danger-600 dark:text-danger-400">{{ availabilityErrors[0]!.message }}</p>
                  <p v-else-if="allPreviewSlots.length === 0" class="text-xs text-warning-700 dark:text-warning-400">{{ $t('dashboard.interviewSchedule.noSlots') }}</p>
                  <div v-else class="max-h-56 space-y-2 overflow-y-auto rounded-lg border border-surface-200 p-2 dark:border-surface-700">
                    <div v-for="group in groupedPreview" :key="group.key">
                      <p class="mb-1 text-2xs font-semibold uppercase tracking-wide text-surface-400">{{ group.label }}</p>
                      <div class="flex flex-wrap gap-1">
                        <button
                          v-for="slot in group.slots"
                          :key="slot"
                          type="button"
                          :aria-pressed="!excludedSet.has(slot)"
                          class="rounded-md border px-2 py-1 text-2xs font-medium transition-colors"
                          :class="excludedSet.has(slot)
                            ? 'border-dashed border-surface-300 text-surface-400 line-through dark:border-surface-700'
                            : 'border-brand-200 bg-brand-50 text-brand-700 hover:border-brand-400 dark:border-brand-800 dark:bg-brand-950/40 dark:text-brand-300'"
                          @click="toggleSlot(slot)"
                        >
                          {{ slotTimeFormatter.format(new Date(slot)) }}
                        </button>
                      </div>
                    </div>
                  </div>
                  <p v-if="allPreviewSlots.length" class="mt-1 text-2xs text-surface-400">{{ $t('dashboard.interviewSchedule.slotsPreviewHint') }}</p>
                  <p v-if="errors.availability" class="mt-1.5 text-xs text-danger-600 dark:text-danger-400">{{ errors.availability }}</p>
                </div>
                <p class="flex items-center gap-1.5 text-xs text-surface-400 dark:text-surface-500">
                  <Globe class="size-3.5" /> {{ form.timezone }}
                </p>
              </fieldset>

              <div>
                <label for="interview-duration" class="mb-2 flex items-center gap-2 text-sm font-medium text-surface-700 dark:text-surface-300">
                  <Clock class="size-4 text-surface-400" /> {{ $t('dashboard.interviewSchedule.duration') }}
                </label>
                <select id="interview-duration" v-model="form.duration" class="w-full" :class="inputClass">
                  <option v-for="duration in durations" :key="duration" :value="duration">{{ duration }} minutes</option>
                </select>
              </div>

              <div class="grid gap-4 sm:grid-cols-2">
                <div>
                  <label for="interview-type" class="mb-2 block text-sm font-medium text-surface-700 dark:text-surface-300">{{ $t('dashboard.interviewSchedule.format') }}</label>
                  <select id="interview-type" v-model="form.type" class="w-full" :class="inputClass">
                    <option v-for="type in interviewTypes" :key="type.value" :value="type.value">{{ type.label }}</option>
                  </select>
                </div>
                <div>
                  <label for="interview-location" class="mb-2 flex items-center gap-2 text-sm font-medium text-surface-700 dark:text-surface-300">
                    <MapPin class="size-4 text-surface-400" /> {{ $t('dashboard.interviewSchedule.location') }}
                  </label>
                  <input id="interview-location" v-model="form.location" type="text" maxlength="500" :placeholder="$t('dashboard.interviewSchedule.phLocation')" class="w-full placeholder:text-surface-400" :class="inputClass" />
                </div>
              </div>

              <div>
                <div class="mb-2 flex items-center justify-between">
                  <label class="flex items-center gap-2 text-sm font-medium text-surface-700 dark:text-surface-300">
                    <Users class="size-4 text-surface-400" /> {{ $t('dashboard.interviewSchedule.interviewers') }}
                  </label>
                  <button type="button" class="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-brand-600 hover:bg-brand-50 dark:text-brand-400 dark:hover:bg-brand-950/30" @click="addInterviewer">
                    <Plus class="size-3.5" /> {{ $t('dashboard.interviewSchedule.add') }}
                  </button>
                </div>
                <div class="space-y-2">
                  <div v-for="(_, index) in form.interviewers" :key="index" class="flex gap-2">
                    <input v-model="form.interviewers[index]" type="email" :placeholder="$t('dashboard.interviewSchedule.phInterviewerEmail')" class="flex-1 placeholder:text-surface-400" :class="inputClass" />
                    <button v-if="form.interviewers.length > 1" type="button" class="grid size-10 place-items-center rounded-lg text-surface-400 hover:bg-danger-50 hover:text-danger-600 dark:hover:bg-danger-950/30" :aria-label="$t('dashboard.interviewSchedule.ariaRemoveInterviewer')" @click="removeInterviewer(index)">
                      <X class="size-4" />
                    </button>
                  </div>
                </div>
                <p v-if="errors.interviewers" class="mt-1.5 text-xs text-danger-600 dark:text-danger-400">{{ errors.interviewers }}</p>
              </div>

              <div>
                <label for="personal-note" class="mb-2 block text-sm font-medium text-surface-700 dark:text-surface-300">{{ $t('dashboard.interviewSchedule.personalNote') }} <span class="font-normal text-surface-400">{{ $t('dashboard.interviewSchedule.optional') }}</span></label>
                <textarea id="personal-note" v-model="form.personalNote" rows="3" maxlength="5000" :placeholder="$t('dashboard.interviewSchedule.phNote')" class="w-full resize-y rounded-lg border border-surface-300 bg-white px-3 py-2 text-sm text-surface-900 placeholder:text-surface-400 focus:border-brand-500 focus:outline-none dark:border-surface-700 dark:bg-surface-800 dark:text-white" />
              </div>
            </div>

            <footer class="shrink-0 border-t border-surface-200 px-5 py-4 dark:border-surface-800">
              <p v-if="isSelfService" class="mb-3 truncate text-xs text-surface-500 dark:text-surface-400">
                {{ $t('dashboard.interviewSchedule.slotsPreview', { n: offeredSlots.length }) }} · {{ form.duration }} min
              </p>
              <p v-else-if="formattedSchedule" class="mb-3 truncate text-xs text-surface-500 dark:text-surface-400">{{ formattedSchedule }} · {{ form.duration }} min</p>
              <button
                v-if="canSkip"
                type="button"
                class="mb-3 w-full rounded-lg px-4 py-2 text-sm font-medium text-surface-500 hover:bg-surface-50 hover:text-surface-700 disabled:opacity-50 dark:text-surface-400 dark:hover:bg-surface-800 dark:hover:text-surface-200"
                :disabled="isSubmitting"
                @click="emit('skip')"
              >
                {{ $t('dashboard.interviewSchedule.skip') }}
              </button>
              <div class="flex gap-3">
                <button type="button" class="h-10 flex-1 rounded-lg border border-surface-300 px-4 text-sm font-medium text-surface-700 hover:bg-surface-50 dark:border-surface-700 dark:text-surface-300 dark:hover:bg-surface-800" :disabled="isSubmitting" @click="emit('close')">{{ $t('dashboard.interviewSchedule.cancel') }}</button>
                <button type="submit" class="inline-flex h-10 flex-[1.5] items-center justify-center gap-2 rounded-lg bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50" :disabled="isSubmitting">
                  <RefreshCw v-if="isSubmitting" class="size-4 animate-spin" />
                  <Send v-else class="size-4" />
                  {{ isSubmitting
                    ? $t('dashboard.actions.sending')
                    : isSelfService
                      ? $t('dashboard.interviewSchedule.sendBookingLink')
                      : isRescheduling ? $t('dashboard.interviewSchedule.rescheduleAndSend') : $t('dashboard.interviewSchedule.sendProposal') }}
                </button>
              </div>
            </footer>
          </form>
        </template>
      </section>
    </div>
  </Teleport>
</template>
