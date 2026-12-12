/**
 * The candidate-facing namespace: the branded career site (`/career/**`), the
 * public job pages and the application form (`/jobs/**`), under any locale
 * prefix.
 *
 * These pages are the org's storefront rather than part of the app UI, which
 * is why two unrelated rules key off the same route set — see the callers in
 * `app/app.vue` (hreflang) and `app/composables/useColorMode.ts` (light mode).
 */
export const CANDIDATE_ROUTE_RE = /^\/(?:[a-z]{2}\/)?(?:jobs|career)(?:\/|$)/

export function isCandidateRoute(path: string): boolean {
  return CANDIDATE_ROUTE_RE.test(path)
}
