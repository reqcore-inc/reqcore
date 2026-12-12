import type { CalendarProvider } from '~/composables/useCalendarIntegration'

/**
 * Returns a function that names a connected calendar provider for display.
 *
 * Interviews synced before Microsoft 365 support existed carry no provider;
 * every one of those events was created in Google Calendar, so a null
 * provider reads as Google rather than as "unknown".
 */
export function useCalendarProviderName() {
  const { t } = useI18n()

  return (provider: CalendarProvider | null | undefined): string => t(
    provider === 'microsoft'
      ? 'dashboard.settings.integrations.providerMicrosoft'
      : 'dashboard.settings.integrations.providerGoogle',
  )
}
