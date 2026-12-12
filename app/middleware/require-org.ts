/**
 * Require-org middleware — redirects users without an active organization
 * to the org creation page, and the creator of a new workspace to the
 * onboarding survey until they have finished it. Must be used after the
 * `auth` middleware.
 */
export default defineNuxtRouteMiddleware(async (to) => {
  const { data: session } = await authClient.useSession(useFetch)
  const localePath = useLocalePath()

  if (session.value && !session.value.session.activeOrganizationId) {
    if (hasFreePlanIntent(to.query)) {
      return navigateTo(localePath({
        path: '/onboarding/create-org',
        query: { plan: 'free' },
      }))
    }

    return navigateTo(localePath('/onboarding/create-org'))
  }

  // A new account that owns its workspace has to finish onboarding first.
  // Every dashboard and settings page runs this middleware, so there is no
  // way around it; existing accounts and invited teammates are never asked.
  if (session.value?.session.activeOrganizationId) {
    const { load } = useOnboardingGate()
    if (await load()) {
      return navigateTo(localePath({
        path: '/onboarding/welcome',
        query: hasFreePlanIntent(to.query) ? { plan: 'free' } : {},
      }))
    }
  }
})
