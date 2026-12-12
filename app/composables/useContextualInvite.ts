import type { JobRole } from '~~/shared/access'
import type { InviteContextType } from '~~/shared/invite-context'
import type { AssignableOrgRole } from '~~/shared/permissions'

// Typed by hand, like useHiringTeam: the URL is widened to `string` so
// TypeScript does not recurse into Nuxt's route-type matching (TS2321).

export interface ContextualInviteInput {
  resourceType: InviteContextType
  resourceId: string
  applicationId?: string
  userId?: string
  email?: string
  jobRole?: JobRole
  orgRole?: AssignableOrgRole
  note?: string
}

export interface ContextualInviteResult {
  /** `invited`: an email went out. `granted`: they were a member already. */
  kind: 'invited' | 'granted'
  email: string
  name: string | null
  /** Where the invitee lands, and what the inviter can paste into a chat. */
  landingPath: string
  /** Null when no job could be attached (a candidate with no application). */
  jobRole: JobRole | null
}

export interface InviteLandingResponse {
  landingPath: string
  resourceType: InviteContextType
}

/**
 * Invitations sent from a job, a candidate or an interview — see
 * shared/invite-context.ts for why they are not a settings-page affair.
 */
export function useContextualInvite() {
  async function sendContextualInvite(input: ContextualInviteInput): Promise<ContextualInviteResult> {
    const url: string = '/api/invite-context'
    return await $fetch<ContextualInviteResult>(url, { method: 'POST', body: input })
  }

  /** After accepting: where this invitation wanted the invitee to go, if anywhere. */
  async function fetchInviteLanding(invitationId: string): Promise<InviteLandingResponse | null> {
    const url: string = `/api/invite-context/${invitationId}`
    try {
      return await $fetch<InviteLandingResponse>(url)
    } catch {
      return null
    }
  }

  return { sendContextualInvite, fetchInviteLanding }
}
