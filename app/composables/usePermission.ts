import type { Ref } from 'vue'
import type { OrgRole, statements } from '~~/shared/permissions'

/**
 * Permission descriptor — same shape as the server-side PermissionRequest.
 * Maps a resource to the actions being checked.
 *
 * Example: `{ job: ['create'] }` or `{ candidate: ['read', 'update'] }`
 */
type PermissionRequest = {
  [K in keyof typeof statements]?: ReadonlyArray<(typeof statements)[K][number]>
}

/**
 * The active member's role, fetched once per organization and shared by every
 * `usePermission()` on the page. A settings page asks several independent
 * questions ("can I update the org?", "can I delete it?") and members.vue asks
 * three; without this they were three identical round-trips.
 */
interface ActiveMemberRoleState {
  role: Ref<string | null>
  isLoading: Ref<boolean>
  /** The org the role belongs to; `undefined` until the first fetch starts. */
  orgId: string | null | undefined
  inFlight: Promise<void> | null
}

function useActiveMemberRoleState(): ActiveMemberRoleState {
  const nuxtApp = useNuxtApp() as unknown as { _activeMemberRole?: ActiveMemberRoleState }
  if (!nuxtApp._activeMemberRole) {
    nuxtApp._activeMemberRole = {
      role: ref<string | null>(null),
      isLoading: ref(true),
      orgId: undefined,
      inFlight: null,
    }
  }
  return nuxtApp._activeMemberRole
}

/** No active organization to be a member of — settled, with no role. */
function settleWithoutOrg(state: ActiveMemberRoleState) {
  if (state.orgId === null) return
  state.orgId = null
  state.role.value = null
  state.isLoading.value = false
  state.inFlight = null
}

function fetchRole(state: ActiveMemberRoleState, orgId: string) {
  // Already have this org's role, or a fetch for it is on the wire.
  if (state.orgId === orgId) return state.inFlight ?? Promise.resolve()

  // Reset immediately so a stale role from the previous org can't leak through.
  state.orgId = orgId
  state.role.value = null
  state.isLoading.value = true

  state.inFlight = (async () => {
    const { data, error } = await authClient.organization.getActiveMemberRole()
    // A newer org switch superseded this response — let its fetch win.
    if (state.orgId !== orgId) return
    state.role.value = error ? null : (data?.role ?? null)
    state.isLoading.value = false
    state.inFlight = null
  })()

  return state.inFlight
}

/**
 * ─────────────────────────────────────────────
 * usePermission — client-side permission gating
 * ─────────────────────────────────────────────
 *
 * Returns reactive `allowed` (boolean ref) indicating whether the
 * current user's role satisfies the given permission set.
 *
 * Uses Better Auth's `checkRolePermission` which runs synchronously
 * on the client against the AC config — no server roundtrip required.
 *
 * **Important:** client-side checks are cosmetic only.  They control
 * UI visibility (hide buttons, disable inputs).  The real enforcement
 * happens on the server via `requirePermission()`.
 *
 * `allowed` is `false` until the role arrives, so anything that tells the user
 * they *lack* access must wait on `isLoading` — otherwise an owner is shown a
 * "no permission" notice for the length of the round-trip.
 *
 * Usage:
 * ```vue
 * <script setup>
 * const { allowed: canCreateJob, isLoading } = usePermission({ job: ['create'] })
 * </script>
 *
 * <template>
 *   <UButton v-if="canCreateJob" @click="createJob">New Job</UButton>
 *   <p v-else-if="!isLoading">You can't create jobs.</p>
 * </template>
 * ```
 */
export function usePermission(permissions: PermissionRequest) {
  const state = useActiveMemberRoleState()

  // Fetch the active member's role and re-fetch when org changes
  const activeOrgState = authClient.useActiveOrganization()

  // Only fetch on the client — during SSR there is no window.location,
  // so the Better Auth client cannot resolve relative API URLs.
  // Permission checks are cosmetic (UI gating); real enforcement is server-side.
  if (import.meta.client) {
    watch(
      () => [activeOrgState.value.data?.id ?? null, activeOrgState.value.isPending ?? false] as const,
      ([orgId, pending]) => {
        if (orgId) {
          fetchRole(state, orgId)
          return
        }
        // No org id yet. Only settle once the store says it has finished
        // loading — otherwise a not-yet-hydrated store reads as "no
        // permission", and we burn a round-trip we'd immediately redo.
        if (!pending) settleWithoutOrg(state)
      },
      { immediate: true },
    )
  }

  const allowed = computed(() => {
    if (!state.role.value) return false

    return authClient.organization.checkRolePermission({
      permissions: permissions as Record<string, string[]>,
      role: state.role.value as OrgRole,
    })
  })

  return { allowed, role: readonly(state.role), isLoading: readonly(state.isLoading) }
}
