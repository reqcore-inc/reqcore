import { founderCreateWorkspaceSchema } from '../../../utils/schemas/founder'
import { setFounderWorkspacePlan, toFounderHttpError } from '../../../utils/founder-workspaces'

/**
 * POST /api/founder/workspaces
 * Create a demo workspace for a prospect: the founder becomes its owner (so it
 * can be prepared before the call), it is put on the chosen plan or pilot, and
 * the prospect is optionally invited as admin straight away.
 *
 * Created through Better Auth so every afterCreateOrganization hook runs —
 * default pipeline stages included — exactly as for a self-serve signup.
 */
export default defineEventHandler(async (event) => {
  const session = await requireFounder(event, { mutation: true })
  const body = await readValidatedBody(event, founderCreateWorkspaceSchema.parse)

  let org: { id: string, name: string, slug: string } | null = null
  try {
    const created = await (auth.api as any).createOrganization({
      headers: event.headers,
      body: { name: body.name, slug: body.slug, keepCurrentActiveOrganization: true },
    })
    if (!created?.id) throw createError({ statusCode: 500, statusMessage: 'Workspace was not created' })
    org = { id: created.id, name: created.name, slug: created.slug }

    const plan = await setFounderWorkspacePlan(org.id, body.tier, body.tier === 'free' ? null : body.pilotDays)
    await recordFounderAction(event, session, {
      action: 'workspace.created',
      organizationId: org.id,
      organizationName: org.name,
      targetEmail: body.inviteEmail ?? null,
      metadata: { slug: org.slug, tier: body.tier, pilotEndsAt: plan.pilotEndsAt?.toISOString() ?? null },
    })

    let invited: string | null = null
    if (body.inviteEmail) {
      await (auth.api as any).createInvitation({
        headers: event.headers,
        body: { email: body.inviteEmail, role: 'admin', organizationId: org.id },
      })
      await recordFounderAction(event, session, {
        action: 'invitation.sent',
        organizationId: org.id,
        organizationName: org.name,
        targetEmail: body.inviteEmail,
        metadata: { role: 'admin' },
      })
      invited = body.inviteEmail
    }

    setResponseStatus(event, 201)
    return { ...org, tier: plan.tier, pilotEndsAt: plan.pilotEndsAt?.toISOString() ?? null, invited }
  }
  catch (error) {
    // The workspace exists even if a later step failed; say so rather than
    // let a retry collide with the slug that is now taken.
    const httpError = toFounderHttpError(error)
    if (org && httpError instanceof Error) {
      throw createError({
        statusCode: (httpError as { statusCode?: number }).statusCode ?? 500,
        statusMessage: `Workspace "${org.name}" was created, but: ${(httpError as { statusMessage?: string }).statusMessage ?? httpError.message}`,
      })
    }
    throw httpError
  }
})
