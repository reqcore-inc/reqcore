import { founderInviteSchema } from '../../../../utils/schemas/founder'
import { getWorkspaceOrThrow, toFounderHttpError } from '../../../../utils/founder-workspaces'

/**
 * POST /api/founder/workspaces/:id/invite
 * Invite a prospect into a workspace the founder is a member of. Goes through
 * Better Auth's own invitation flow, so every invitation limit, the email and
 * the 48-hour expiry apply exactly as they do in the app.
 */
export default defineEventHandler(async (event) => {
  const session = await requireFounder(event, { mutation: true })
  const orgId = getRouterParam(event, 'id')!
  const body = await readValidatedBody(event, founderInviteSchema.parse)

  try {
    const org = await getWorkspaceOrThrow(orgId)
    const invitation = await (auth.api as any).createInvitation({
      headers: event.headers,
      body: { email: body.email, role: body.role, organizationId: org.id, resend: body.resend },
    })
    await recordFounderAction(event, session, {
      action: body.resend ? 'invitation.resent' : 'invitation.sent',
      organizationId: org.id,
      organizationName: org.name,
      targetEmail: body.email,
      metadata: { role: body.role },
    })
    return { id: invitation?.id ?? null, email: body.email, role: body.role }
  }
  catch (error) {
    throw toFounderHttpError(error)
  }
})
