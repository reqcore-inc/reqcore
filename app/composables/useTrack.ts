/**
 * Composable for privacy-respecting PostHog event tracking.
 *
 * Wraps posthog.capture() with auto-enrichment (route path, viewport width).
 *
 * Calls can be made before the consent banner is answered, but PostHog boots
 * opted out and drops them. After product-analytics consent, persistence is
 * upgraded and subsequent events are collected.
 */
import type { PostHog } from 'posthog-js'

function getPostHog(): PostHog | undefined {
  const $ph = (useNuxtApp() as Record<string, unknown>).$posthog as (() => PostHog) | undefined
  return $ph?.()
}

export function useTrack() {
  const route = useRoute()

  function track(eventName: string, properties?: Record<string, unknown>) {
    if (!import.meta.client) return
    const ph = getPostHog()
    if (!ph) return

    ph.capture(eventName, {
      path: route.path,
      viewport_width: window.innerWidth,
      ...properties,
    })
  }

  function captureError(error: unknown, properties?: Record<string, unknown>) {
    if (!import.meta.client) return
    const ph = getPostHog()
    if (!ph) return

    ph.captureException(error instanceof Error ? error : new Error(String(error)), {
      path: route.path,
      viewport_width: window.innerWidth,
      ...properties,
    })
  }

  /**
   * Attach properties to the current PostHog *person* profile.
   *
   * These properties are retained only when the PostHog SDK has been opted in
   * following product-analytics consent. Use this for account-level
   * segmentation data (for example onboarding survey answers).
   */
  function setPersonProperties(properties: Record<string, unknown>) {
    if (!import.meta.client) return
    const ph = getPostHog()
    if (!ph) return

    ph.setPersonProperties(properties)
  }

  return { track, captureError, setPersonProperties }
}
