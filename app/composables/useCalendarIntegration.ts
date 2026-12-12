/**
 * Composable for managing the user's calendar integration (Google Calendar
 * or Microsoft 365). Provides connection state, connect/disconnect actions.
 */
export type CalendarProvider = 'google' | 'microsoft'

export interface CalendarStatus {
  /** Whether any provider can be connected on this instance. */
  available: boolean
  /** Which providers the server has credentials for. */
  providers: Record<CalendarProvider, boolean>
  connected: boolean
  provider: CalendarProvider | null
  accountEmail: string | null
  calendarId: string | null
  webhookActive: boolean
  connectedAt?: string
}

export function useCalendarIntegration() {
  // Calendar sync is an Enterprise Edition feature. A Community build has no
  // /api/calendar routes, so it skips the request and reports "not available".
  const { isEnterprise } = useEdition()
  const { data, status, error, refresh } = useFetch<CalendarStatus>('/api/calendar/status', {
    key: 'calendar-status',
    headers: useRequestHeaders(['cookie']),
    immediate: isEnterprise,
  })

  const calendarStatus = computed<CalendarStatus>(() => data.value ?? {
    available: false,
    providers: { google: false, microsoft: false },
    connected: false,
    provider: null,
    accountEmail: null,
    calendarId: null,
    webhookActive: false,
  })

  const isConnected = computed(() => calendarStatus.value.connected)
  const isAvailable = computed(() => calendarStatus.value.available)
  /** Providers the user can click "Connect" for, in display order. */
  const availableProviders = computed<CalendarProvider[]>(() =>
    (['google', 'microsoft'] as const).filter(provider => calendarStatus.value.providers?.[provider]),
  )

  function connect(provider: CalendarProvider = 'google') {
    // Navigate to the OAuth2 connect endpoint (server-side redirect)
    navigateTo(`/api/calendar/${provider}/connect`, { external: true })
  }

  async function disconnect() {
    await $fetch('/api/calendar/disconnect', { method: 'POST' })
    await refresh()
  }

  return {
    calendarStatus,
    isConnected,
    isAvailable,
    availableProviders,
    status,
    error,
    refresh,
    connect,
    disconnect,
  }
}
