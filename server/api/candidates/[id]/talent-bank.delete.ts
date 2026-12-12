import { and, eq } from 'drizzle-orm'
import { candidate } from '../../../database/schema'
import { candidateIdParamSchema } from '../../../utils/schemas/candidate'
import { withdrawTalentBankConsent } from '../../../utils/talent-bank'

/**
 * DELETE /api/candidates/:id/talent-bank
 * A recruiter withdrawing on the candidate's behalf — the candidate wrote in,
 * or asked on the phone, rather than using their link. There is deliberately
 * no recruiter-side *grant*: only the candidate can put themselves in the bank.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { candidate: ['update'] })
  const orgId = session.session.activeOrganizationId
  const { id } = await getValidatedRouterParams(event, candidateIdParamSchema.parse)
  await requireCandidateAccess(event, session, id, 'update')

  const existing = await db.query.candidate.findFirst({
    where: and(eq(candidate.id, id), eq(candidate.organizationId, orgId)),
    columns: { id: true },
  })
  if (!existing) {
    throw createError({ statusCode: 404, statusMessage: 'Candidate not found' })
  }

  const withdrawn = await withdrawTalentBankConsent({
    organizationId: orgId,
    candidateId: id,
    actorId: session.user.id,
    via: 'recruiter',
  })
  logApiRequest(event, session, 'candidate.talent_bank_withdrawn', { candidate_id: id, changed: withdrawn })
  return { success: true, withdrawn }
})
