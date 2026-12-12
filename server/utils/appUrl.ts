import { isRailwayPreviewEnvironment } from './env'

/**
 * Whether an explicitly configured URL is production's, inherited by a preview.
 *
 * Railway clones a PR environment from the base environment, variables and all,
 * so a PR deployment starts life claiming to be `https://app.reqcore.com`. Every
 * absolute URL built from that value points candidates at production: sign-in
 * callbacks, the links in notification email, interview and calendar links. The
 * PR deployment's own generated domain is the truthful answer, and this detects
 * when to prefer it.
 *
 * Deliberately narrow. It fires only when the platform says we're in a preview
 * *and* the configured host differs from the domain this deployment is actually
 * served on, so an explicit URL — a custom domain, local dev, a self-hosted
 * install — is never second-guessed.
 */
export function isStaleInheritedPreviewUrl(
  explicitUrl: string,
  railwayDomain: string | undefined,
): boolean {
  if (!railwayDomain) return false

  // RAILWAY_GIT_PR_NUMBER is injected only in PR environments, so it's a far
  // more reliable signal than the environment name — Railway names PR
  // environments after the branch in some project configurations, and a branch
  // like "fix/reply-address" would not match any name heuristic.
  const isPreview
    = !!env.RAILWAY_GIT_PR_NUMBER
      || isRailwayPreviewEnvironment(env.RAILWAY_ENVIRONMENT_NAME)
  if (!isPreview) return false

  const domain = railwayDomain.replace(/^https?:\/\//, '').toLowerCase()

  let explicitHost: string
  try {
    explicitHost = new URL(explicitUrl).host.toLowerCase()
  }
  catch {
    // Unparseable value can't be trusted as this deployment's URL.
    return true
  }

  if (explicitHost === domain) return false

  console.warn(
    `[Reqcore] Ignoring inherited BETTER_AUTH_URL (${explicitHost}) in preview `
    + `environment "${env.RAILWAY_ENVIRONMENT_NAME}"; using ${domain} instead.`,
  )
  return true
}

/**
 * The single source of truth for this instance's public base URL.
 *
 * Previously `server/utils/notifications/urls.ts` and
 * `server/utils/interview-conversation.ts` each resolved this independently,
 * and both ended their chain with a literal `https://reqcore.com`. On the
 * hosted product that fallback is invisible. On a customer's own deployment it
 * is a serious defect: a misconfigured instance would send *their* candidates
 * emails whose "view your interview" links point at *our* domain — leaking the
 * existence of their hiring process to a third party and handing the candidate
 * a dead link. A candidate-facing email is the worst possible place to
 * discover a configuration mistake.
 *
 * So there is no fallback. An instance that cannot say what its own URL is
 * fails loudly instead of guessing, and it fails at boot (see
 * server/plugins/config-check.ts) rather than at the moment an email is sent.
 */
export function appBaseUrl(): string {
  const explicitUrl = env.BETTER_AUTH_URL?.trim()
  const railwayDomain = env.RAILWAY_PUBLIC_DOMAIN?.trim()

  if (explicitUrl && !isStaleInheritedPreviewUrl(explicitUrl, railwayDomain)) {
    return explicitUrl.replace(/\/+$/, '')
  }

  // Railway generates the domain after the service exists, so BETTER_AUTH_URL
  // is legitimately unset there and derived from the platform instead.
  if (railwayDomain) return `https://${railwayDomain.replace(/^https?:\/\//, '')}`

  throw new Error(
    'BETTER_AUTH_URL is not set and no platform domain is available, so this '
    + 'instance cannot construct its own public URL. Set BETTER_AUTH_URL to the '
    + 'URL your users reach this deployment on (for example '
    + 'https://reqcore.internal.example.com). Refusing to guess: links in '
    + 'candidate-facing email would otherwise point at the wrong host.',
  )
}
