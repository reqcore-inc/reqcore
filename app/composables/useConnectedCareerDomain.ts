import type { CareerDomainState } from '~~/shared/career-domain'

/**
 * The org's own career-site domain once one is connected, else null. Custom
 * domains are an Enterprise Edition feature (ee/app/composables/
 * useCareerDomainSettings.ts manages them); this is the read-only view the core
 * needs to show the right public URL. A Community build has no
 * /api/career-domain route, so it skips the request and returns null.
 */
export function useConnectedCareerDomain() {
  const { isEnterprise } = useEdition()
  // Same key as useCareerDomainSettings, so the two share one request.
  const { data } = useFetch<{ domain: CareerDomainState | null }>('/api/career-domain', {
    key: 'career-domain',
    headers: useRequestHeaders(['cookie']),
    immediate: isEnterprise,
  })
  return computed(() => (isEnterprise ? data.value?.domain ?? null : null))
}
