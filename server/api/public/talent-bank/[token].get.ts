import { z } from 'zod'
import { resolveTalentBankLink } from '../../../utils/talent-bank'
import { talentBankStatus } from '../../../../shared/talent-bank'

/**
 * GET /api/public/talent-bank/:token
 * What the candidate's manage link shows: who holds their details, until when,
 * and what they can do about it. No auth — the signed token is the credential.
 */
export default defineEventHandler(async (event) => {
  const { token } = await getValidatedRouterParams(event, z.object({ token: z.string().min(10).max(2000) }).parse)
  const ctx = await resolveTalentBankLink(token)
  const status = talentBankStatus(ctx.candidate.talentBankExpiresAt)

  return {
    organizationName: ctx.organization.name,
    firstName: ctx.candidate.firstName,
    status,
    expiresAt: ctx.candidate.talentBankExpiresAt,
    /** Renewal is only offered while the org still runs a talent bank. */
    canRenew: ctx.settings.enabled && ctx.candidate.quarantinedAt === null,
    renewMonths: ctx.settings.months,
  }
})
