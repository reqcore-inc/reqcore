/** Route existing hosted users to an affirmative re-acceptance screen whenever
 * the combined legal version changes. Public/auth/onboarding pages remain
 * reachable; protected APIs independently enforce the same precondition. */
export default defineNuxtRouteMiddleware(async (to) => {
  const isLegalAcceptancePage = to.path.includes('/legal/accept')
  if (!to.path.includes('/dashboard') && !isLegalAcceptancePage) return

  const { data: session } = await authClient.useSession(useFetch)
  if (!session.value) return

  // The shared demo is a company-controlled, read-only showcase rather than a
  // customer account. Demo visitors must be able to explore it without being
  // asked to accept an agreement on behalf of an organisation.
  const demoEmail = (useRuntimeConfig().public.liveDemoEmail as string) || 'demo@reqcore.com'
  if (session.value.user.email.toLowerCase() === demoEmail.toLowerCase()) {
    if (!isLegalAcceptancePage) return

    const redirect = typeof to.query.redirect === 'string' && to.query.redirect.startsWith('/dashboard')
      ? to.query.redirect
      : '/dashboard'
    return navigateTo(redirect)
  }

  if (isLegalAcceptancePage) return

  const { data, error } = await useFetch('/api/legal/status', {
    key: `legal-status-${session.value.user.id}`,
    headers: import.meta.server ? useRequestHeaders(['cookie']) : undefined,
  })
  if (error.value || data.value?.accepted) return

  return navigateTo({
    path: '/legal/accept',
    query: { redirect: to.fullPath },
  })
})
