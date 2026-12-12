/**
 * Whether the current user may create another organization.
 *
 * Wraps /api/org-limit behind a fixed useFetch key so the org switcher and the
 * create-org page share one request. User-scoped rather than org-scoped, so it
 * works on /onboarding/create-org where there may be no active org yet — that
 * is the whole reason it is not part of useBillingStatus.
 */
export interface OrgLimitStatus {
  owned: number
  ownedCapped: number
  planLimit: number | null
  maxOwned: number
  canCreate: boolean
  reason: 'plan-limit' | 'abuse-ceiling' | null
}

export function useOrgLimit() {
  const { data, ...rest } = useFetch<OrgLimitStatus>('/api/org-limit', {
    key: 'org-limit',
    headers: useRequestHeaders(['cookie']),
  })

  /**
   * Blocked by the plan's one-workspace allowance — the case that ends in a
   * demo. Hitting the abuse ceiling is not an upsell and must not be sold as one.
   */
  const blockedByPlan = computed(() => data.value?.canCreate === false && data.value.reason === 'plan-limit')

  /**
   * Default to allowing the action while the request is in flight: a switcher
   * that hides "create organization" on every page load until a fetch resolves
   * reads as a broken menu.
   */
  const canCreateOrg = computed(() => data.value?.canCreate !== false)

  return { orgLimit: data, canCreateOrg, blockedByPlan, ...rest }
}
