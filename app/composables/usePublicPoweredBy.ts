/**
 * Whether the current public page carries the "Powered by Reqcore" badge.
 *
 * The badge lives in the `public` layout, which renders the classic job, apply,
 * confirmation and privacy pages and has no access to the org behind them. The
 * pages do: each one fetches /api/public/jobs/:slug, which resolves the org's
 * tier and answers `poweredBy`. They hand the answer down through this state.
 *
 * Defaults to `true` on purpose. The badge is the free tier's acquisition
 * surface, so the failure mode of a page that never sets it — a booking page, a
 * referral link, an org we could not resolve — is showing the badge, never
 * silently white-labelling a workspace that has not paid for it.
 */
export function usePublicPoweredBy() {
  return useState<boolean>('public-powered-by', () => true)
}
