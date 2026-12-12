import { and, eq } from 'drizzle-orm'
import { applicationPrivacyNotice } from '../../database/schema'

/**
 * The setting captured with the applicant's notice is an enforcement control,
 * not display metadata. Every scoring entry point calls this server-side
 * helper. A missing or legacy notice fails closed; the job's current setting
 * must never retroactively enable analysis for an older application.
 */
export async function isApplicationAiScreeningAllowed(applicationId: string, orgId: string): Promise<boolean> {
  const notice = await db.query.applicationPrivacyNotice.findFirst({
    where: and(
      eq(applicationPrivacyNotice.applicationId, applicationId),
      eq(applicationPrivacyNotice.organizationId, orgId),
    ),
    columns: { aiScreeningChoice: true },
  })

  return notice?.aiScreeningChoice === 'allow'
}

/** Recruiter-triggered endpoints return an actionable error instead of
 * silently spending no budget. Automatic scoring uses the boolean helper. */
export async function requireApplicationAiScreeningAllowed(applicationId: string, orgId: string): Promise<void> {
  if (await isApplicationAiScreeningAllowed(applicationId, orgId)) return

  throw createError({
    statusCode: 409,
    statusMessage: 'Automated analysis was not enabled when this application was submitted.',
    data: { code: 'AI_SCREENING_HUMAN_ONLY' },
  })
}
