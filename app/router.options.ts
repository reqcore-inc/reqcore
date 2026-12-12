import type { RouterConfig } from '@nuxt/schema'
import { buildCareerDomainRoutes } from '~~/shared/career-domain'
import type { CareerDomainContext } from '~/composables/useCareerDomain'

/**
 * On an org's own career domain the route table is a different one: the
 * career pages sit at the root and nothing else exists. See
 * shared/career-domain.ts (`buildCareerDomainRoutes`) for the transform and
 * server/middleware/career-domain.ts for how the host is resolved.
 *
 * The context reaches the client through `useState`, which is serialised
 * into the payload during SSR, so both sides build the same table and
 * hydration matches.
 */
export default {
  routes: (routes) => {
    const nuxtApp = useNuxtApp()
    const domain = useState<CareerDomainContext | null>('career-domain', () =>
      import.meta.server ? (nuxtApp.ssrContext?.event?.context?.careerDomain ?? null) : null)
    if (!domain.value) return routes
    return buildCareerDomainRoutes(routes)
  },
} satisfies RouterConfig
