<script setup lang="ts">
import { AlertCircle, CalendarCheck, CalendarX2, Check, ChevronLeft, ChevronRight, Clock, Globe, Loader2, MapPin, Video } from 'lucide-vue-next'
import type { Component } from 'vue'
import { groupSlotsByDay } from '~~/shared/interview-booking'

/**
 * The candidate-facing booking page.
 *
 * Unauthenticated by design: the signed token in the URL is the credential.
 * Times are shown in the candidate's own timezone (detected, changeable) and
 * the list is what the server still considers available, so a slot another
 * candidate just took disappears on reload rather than failing on submit.
 *
 * Layout is the scheduling-tool convention candidates already know: what the
 * interview is on the left, a month calendar in the middle, and the times for
 * the day they picked on the right.
 */
definePageMeta({
  layout: 'public',
  wide: true,
})

type BookingPageStatus = 'open' | 'booked' | 'declined' | 'cancelled' | 'expired'

interface BookingPageData {
  status: BookingPageStatus
  request: {
    title: string
    type: string
    duration: number
    location: string | null
    personalNote: string | null
    timezone: string
    expiresAt: string
  }
  slots: string[]
  booked: { scheduledAt: string, duration: number, location: string | null, type: string, status: string } | null
  candidate: { firstName: string }
  jobTitle: string
  organizationName: string | null
}

const route = useRoute()
const { t, locale } = useI18n()
const token = computed(() => (typeof route.query.token === 'string' ? route.query.token : ''))

const { data, error: fetchError, refresh } = await useFetch<BookingPageData>('/api/public/interviews/book', {
  query: { token },
  immediate: !!token.value,
})

useHead({ title: () => t('interviewBooking.metaTitle') })

// ─── Timezone ─────────────────────────────────────────────────────
const detectedZone = import.meta.client ? Intl.DateTimeFormat().resolvedOptions().timeZone : ''
const timezone = ref(detectedZone || data.value?.request.timezone || 'UTC')
watch(data, (value) => {
  if (!detectedZone && value?.request.timezone) timezone.value = value.request.timezone
}, { immediate: true })

const timezoneOptions = computed(() => {
  const base = new Set<string>([timezone.value])
  if (data.value?.request.timezone) base.add(data.value.request.timezone)
  const supported = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : []
  for (const zone of supported) base.add(zone)
  return [...base]
})

/** Current offset next to the zone name, so "is that my time?" needs no guessing. */
const timezoneNow = computed(() => new Intl.DateTimeFormat(locale.value, {
  timeZone: timezone.value, hour: '2-digit', minute: '2-digit', hour12: false,
}).format(new Date()))

// ─── Slots ────────────────────────────────────────────────────────
const slots = computed(() => data.value?.slots ?? [])
const groupedSlots = computed(() => groupSlotsByDay(slots.value, timezone.value, locale.value))
/** `YYYY-MM-DD` in the displayed timezone → that day's slots. Drives the calendar. */
const slotsByDay = computed(() => new Map(groupedSlots.value.map(group => [group.key, group])))

const timeFormatter = computed(() => new Intl.DateTimeFormat(locale.value, {
  timeZone: timezone.value, hour: 'numeric', minute: '2-digit',
}))
const fullFormatter = computed(() => new Intl.DateTimeFormat(locale.value, {
  timeZone: timezone.value, weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit',
}))

function formatTime(slot: string) {
  return timeFormatter.value.format(new Date(slot))
}
function formatFull(slot: string) {
  return fullFormatter.value.format(new Date(slot))
}

const typeLabels = computed<Record<string, string>>(() => ({
  video: t('interviewBooking.types.video'),
  phone: t('interviewBooking.types.phone'),
  in_person: t('interviewBooking.types.in_person'),
  technical: t('interviewBooking.types.technical'),
  panel: t('interviewBooking.types.panel'),
  take_home: t('interviewBooking.types.take_home'),
}))

// ─── Calendar ─────────────────────────────────────────────────────
/** Calendar cells are pure `YYYY-MM-DD` arithmetic — the timezone work already
 *  happened when the slots were grouped into day keys. */
function monthKeyOf(year: number, month: number) {
  const probe = new Date(Date.UTC(year, month, 1))
  return `${probe.getUTCFullYear()}-${String(probe.getUTCMonth() + 1).padStart(2, '0')}`
}

const todayKey = computed(() => new Intl.DateTimeFormat('en-CA', {
  timeZone: timezone.value, year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date()))

const selectedDay = ref<string | null>(null)
watch(groupedSlots, (groups) => {
  if (!groups.length) {
    selectedDay.value = null
    return
  }
  // Re-pick when the day the candidate was looking at ran out of slots.
  if (!selectedDay.value || !groups.some(group => group.key === selectedDay.value)) {
    selectedDay.value = groups[0]!.key
  }
}, { immediate: true })

const visibleMonth = ref(selectedDay.value?.slice(0, 7) ?? todayKey.value.slice(0, 7))
watch(selectedDay, (day) => {
  if (day) visibleMonth.value = day.slice(0, 7)
})

const firstSlotMonth = computed(() => groupedSlots.value[0]?.key.slice(0, 7) ?? visibleMonth.value)
const lastSlotMonth = computed(() => groupedSlots.value.at(-1)?.key.slice(0, 7) ?? visibleMonth.value)
// `YYYY-MM` strings compare chronologically, so no date maths needed here.
const canGoPrev = computed(() => visibleMonth.value > firstSlotMonth.value)
const canGoNext = computed(() => visibleMonth.value < lastSlotMonth.value)

function shiftMonth(delta: number) {
  const [year, month] = visibleMonth.value.split('-').map(Number) as [number, number]
  visibleMonth.value = monthKeyOf(year, month - 1 + delta)
}

const monthLabel = computed(() => {
  const [year, month] = visibleMonth.value.split('-').map(Number) as [number, number]
  return new Intl.DateTimeFormat(locale.value, { timeZone: 'UTC', month: 'long', year: 'numeric' })
    .format(new Date(Date.UTC(year, month - 1, 1)))
})

/** Monday-first, matching how both Norwegian and European candidates read a month. */
const weekdayLabels = computed(() => {
  const formatter = new Intl.DateTimeFormat(locale.value, { timeZone: 'UTC', weekday: 'short' })
  return Array.from({ length: 7 }, (_, index) => formatter.format(new Date(Date.UTC(2024, 0, 1 + index))))
})

interface CalendarCell {
  key: string
  day: number
  available: boolean
  isToday: boolean
}

const calendarCells = computed<Array<CalendarCell | null>>(() => {
  const [year, month] = visibleMonth.value.split('-').map(Number) as [number, number]
  const lead = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const cells: Array<CalendarCell | null> = Array.from({ length: lead }, () => null)
  for (let day = 1; day <= daysInMonth; day++) {
    const key = `${visibleMonth.value}-${String(day).padStart(2, '0')}`
    cells.push({ key, day, available: slotsByDay.value.has(key), isToday: key === todayKey.value })
  }
  return cells
})

const selectedGroup = computed(() => (selectedDay.value ? slotsByDay.value.get(selectedDay.value) ?? null : null))

// ─── Actions ─────────────────────────────────────────────────────
const selectedSlot = ref<string | null>(null)
const submitting = ref(false)
const submitError = ref('')
const outcome = ref<'booked' | 'declined' | null>(null)
const bookedAt = ref<string | null>(null)
const confirmationSent = ref(true)
const showNoneForm = ref(false)
const noneNote = ref('')

watch(slots, (list) => {
  if (selectedSlot.value && !list.includes(selectedSlot.value)) selectedSlot.value = null
})
watch(selectedDay, () => {
  selectedSlot.value = null
})

function errorMessage(err: unknown): { message: string, code?: string, slots?: string[] } {
  const payload = err && typeof err === 'object' && 'data' in err
    ? (err as { data?: { statusMessage?: string, data?: { code?: string, slots?: string[] } } }).data
    : undefined
  return {
    message: payload?.statusMessage || t('interviewBooking.genericError'),
    code: payload?.data?.code,
    slots: payload?.data?.slots,
  }
}

async function book() {
  if (!token.value || !selectedSlot.value) return
  submitting.value = true
  submitError.value = ''
  try {
    const result = await $fetch<{ success: boolean, outcome: 'booked', interview: { scheduledAt: string }, confirmationSent: boolean }>('/api/public/interviews/book', {
      method: 'POST',
      body: { token: token.value, action: 'book', slot: selectedSlot.value, timezone: timezone.value },
    })
    bookedAt.value = result.interview.scheduledAt
    confirmationSent.value = result.confirmationSent
    outcome.value = 'booked'
  }
  catch (err) {
    const parsed = errorMessage(err)
    if (parsed.code === 'SLOT_UNAVAILABLE') {
      submitError.value = t('interviewBooking.slotTaken')
      selectedSlot.value = null
      await refresh()
    }
    else if (parsed.code === 'BOOKING_CLOSED') {
      await refresh()
    }
    else {
      submitError.value = parsed.message
    }
  }
  finally {
    submitting.value = false
  }
}

async function sendNoneWork() {
  if (!token.value) return
  submitting.value = true
  submitError.value = ''
  try {
    await $fetch('/api/public/interviews/book', {
      method: 'POST',
      body: { token: token.value, action: 'none', note: noneNote.value.trim() || undefined },
    })
    outcome.value = 'declined'
  }
  catch (err) {
    const parsed = errorMessage(err)
    if (parsed.code === 'BOOKING_CLOSED') await refresh()
    else submitError.value = parsed.message
  }
  finally {
    submitting.value = false
  }
}

// ─── Terminal states ─────────────────────────────────────────────
/** Everything that replaces the picker with a single message, in priority order. */
type StatusTone = 'error' | 'success' | 'info' | 'neutral' | 'warning'

const STATUS_TONES: Record<StatusTone, string> = {
  error: 'bg-red-100 text-red-600 dark:bg-red-900/30 dark:text-red-400',
  success: 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400',
  info: 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400',
  neutral: 'bg-surface-100 text-surface-500 dark:bg-surface-800 dark:text-surface-400',
  warning: 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400',
}

const statusView = computed<{ icon: Component, tone: StatusTone, title: string, body: string, time?: string | null } | null>(() => {
  if (!token.value) {
    return { icon: AlertCircle, tone: 'error', title: t('interviewBooking.invalidTitle'), body: t('interviewBooking.invalidBody') }
  }
  if (fetchError.value) {
    const expired = fetchError.value.statusCode === 400
    return {
      icon: AlertCircle,
      tone: 'error',
      title: expired ? t('interviewBooking.expiredTitle') : t('interviewBooking.errorTitle'),
      body: expired ? t('interviewBooking.expiredBody') : t('interviewBooking.errorBody'),
    }
  }
  if (outcome.value === 'booked') {
    return {
      icon: CalendarCheck,
      tone: 'success',
      title: t('interviewBooking.bookedTitle'),
      body: confirmationSent.value ? t('interviewBooking.bookedBody') : t('interviewBooking.bookedBodyNoEmail'),
      time: bookedAt.value,
    }
  }
  if (outcome.value === 'declined') {
    return { icon: Check, tone: 'info', title: t('interviewBooking.declinedTitle'), body: t('interviewBooking.declinedBody') }
  }

  switch (data.value?.status) {
    case 'booked':
      return {
        icon: CalendarCheck,
        tone: 'success',
        title: t('interviewBooking.bookedTitle'),
        body: t('interviewBooking.alreadyBookedBody'),
        time: data.value.booked?.scheduledAt ?? null,
      }
    case 'declined':
      return { icon: Check, tone: 'info', title: t('interviewBooking.declinedTitle'), body: t('interviewBooking.declinedBody') }
    case 'cancelled':
      return { icon: CalendarX2, tone: 'neutral', title: t('interviewBooking.cancelledTitle'), body: t('interviewBooking.cancelledBody') }
    case 'expired':
      return { icon: Clock, tone: 'warning', title: t('interviewBooking.expiredTitle'), body: t('interviewBooking.expiredBody') }
    default:
      return null
  }
})
</script>

<template>
  <!-- Loading -->
  <div v-if="!statusView && !data" class="mx-auto max-w-lg py-16 text-center">
    <Loader2 class="mx-auto mb-4 size-8 animate-spin text-surface-400" />
    <p class="text-surface-500">{{ $t('interviewBooking.loading') }}</p>
  </div>

  <!-- Every terminal state: invalid link, load failure, and the four closed statuses -->
  <div v-else-if="statusView" class="mx-auto max-w-lg py-10 text-center">
    <div class="mb-4 inline-flex size-16 items-center justify-center rounded-full" :class="STATUS_TONES[statusView.tone]">
      <component :is="statusView.icon" class="size-7" />
    </div>
    <h1 class="mb-2 text-xl font-semibold text-surface-900 dark:text-surface-100">{{ statusView.title }}</h1>
    <p v-if="statusView.time" class="mb-3 text-lg font-medium text-surface-800 dark:text-surface-200">{{ formatFull(statusView.time) }}</p>
    <p class="text-surface-500">{{ statusView.body }}</p>
  </div>

  <!-- Open: pick a day, then a time -->
  <div v-else-if="data" class="overflow-hidden rounded-2xl border border-surface-200 bg-white shadow-sm dark:border-surface-800 dark:bg-surface-900 lg:flex">
    <!-- What the interview is -->
    <aside class="flex flex-col gap-6 border-b border-surface-200 p-6 dark:border-surface-800 lg:w-80 lg:shrink-0 lg:border-b-0 lg:border-r lg:p-8">
      <div>
        <p v-if="data.organizationName" class="text-sm font-semibold text-surface-500 dark:text-surface-400">{{ data.organizationName }}</p>
        <h1 class="mt-0.5 text-2xl font-bold tracking-tight text-surface-900 dark:text-surface-50">{{ data.request.title }}</h1>
        <p class="mt-1 text-sm text-surface-500">{{ $t('interviewBooking.forJob', { job: data.jobTitle }) }}</p>
      </div>

      <dl class="space-y-3 text-sm">
        <div class="flex items-start gap-2.5">
          <Clock class="mt-0.5 size-4 shrink-0 text-surface-400" />
          <dt class="sr-only">{{ $t('interviewBooking.duration') }}</dt>
          <dd class="font-medium text-surface-700 dark:text-surface-200">{{ $t('interviewBooking.minutes', { n: data.request.duration }) }}</dd>
        </div>
        <div class="flex items-start gap-2.5">
          <Video class="mt-0.5 size-4 shrink-0 text-surface-400" />
          <dt class="sr-only">{{ $t('interviewBooking.format') }}</dt>
          <dd class="font-medium text-surface-700 dark:text-surface-200">{{ typeLabels[data.request.type] ?? data.request.type }}</dd>
        </div>
        <div v-if="data.request.location" class="flex items-start gap-2.5">
          <MapPin class="mt-0.5 size-4 shrink-0 text-surface-400" />
          <dt class="sr-only">{{ $t('interviewBooking.location') }}</dt>
          <dd class="min-w-0 break-words font-medium text-surface-700 dark:text-surface-200">{{ data.request.location }}</dd>
        </div>
      </dl>

      <p v-if="data.request.personalNote" class="whitespace-pre-wrap text-sm leading-relaxed text-surface-600 dark:text-surface-300">{{ data.request.personalNote }}</p>

      <p class="text-xs text-surface-400 lg:mt-auto">{{ $t('interviewBooking.footer') }}</p>
    </aside>

    <!-- When it happens -->
    <div class="min-w-0 flex-1 p-6 lg:p-8">
      <h2 v-if="!showNoneForm" class="text-lg font-bold text-surface-900 dark:text-surface-50">{{ $t('interviewBooking.selectDateTime') }}</h2>

      <div v-if="submitError" class="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-600 dark:border-red-800 dark:bg-red-900/20 dark:text-red-400">
        {{ submitError }}
      </div>

      <!-- "None work" form takes over the picker rather than sitting beside it -->
      <div v-if="showNoneForm" class="mt-6 max-w-md">
        <button type="button" class="mb-3 inline-flex items-center gap-1 text-xs font-medium text-surface-500 hover:text-surface-800 dark:hover:text-surface-200" @click="showNoneForm = false">
          <ChevronLeft class="size-3.5" /> {{ $t('interviewBooking.back') }}
        </button>
        <p class="mb-2 text-sm font-medium text-surface-900 dark:text-surface-100">{{ $t('interviewBooking.noneWork') }}</p>
        <p class="mb-3 text-xs text-surface-500">{{ $t('interviewBooking.noneWorkHint') }}</p>
        <textarea v-model="noneNote" rows="3" maxlength="1000" :placeholder="$t('interviewBooking.noneWorkPlaceholder')" class="w-full resize-y rounded-lg border border-surface-300 bg-white px-3 py-2 text-sm text-surface-900 placeholder:text-surface-400 focus:border-blue-500 focus:outline-none dark:border-surface-700 dark:bg-surface-800 dark:text-white" />
        <button type="button" :disabled="submitting" class="mt-3 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-md bg-blue-600 px-4 py-3 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50" @click="sendNoneWork">
          <Loader2 v-if="submitting" class="size-4 animate-spin" />
          {{ submitting ? $t('interviewBooking.sending') : $t('interviewBooking.sendNoneWork') }}
        </button>
      </div>

      <div v-else class="mt-6 grid gap-8 lg:grid-cols-[minmax(0,22rem)_minmax(0,15rem)]">
        <!-- Month calendar -->
        <div>
          <div class="mb-3 flex items-center justify-center gap-2">
            <button
              type="button"
              :disabled="!canGoPrev"
              :aria-label="$t('interviewBooking.prevMonth')"
              class="rounded-full p-1.5 text-blue-600 transition-colors hover:bg-blue-50 disabled:text-surface-300 disabled:hover:bg-transparent dark:hover:bg-surface-800 dark:disabled:text-surface-700"
              @click="shiftMonth(-1)"
            >
              <ChevronLeft class="size-5" />
            </button>
            <p class="min-w-44 text-center text-sm font-semibold capitalize text-surface-900 dark:text-surface-100" aria-live="polite">{{ monthLabel }}</p>
            <button
              type="button"
              :disabled="!canGoNext"
              :aria-label="$t('interviewBooking.nextMonth')"
              class="rounded-full p-1.5 text-blue-600 transition-colors hover:bg-blue-50 disabled:text-surface-300 disabled:hover:bg-transparent dark:hover:bg-surface-800 dark:disabled:text-surface-700"
              @click="shiftMonth(1)"
            >
              <ChevronRight class="size-5" />
            </button>
          </div>

          <div class="grid grid-cols-7 gap-y-1 text-center">
            <span v-for="label in weekdayLabels" :key="label" class="pb-2 text-[0.7rem] font-semibold uppercase tracking-wide text-surface-400">{{ label }}</span>
            <template v-for="(cell, index) in calendarCells">
              <span v-if="!cell" :key="`pad-${index}`" />
              <div v-else :key="cell.key" class="flex justify-center">
                <button
                  type="button"
                  :disabled="!cell.available"
                  :aria-pressed="selectedDay === cell.key"
                  class="relative flex size-10 items-center justify-center rounded-full text-sm transition-colors"
                  :class="selectedDay === cell.key
                    ? 'bg-blue-600 font-bold text-white'
                    : cell.available
                      ? 'bg-blue-50 font-semibold text-blue-700 hover:bg-blue-100 dark:bg-blue-950/50 dark:text-blue-300 dark:hover:bg-blue-900/60'
                      : 'cursor-default text-surface-300 dark:text-surface-600'"
                  @click="selectedDay = cell.key"
                >
                  {{ cell.day }}
                  <span v-if="cell.isToday" class="absolute bottom-1 size-1 rounded-full bg-current" />
                </button>
              </div>
            </template>
          </div>

          <div class="mt-6">
            <p class="mb-1.5 text-sm font-semibold text-surface-900 dark:text-surface-100">{{ $t('interviewBooking.timezoneHeading') }}</p>
            <div class="flex items-center gap-2 text-sm text-surface-600 dark:text-surface-300">
              <Globe class="size-4 shrink-0 text-surface-400" />
              <label class="sr-only" for="booking-timezone">{{ $t('interviewBooking.timezone') }}</label>
              <select
                id="booking-timezone"
                v-model="timezone"
                class="min-w-0 flex-1 rounded-md border border-surface-300 bg-white px-2 py-1.5 text-sm text-surface-800 focus:border-blue-500 focus:outline-none dark:border-surface-700 dark:bg-surface-900 dark:text-surface-100"
              >
                <option v-for="zone in timezoneOptions" :key="zone" :value="zone">{{ zone.replaceAll('_', ' ') }}</option>
              </select>
              <span class="shrink-0 tabular-nums text-surface-400">{{ timezoneNow }}</span>
            </div>
          </div>
        </div>

        <!-- Times on the selected day -->
        <div class="min-w-0">
          <p class="mb-3 text-sm font-semibold text-surface-900 dark:text-surface-100">
            {{ selectedGroup ? selectedGroup.label : $t('interviewBooking.pickDay') }}
          </p>
          <div v-if="selectedGroup" class="max-h-[28rem] space-y-2 overflow-y-auto pr-1">
            <div v-for="slot in selectedGroup.slots" :key="slot" class="flex gap-2">
              <button
                type="button"
                :aria-pressed="selectedSlot === slot"
                class="min-h-11 flex-1 rounded-md border text-sm font-semibold transition-colors"
                :class="selectedSlot === slot
                  ? 'border-surface-700 bg-surface-700 text-white dark:border-surface-600 dark:bg-surface-600'
                  : 'border-blue-600/40 text-blue-700 hover:border-blue-600 hover:bg-blue-50 dark:border-blue-500/40 dark:text-blue-300 dark:hover:bg-blue-950/50'"
                @click="selectedSlot = selectedSlot === slot ? null : slot"
              >
                {{ formatTime(slot) }}
              </button>
              <button
                v-if="selectedSlot === slot"
                type="button"
                :disabled="submitting"
                :aria-label="$t('interviewBooking.confirm', { time: formatFull(slot) })"
                class="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-md bg-blue-600 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-50"
                @click="book"
              >
                <Loader2 v-if="submitting" class="size-4 animate-spin" />
                {{ submitting ? $t('interviewBooking.booking') : $t('interviewBooking.confirmShort') }}
              </button>
            </div>
          </div>

          <button type="button" class="mt-4 w-full rounded-md px-3 py-2 text-xs font-medium text-surface-500 hover:bg-surface-50 hover:text-surface-800 dark:hover:bg-surface-800 dark:hover:text-surface-200" @click="showNoneForm = true">
            {{ $t('interviewBooking.noneWork') }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
