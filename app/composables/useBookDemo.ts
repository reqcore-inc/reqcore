/**
 * The one upgrade path in the app: a booked demo.
 *
 * Reqcore is sold sales-led. There is no in-app checkout and no public price;
 * every "upgrade" surface — the billing page, the free-plan pill, the role and
 * assistant caps, locked features — ends in this link. Keeping the URL and the
 * tracking in one place means a change of calendar tool is a one-line edit and
 * PostHog sees every demo click as the same event, tagged with where it came
 * from, so the funnel can be read per surface.
 *
 * The call itself is held in Norwegian or English, so there are two booking
 * pages: nb users get the Norwegian one, every other locale the English one.
 */
export function useBookDemo() {
  const config = useRuntimeConfig()
  const { track } = useTrack()
  const { locale } = useI18n()

  const baseUrl = computed(() => locale.value === 'nb'
    ? String(config.public.bookDemoUrlNb || 'https://cal.com/reqcore/30-min-demo')
    : String(config.public.bookDemoUrl || 'https://cal.com/reqcore/30min'))

  /** Booking URL tagged with the surface it was clicked from. */
  function url(source: string): string {
    try {
      const u = new URL(baseUrl.value)
      u.searchParams.set('utm_source', 'app')
      u.searchParams.set('utm_medium', 'in-app')
      u.searchParams.set('utm_content', source)
      return u.toString()
    }
    catch {
      return baseUrl.value
    }
  }

  /** Record the click; the caller's anchor handles the navigation. */
  function trackClick(source: string) {
    track('book_demo_clicked', { source })
  }

  /** Open the booking page in a new tab (for buttons that are not anchors). */
  function open(source: string) {
    trackClick(source)
    if (import.meta.client) window.open(url(source), '_blank', 'noopener')
  }

  return { url, open, trackClick }
}
