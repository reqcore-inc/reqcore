/**
 * Guest middleware — redirects authenticated users away from auth pages.
 * Apply to sign-in, sign-up, etc. to prevent logged-in users from seeing them.
 *
 * If the user arrived with a pending invitation (via ?invitation=<id>),
 * redirect to the accept-invitation page so it auto-accepts.
 */
export default defineNuxtRouteMiddleware(async (to, from) => {
  const { data: session } = await authClient.useSession(useFetch)
  const localePath = useLocalePath()

  if (session.value) {
    const pendingInvitation = to.query.invitation as string | undefined
    const wantsFreePlan = hasFreePlanIntent(to.query)

    // The shared demo account is a read-only showcase identity. A demo visitor
    // who arrives here from a "start free" click (or an invitation) wants to act
    // as *themselves*, not the demo — so don't silently funnel the demo session
    // into the dashboard/invite-accept. Hand off to the server-side demo
    // sign-out endpoint, which reliably clears the auth cookies and bounces back
    // to /auth/sign-up with the intent preserved. (`external` forces a full
    // navigation so the Set-Cookie headers take effect.)
    const demoEmail = (useRuntimeConfig().public.liveDemoEmail as string) || 'demo@reqcore.com'
    const isDemoSession = session.value.user.email === demoEmail
    if (isDemoSession && (wantsFreePlan || pendingInvitation)) {
      return navigateTo(
        { path: '/api/auth/demo-fresh-signup', query: to.query },
        { external: true },
      )
    }

    if (pendingInvitation) {
      const acceptPath = localePath(`/auth/accept-invitation/${pendingInvitation}`)
      // Bouncing back to the page the click came from is a no-op navigation
      // that Vue Router discards silently, so the link reads as a dead button.
      // Someone who follows "Sign in" *from* the accept page is trying to sign
      // in as the invited address instead of the session they already have —
      // let the sign-in form render so they can.
      if (acceptPath !== from.path) {
        return navigateTo(acceptPath)
      }
      return
    }

    if (wantsFreePlan && !session.value.session.activeOrganizationId) {
      return navigateTo(localePath({
        path: '/onboarding/create-org',
        query: { plan: 'free' },
      }))
    }

    return navigateTo(localePath('/dashboard'))
  }
})
