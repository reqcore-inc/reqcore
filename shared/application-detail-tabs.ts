/**
 * Tabs on the application detail view.
 *
 * Shared so deep links can name a tab: the page validates `?tab=` against this
 * list before handing it to ApplicationDetail, which keeps an unknown or
 * hand-edited value from putting the component into a state with no content.
 */
export const APPLICATION_DETAIL_TABS = [
  'overview',
  'inbox',
  'interviews',
  'activity',
  'details',
  // Post-decision record (agreement, payments, reports). Only shown when the
  // organization has awards switched on; see shared/awards.ts.
  'award',
] as const

export type ApplicationDetailTab = typeof APPLICATION_DETAIL_TABS[number]

/**
 * Tabs that used to exist as their own strip entry and were folded into one of
 * the tabs above. Bookmarks and shared links from before the merge keep landing
 * on the content they pointed at instead of falling back to overview.
 */
const LEGACY_TAB_ALIASES: Record<string, ApplicationDetailTab> = {
  'cover-letter': 'overview',
  'ai-analysis': 'overview',
  'scorecards': 'interviews',
  'notes': 'activity',
  'timeline': 'activity',
  'documents': 'details',
  'responses': 'details',
  'properties': 'details',
}

export function parseApplicationDetailTab(value: unknown): ApplicationDetailTab {
  if (typeof value !== 'string') return 'overview'
  if ((APPLICATION_DETAIL_TABS as readonly string[]).includes(value)) {
    return value as ApplicationDetailTab
  }
  return LEGACY_TAB_ALIASES[value] ?? 'overview'
}
