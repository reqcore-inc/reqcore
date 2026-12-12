/**
 * The active organization's profile picture — read it, replace it, remove it.
 *
 * The picture lives on `organization.logo`, which the client only ever sees
 * through Better Auth's cached active-org store. That store is refetched by the
 * plugin's own mutations, and ours is not one of them: without the nudge below,
 * a freshly uploaded picture would not appear until the next hard navigation.
 *
 * See shared/organization-logo.ts for what is stored and why.
 */
import { ORGANIZATION_LOGO_LIMITS, ORGANIZATION_LOGO_MIME_TYPES } from '~~/shared/organization-logo'

export function useOrgLogo() {
  const { activeOrg } = useCurrentOrg()

  const logoUrl = computed(() => activeOrg.value?.logo ?? null)
  const hasLogo = computed(() => !!logoUrl.value)

  /** Refetch the active org (the picture) and the org list (the switcher rows). */
  function refreshOrgStore() {
    authClient.$store.notify('$activeOrgSignal')
    authClient.$store.notify('$listOrg')
  }

  /** What the upload route will accept, so the picker can refuse it first. */
  function rejectionReason(file: File): 'type' | 'size' | null {
    if (!(ORGANIZATION_LOGO_MIME_TYPES as readonly string[]).includes(file.type)) return 'type'
    if (file.size > ORGANIZATION_LOGO_LIMITS.uploadMaxBytes) return 'size'
    return null
  }

  async function upload(file: File) {
    const body = new FormData()
    body.append('file', file)
    const result = await $fetch('/api/organization/logo', { method: 'POST', body })
    refreshOrgStore()
    return result
  }

  async function remove() {
    const result = await $fetch('/api/organization/logo', { method: 'DELETE' })
    refreshOrgStore()
    return result
  }

  return { logoUrl, hasLogo, rejectionReason, upload, remove }
}
