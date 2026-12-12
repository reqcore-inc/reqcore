/**
 * ─────────────────────────────────────────────────────────────────────
 * Contextual invitations — an invite attached to one thing to look at
 * ─────────────────────────────────────────────────────────────────────
 *
 * "Invite your team" as a setup step gets ignored; "look at this candidate
 * for me" gets accepted. So instead of a wizard step, invitations are sent
 * from the job, the candidate and the interview pages, remember what they
 * were sent about (`invitation_context`), say so in the email, and land the
 * invitee on that very page when they accept.
 *
 * Pure helpers here so the email copy and landing route are unit-testable and
 * shared between the server and the accept page.
 */

export const INVITE_CONTEXT_TYPES = ['job', 'candidate', 'interview'] as const
export type InviteContextType = (typeof INVITE_CONTEXT_TYPES)[number]

export interface InviteContextRef {
  resourceType: InviteContextType
  resourceId: string
}

/** Where the invitee lands after accepting: the thing they were asked to look at. */
export function inviteContextLandingPath(ref: InviteContextRef): string {
  switch (ref.resourceType) {
    case 'job': return `/dashboard/jobs/${ref.resourceId}`
    case 'candidate': return `/dashboard/candidates/${ref.resourceId}`
    case 'interview': return `/dashboard/interviews/${ref.resourceId}`
  }
}

export interface InviteContextCopyInput {
  resourceType: InviteContextType
  inviterName: string
  organizationName: string
  /** Job title, candidate name or interview title — what the invite is about. */
  label: string
  /** The role a candidate applied for or an interview belongs to. */
  jobTitle?: string | null
  /** Interview time, already formatted for humans. */
  when?: string | null
}

export interface InviteContextCopy {
  subject: string
  /** One sentence naming the thing; replaces the generic "has invited you to join". */
  sentence: string
  cta: string
}

/**
 * The email is in English like the other recruiter-facing mail; the
 * personal note the inviter writes is what carries their own language.
 */
export function inviteContextCopy(input: InviteContextCopyInput): InviteContextCopy {
  const { inviterName, organizationName, label, jobTitle, when } = input
  switch (input.resourceType) {
    case 'job':
      return {
        subject: `${inviterName} wants your help hiring ${label} at ${organizationName}`,
        sentence: `${inviterName} invited you to work on the role ${label} at ${organizationName}.`,
        cta: 'Open the role',
      }
    case 'candidate':
      return {
        subject: `${inviterName} wants your opinion on a candidate at ${organizationName}`,
        sentence: `${inviterName} would like your opinion on ${label}`
          + (jobTitle ? `, who applied for ${jobTitle}` : '')
          + ` at ${organizationName}.`,
        cta: 'See the candidate',
      }
    case 'interview':
      return {
        subject: `${inviterName} invited you to an interview at ${organizationName}`,
        sentence: `${inviterName} invited you to join the interview "${label}"`
          + (jobTitle ? ` for ${jobTitle}` : '')
          + (when ? ` on ${when}` : '')
          + ` at ${organizationName}.`,
        cta: 'Open the interview',
      }
  }
}
