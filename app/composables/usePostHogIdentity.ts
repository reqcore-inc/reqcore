/**
 * Composable that syncs the Better Auth session with PostHog identity.
 * Call once in a root-level layout or app.vue to enable automatic
 * user identification and organization group analytics.
 *
 * Must be called in `<script setup>` context (not in a plugin).
 *
 * Identity model
 * --------------
 * PostHog is opted out until product-analytics consent. Calls made before that
 * choice are dropped; after consent, the user id, email and name are attached.
 *
 * The watcher depends on `hasAnalyticsConsent`, so when a user opts in
 * the banner the identify() call re-fires immediately and PostHog aliases
 * the anonymous distinct id to the user id (preserving the in-session
 * funnel from anonymous visit → signup → identified user).
 */
export async function usePostHogIdentity() {
  const { $posthogIdentifyUser, $posthogSetOrganization, $posthogReset, $posthogResetGroups, $posthogSetDemoFlag } = useNuxtApp()

  if (!$posthogIdentifyUser) return

  const { data: session } = await authClient.useSession(useFetch)
  const activeOrgState = authClient.useActiveOrganization()

  const { hasAnalyticsConsent } = useAnalyticsConsent()

  const config = useRuntimeConfig()
  const liveDemoEmail = (config.public.liveDemoEmail as string | undefined) || ''
  const demoOrgSlug = (config.public.demoOrgSlug as string | undefined) || ''

  watch(
    [() => session.value, hasAnalyticsConsent] as const,
    ([currentSession, consented], prev) => {
      const user = currentSession?.user
      const previousUser = (prev?.[0] as typeof session.value)?.user

      if (user?.id) {
        // Forward person properties only after consent. The opted-out SDK
        // drops the id-only call made in the other branch.
        const identify = $posthogIdentifyUser as (
          userId: string,
          properties?: Record<string, string | undefined>,
        ) => void
        if (consented) {
          identify(user.id, {
            email: user.email,
            name: user.name || undefined,
            country: user.country || undefined,
          })
        }
        else {
          identify(user.id)
        }

        // Demo tagging by user email — fires the moment the demo account
        // signs in, even before an organisation context is loaded.
        const setDemoFlag = $posthogSetDemoFlag as ((isDemo: boolean) => void) | undefined
        if (setDemoFlag && liveDemoEmail) {
          setDemoFlag(user.email === liveDemoEmail)
        }
      }
      else if (previousUser?.id && !user?.id) {
        // Always reset on log-out regardless of consent state so that
        // no user identity leaks into the next anonymous session.
        // Reset also clears the registered super properties (incl. is_demo).
        ($posthogReset as () => void)()
      }
    },
    { immediate: true },
  )

  watch(
    [() => activeOrgState.value?.data, hasAnalyticsConsent] as const,
    async ([org, consented]) => {
      if (org?.id) {
        // Forward the organisation name only after consent. The opted-out SDK
        // drops the id-only call made in the other branch.
        const setOrg = $posthogSetOrganization as (org: { id: string, name?: string }) => void
        if (consented) {
          setOrg({ id: org.id, name: org.name || undefined })
        }
        else {
          setOrg({ id: org.id })
        }

        // Demo tagging by org slug — covers self-hosted deployments
        // where the demo org may be owned by a non-demo email account.
        // We only set true here; the email-based watcher above handles
        // clearing the flag when the user is not the demo user.
        const setDemoFlag = $posthogSetDemoFlag as ((isDemo: boolean) => void) | undefined
        if (setDemoFlag && demoOrgSlug && org.slug === demoOrgSlug) {
          setDemoFlag(true)
        }
      }
      else {
        ($posthogResetGroups as (() => void) | undefined)?.()
      }
    },
    { immediate: true },
  )
}
