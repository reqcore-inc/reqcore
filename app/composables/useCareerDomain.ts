/**
 * Which org's career site this request is, when it is served on the org's
 * own domain (`jobs.example.com`) rather than under `/career/:slug` on the
 * app host — and the link helpers that differ between the two.
 *
 * The server middleware (server/middleware/career-domain.ts) resolves the
 * host and puts the context on the event; app/router.options.ts lifts it
 * into this state during SSR, from where it hydrates to the client. Off a
 * custom domain the state is null and every helper produces the ordinary
 * app-host path.
 */
export interface CareerDomainContext {
  hostname: string
  organizationId: string
  /** The canonical career-page slug (custom slug, else org slug). */
  slug: string
}

export function useCareerDomain() {
  const domain = useState<CareerDomainContext | null>('career-domain', () => null)
  const localePath = useLocalePath()

  const isCareerDomain = computed(() => domain.value !== null)

  /** The locale-prefixed root, without a trailing slash: '' or '/nb'. */
  function localeRoot(): string {
    return localePath('/').replace(/\/$/, '')
  }

  /** The org's career page: `/` on its own domain, `/career/:slug` elsewhere. */
  function careerHomePath(slug?: string | null): string {
    if (domain.value) return localePath('/')
    return localePath(`/career/${slug ?? ''}`)
  }

  /** Where team profile links hang: `/team` on the domain, `/career/:slug/team` elsewhere. */
  function careerTeamBasePath(slug?: string | null): string {
    if (domain.value) return `${localeRoot()}/team`
    return `${localePath(`/career/${slug ?? ''}`)}/team`
  }

  return { domain, isCareerDomain, careerHomePath, careerTeamBasePath }
}
