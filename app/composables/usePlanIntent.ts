type QueryValue = string | null | undefined | Array<string | null>

/**
 * Sign-up plan intent. The only plan a visitor can pick for themselves is Free;
 * paid plans are set up after a booked demo, so `?plan=free` is the sole value
 * the sign-up → create-org → onboarding chain threads through. It is kept (rather
 * than dropped) because the onboarding survey tags the PostHog person with it.
 */
export function hasFreePlanIntent(query: Record<string, QueryValue>): boolean {
  const plan = query.plan
  const value = Array.isArray(plan) ? plan[0] : plan
  return value === 'free'
}
