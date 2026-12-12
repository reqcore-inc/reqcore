/**
 * Which deployments are allowed to hand roles to the job board aggregators.
 *
 * Every org's open roles leave through one feed submitted under Reqcore's own
 * publisher account — see the note in `server/utils/jobFeed.ts`. That makes a
 * role syndicated from a laptop or a PR preview a real listing on Jooble,
 * Adzuna and the rest, carrying a URL that dies with the environment. Boards
 * do not un-ingest on request, so a test role posted from a preview is a dead
 * link a candidate clicks and a strike against the account every customer
 * shares. It has to be stopped at the source; there is no cleanup path.
 *
 * The signals here are all *positive evidence of a throwaway environment*
 * rather than evidence of production. Anything else — Reqcore Cloud, a
 * self-hosted install — is left alone, because an unrecognised deployment is
 * far more likely to be a real customer than a preview.
 */

/**
 * Detect whether the current Railway environment is a PR/preview environment.
 * Production and long-lived environments must provide explicit BETTER_AUTH_URL.
 */
export function isRailwayPreviewEnvironment(environmentName?: string): boolean {
  const name = environmentName?.toLowerCase().trim() ?? ''

  if (!name) return false

  // Never treat production as preview.
  if (name === 'production' || name === 'prod') return false

  return (
    name.startsWith('pr')
    || /^pr(?:-|\d)/.test(name)
    || name.includes('pr-')
    || name.includes('pr ')
    || name.includes('pull request')
    || name.includes('pull-request')
    || name.includes('preview')
  )
}

export type SyndicationBlockCode = 'development' | 'preview' | 'localhost'

/** Shown to the recruiter wherever syndication would otherwise be offered. */
export const SYNDICATION_BLOCK_REASONS: Record<SyndicationBlockCode, string> = {
  development: 'This is a development environment. Roles here are never sent to external job boards.',
  preview: 'This is a preview deployment. Roles here are never sent to external job boards — its URLs disappear when the preview does.',
  localhost: 'This instance runs on localhost. Roles here are never sent to external job boards, because no candidate could reach them.',
}

/**
 * True for a host no candidate could ever reach: a developer's machine, or a
 * Railway-generated preview domain (`service-pr-42.up.railway.app`).
 *
 * Host-based rather than env-based so it also answers in the browser, where the
 * only thing known for certain is the address the app was actually served on.
 */
export function isThrowawayHost(host: string): SyndicationBlockCode | null {
  const name = host.toLowerCase().replace(/^https?:\/\//, '').split('/')[0]?.split(':')[0] ?? ''
  if (!name) return null

  if (
    name === 'localhost'
    || name.endsWith('.localhost')
    || name === '127.0.0.1'
    || name === '::1'
    || name === '[::1]'
    || name === '0.0.0.0'
  ) {
    return 'localhost'
  }

  // Railway names a PR environment's generated domain after the pull request.
  // The platform variables are the authoritative signal server-side; this is
  // what the browser has to go on.
  if (/-pr-\d+/.test(name)) return 'preview'

  return null
}

/**
 * The environment to judge. A bag rather than a named shape so `process.env`
 * can be handed straight in — the keys read are `NODE_ENV`,
 * `RAILWAY_ENVIRONMENT_NAME`, `RAILWAY_GIT_PR_NUMBER`, `RAILWAY_PUBLIC_DOMAIN`
 * and `BETTER_AUTH_URL`.
 */
export type SyndicationEnvironment = Record<string, string | undefined>

/**
 * Why this deployment must not syndicate, or `null` if it may.
 *
 * Reads the environment it is handed so the same rules can be checked from the
 * feed, the API and a test without any of them needing a real one. Note that
 * `NODE_ENV` alone is not enough in either direction: a Railway preview runs
 * the production image with `NODE_ENV=production`, and the unit test suite runs
 * with neither.
 */
export function boardSyndicationBlock(
  environment: SyndicationEnvironment,
): SyndicationBlockCode | null {
  if (environment.NODE_ENV === 'development') return 'development'

  if (
    environment.RAILWAY_GIT_PR_NUMBER
    || isRailwayPreviewEnvironment(environment.RAILWAY_ENVIRONMENT_NAME)
  ) {
    return 'preview'
  }

  // Catches a production build run on a developer's machine, and a preview
  // whose environment name gave nothing away.
  for (const candidate of [environment.RAILWAY_PUBLIC_DOMAIN, environment.BETTER_AUTH_URL]) {
    const blocked = candidate?.trim() ? isThrowawayHost(candidate.trim()) : null
    if (blocked) return blocked
  }

  return null
}
