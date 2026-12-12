import type { MaybeRefOrGetter } from 'vue'
import type { BookingRequestStatus } from '~~/shared/interview-booking'
import type { Interview, InterviewDelivery } from '~/composables/useInterviews'

/** A self-service booking request as returned by /api/interview-booking-requests. */
export interface InterviewBookingRequest {
  id: string
  organizationId: string
  applicationId: string
  createdById: string
  title: string
  type: Interview['type']
  duration: number
  location: string | null
  notes: string | null
  personalNote: string | null
  interviewers: string[] | null
  timezone: string
  slots: string[]
  excludeBusy: boolean
  calendarSync: boolean
  status: BookingRequestStatus
  /** `open` requests past their expiry (or out of future slots) read as `expired`. */
  effectiveStatus: BookingRequestStatus
  slotCount: number
  futureSlotCount: number
  bookingUrl: string
  expiresAt: string
  sentAt: string | null
  interviewId: string | null
  bookedSlot: string | null
  bookedAt: string | null
  declinedAt: string | null
  candidateNote: string | null
  cancelledAt: string | null
  createdAt: string
  updatedAt: string
  candidateFirstName: string
  candidateLastName: string
  candidateEmail: string
  jobId: string
  jobTitle: string
}

export interface BookingRequestMutationResult extends InterviewBookingRequest {
  delivery: InterviewDelivery | null
}

/**
 * Booking requests, optionally scoped to one application. `status: 'active'`
 * is what the UI usually wants: links the candidate can still use.
 */
export function useInterviewBookingRequests(options?: {
  applicationId?: MaybeRefOrGetter<string | undefined>
  status?: MaybeRefOrGetter<BookingRequestStatus | 'active' | undefined>
  limit?: MaybeRefOrGetter<number | undefined>
}) {
  const { handlePreviewReadOnlyError } = usePreviewReadOnly()

  const query = computed(() => {
    const q: Record<string, string | number> = {}
    const applicationId = toValue(options?.applicationId)
    if (applicationId) q.applicationId = applicationId
    const status = toValue(options?.status)
    if (status) q.status = status
    const limit = toValue(options?.limit)
    if (limit) q.limit = limit
    return q
  })

  const fetchKey = computed(() => ['booking-requests', ...Object.entries(query.value).map(([k, v]) => `${k}:${v}`)].join('-'))

  const { data, status, error, refresh } = useFetch<{ data: InterviewBookingRequest[], total: number }>('/api/interview-booking-requests', {
    key: fetchKey,
    query,
    headers: useRequestHeaders(['cookie']),
  })

  const requests = computed(() => data.value?.data ?? [])

  async function cancelRequest(id: string, notifyCandidate = false) {
    try {
      const result = await $fetch<BookingRequestMutationResult>(`/api/interview-booking-requests/${id}/cancel`, {
        method: 'POST',
        body: { notifyCandidate },
      })
      await refresh()
      return result
    }
    catch (error) {
      handlePreviewReadOnlyError(error)
      throw error
    }
  }

  async function resendRequest(id: string) {
    try {
      const result = await $fetch<{ success: boolean, delivery: InterviewDelivery }>(`/api/interview-booking-requests/${id}/send`, {
        method: 'POST',
      })
      await refresh()
      return result
    }
    catch (error) {
      handlePreviewReadOnlyError(error)
      throw error
    }
  }

  return { requests, status, error, refresh, cancelRequest, resendRequest }
}

/** Refresh every booking-request list currently loaded (any filter). */
export async function refreshBookingRequests() {
  const nuxtApp = useNuxtApp()
  const keys = new Set([
    ...Object.keys(nuxtApp.payload.data ?? {}),
    ...Object.keys((nuxtApp as unknown as { _asyncData?: Record<string, unknown> })._asyncData ?? {}),
  ].filter(key => key.startsWith('booking-requests')))
  if (keys.size) await refreshNuxtData([...keys])
}
