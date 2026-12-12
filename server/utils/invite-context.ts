import { AsyncLocalStorage } from 'node:async_hooks'
import type { InviteContextType } from '~~/shared/invite-context'

/**
 * What a contextual invitation is about, handed to the invitation email.
 *
 * Better Auth sends the email from inside `auth.api.createInvitation()`, before
 * the caller learns the invitation id, so the context cannot be looked up by
 * id at send time. It travels down the async call chain instead: the endpoint
 * wraps the create call in `runWithInviteContext`, and `sendInvitationEmail`
 * reads it back with `currentInviteContext`. Outside such a call the store is
 * empty and the plain invitation email goes out unchanged.
 */
export interface InviteEmailContext {
  resourceType: InviteContextType
  label: string
  jobTitle: string | null
  when: string | null
  note: string | null
}

const inviteContextStorage = new AsyncLocalStorage<InviteEmailContext>()

export function runWithInviteContext<T>(context: InviteEmailContext, fn: () => Promise<T>): Promise<T> {
  return inviteContextStorage.run(context, fn)
}

export function currentInviteContext(): InviteEmailContext | undefined {
  return inviteContextStorage.getStore()
}
