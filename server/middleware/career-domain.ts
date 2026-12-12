import { appHostCareerTarget, classifyCareerHostPath } from '../../shared/career-domain'
import { appBaseUrl } from '../utils/appUrl'
import {
  activeCareerDomainForCareerSlug,
  activeCareerDomainForJobSlug,
  isAppHost,
  jobOrganizationIdBySlug,
  lookupCareerDomainByHost,
} from '../utils/careerDomain'

/**
 * Custom domains for career sites — the request side.
 *
 * Two jobs, decided by the `Host` header (see shared/career-domain.ts for
 * the URL model and the classification rules):
 *
 * 1. On the app host, an org's career page (`/career/:slug`, its team pages)
 *    and its job pages redirect to the org's domain once that domain is
 *    `active`. Only active: a domain whose DNS has broken is demoted to
 *    `error` by the scheduled check, and these redirects stop with it, so a
 *    link from Reqcore never lands on a dead host.
 *
 * 2. On a connected domain, only the career site exists. Its pages and the
 *    public API they call pass through; app-host career URLs collapse to the
 *    root; another org's job, the dashboard, sign-in and everything else are
 *    sent back to the app host. The resolved org is put on the event for
 *    app/router.options.ts, which serves the career page at `/`.
 *
 * Unknown hosts are left alone: Railway never routes them here, and a
 * self-hosted proxy that forwards everything keeps its current behaviour.
 */
const SAFE_METHODS = new Set(['GET', 'HEAD'])

function requestHost(event: Parameters<typeof getRequestHeader>[0]): string | null {
  const raw = getRequestHeader(event, 'host')
  if (!raw) return null
  const host = raw.trim().toLowerCase()
  // Strip a port; keep bracketed IPv6 intact.
  return host.startsWith('[') ? host.replace(/\]:\d+$/, ']') : host.replace(/:\d+$/, '')
}

export default defineEventHandler(async (event) => {
  const host = requestHost(event)
  if (!host) return

  const url = getRequestURL(event)

  if (isAppHost(host)) {
    if (!SAFE_METHODS.has(event.method)) return
    const target = appHostCareerTarget(url.pathname)
    if (!target) return
    const hostname = target.kind === 'career'
      ? await activeCareerDomainForCareerSlug(target.slug)
      : await activeCareerDomainForJobSlug(target.slug)
    if (!hostname) return
    // A temporary redirect and no caching: the domain can go away, and the
    // canonical link on the destination is what tells search engines it moved.
    setResponseHeader(event, 'Cache-Control', 'no-store')
    return sendRedirect(event, `https://${hostname}${target.path}${url.search}`, 302)
  }

  const site = await lookupCareerDomainByHost(host)
  if (!site) return

  event.context.careerDomain = { hostname: site.hostname, organizationId: site.organizationId, slug: site.slug }

  // The instance-wide HSTS rule carries includeSubDomains + preload, which is
  // right for our own domain and presumptuous on a customer's. Keep HSTS, drop
  // the modifiers.
  setResponseHeader(event, 'Strict-Transport-Security', 'max-age=63072000')

  const decision = classifyCareerHostPath(url.pathname, { careerSlugs: site.careerSlugs })
  switch (decision.kind) {
    case 'pass':
      // Session reads (the public pages ask whether someone is signed in) are
      // fine; signing in on a customer's domain is not.
      if (url.pathname.startsWith('/api/auth/') && !SAFE_METHODS.has(event.method)) {
        throw createError({ statusCode: 404, statusMessage: 'Not found' })
      }
      return

    case 'forbidden':
      throw createError({ statusCode: 404, statusMessage: 'Not found' })

    case 'page':
      // The instance-wide `/**` rule says noindex; the career site at the
      // root of its own domain is exactly what should be indexed.
      if (decision.indexable) setResponseHeader(event, 'X-Robots-Tag', 'index, follow')
      return

    case 'job': {
      const owner = await jobOrganizationIdBySlug(decision.slug)
      if (owner && owner !== site.organizationId) {
        return sendRedirect(event, `${appBaseUrl()}${url.pathname}${url.search}`, 302)
      }
      return
    }

    case 'redirect':
      return sendRedirect(event, `${decision.to}${url.search}`, 301)

    case 'app':
      return sendRedirect(event, `${appBaseUrl()}${url.pathname}${url.search}`, 302)
  }
})
