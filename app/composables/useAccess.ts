/**
 * useAccess — the member's row-level reach (shared/access.ts), for hiding UI.
 *
 * `orgWide`: sees every job. `talentBank`: may browse candidates outside an
 * application. Cosmetic only; the server enforces the same rules on every
 * route. Cached per app under one key so pages share the request.
 */
export function useAccess() {
  const { data, status, refresh } = useFetch('/api/me/access', {
    key: 'me-access',
    default: () => null,
  })

  const orgWide = computed(() => data.value?.orgWide ?? true)
  const talentBank = computed(() => data.value?.talentBank ?? true)
  const orgRole = computed(() => data.value?.orgRole ?? null)
  const jobVisibility = computed(() => data.value?.jobVisibility ?? 'everyone')
  const isLoading = computed(() => status.value === 'pending')

  return { access: data, orgWide, talentBank, orgRole, jobVisibility, isLoading, refresh }
}
