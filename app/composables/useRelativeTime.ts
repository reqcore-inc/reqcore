/**
 * Short relative timestamps ("Just now", "3h ago") for dashboard lists.
 *
 * Every list page had its own copy of this ladder with the English strings
 * inline; this keeps the wording — and its translations — in one place.
 */
export function useRelativeTime() {
  const { t, locale } = useI18n()

  /** "Just now" / "5m ago" / "3h ago" / "2d ago", then an absolute date. */
  function formatRelative(dateStr: string | Date): string {
    const date = new Date(dateStr)
    const diffMs = Date.now() - date.getTime()
    const diffMins = Math.floor(diffMs / 60_000)
    const diffHours = Math.floor(diffMs / 3_600_000)
    const diffDays = Math.floor(diffMs / 86_400_000)

    if (diffMins < 1) return t('dashboard.relative.justNow')
    if (diffMins < 60) return t('dashboard.relative.minsAgo', { count: diffMins })
    if (diffHours < 24) return t('dashboard.relative.hoursAgo', { count: diffHours })
    if (diffDays < 7) return t('dashboard.relative.daysAgo', { count: diffDays })
    return date.toLocaleDateString(locale.value, { month: 'short', day: 'numeric' })
  }

  /** Locale-aware short date, e.g. for chart axes. */
  function formatShortDate(dateStr: string | Date): string {
    return new Date(dateStr).toLocaleDateString(locale.value, { month: 'short', day: 'numeric' })
  }

  return { formatRelative, formatShortDate }
}
