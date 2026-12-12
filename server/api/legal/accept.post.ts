import { CURRENT_LEGAL_VERSION } from '~~/shared/legal'
import { legalAcceptance } from '../../database/schema'
import { z } from 'zod'

const bodySchema = z.object({
  accepted: z.literal(true),
  businessUse: z.literal(true),
})

export default defineEventHandler(async (event) => {
  const session = await auth.api.getSession({ headers: event.headers })
  if (!session) throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })
  const body = await readValidatedBody(event, bodySchema.parse)
  void body

  if (!await hasAcceptedCurrentLegalVersion(session.user.id)) {
    await db.insert(legalAcceptance).values({
      userId: session.user.id,
      version: CURRENT_LEGAL_VERSION,
      context: 'material_reacceptance',
      ipAddress: getRequestIP(event, { xForwardedFor: true }) ?? null,
      userAgent: getHeader(event, 'user-agent')?.slice(0, 512) ?? null,
    })
  }

  return { accepted: true, version: CURRENT_LEGAL_VERSION }
})
