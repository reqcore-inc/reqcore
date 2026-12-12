import { z } from 'zod'
import { grantTalentBankConsent, resolveTalentBankLink, withdrawTalentBankConsent } from '../../../utils/talent-bank'

const bodySchema = z.object({ action: z.enum(['withdraw', 'renew']) })

/**
 * POST /api/public/talent-bank/:token  { action: 'withdraw' | 'renew' }
 * The candidate's two choices. Both are idempotent so a double click or a
 * re-sent email cannot produce a different outcome from a single one.
 */
export default defineEventHandler(async (event) => {
  const { token } = await getValidatedRouterParams(event, z.object({ token: z.string().min(10).max(2000) }).parse)
  const body = await readValidatedBody(event, bodySchema.parse)
  const ctx = await resolveTalentBankLink(token)

  if (body.action === 'withdraw') {
    await withdrawTalentBankConsent({
      organizationId: ctx.organization.id,
      candidateId: ctx.candidate.id,
      actorId: null,
      via: 'candidate',
    })
    return { status: 'none' as const, expiresAt: null }
  }

  if (!ctx.settings.enabled || ctx.candidate.quarantinedAt !== null) {
    throw createError({ statusCode: 403, statusMessage: 'This organization is not keeping candidates on file right now.' })
  }

  const { expiresAt } = await grantTalentBankConsent({
    organizationId: ctx.organization.id,
    candidateId: ctx.candidate.id,
    applicationId: null,
    source: 'renewal',
    months: ctx.settings.months,
    ipAddress: getRequestIP(event, { xForwardedFor: true }) ?? null,
    userAgent: getHeader(event, 'user-agent') ?? null,
  })
  await recordActivity({
    organizationId: ctx.organization.id,
    actorId: null,
    action: 'updated',
    resourceType: 'candidate',
    resourceId: ctx.candidate.id,
    metadata: { talentBank: 'renewed', months: ctx.settings.months, expiresAt: expiresAt.toISOString() },
  })
  logInfo('talent_bank.renewed', { org_id: ctx.organization.id, candidate_id: ctx.candidate.id })

  return { status: 'active' as const, expiresAt }
})
