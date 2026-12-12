import { and, eq } from 'drizzle-orm'
import { legalAcceptance } from '../database/schema'
import { CURRENT_LEGAL_VERSION } from '~~/shared/legal'

export async function hasAcceptedCurrentLegalVersion(userId: string): Promise<boolean> {
  const record = await db.query.legalAcceptance.findFirst({
    where: and(
      eq(legalAcceptance.userId, userId),
      eq(legalAcceptance.version, CURRENT_LEGAL_VERSION),
    ),
    columns: { id: true },
  })
  return Boolean(record)
}

/** Material document changes require affirmative re-acceptance. All protected
 * APIs fail closed; the dedicated status/accept endpoints authenticate without
 * this helper so the user can satisfy the precondition. The shared read-only
 * demo is company-controlled and exempt: visitors cannot bind an organisation
 * to Reqcore's agreements on behalf of the demo account. */
export async function requireCurrentLegalAcceptance(
  userId: string,
  email?: string | null,
): Promise<void> {
  // Self-hosted deployments under a signed agreement: their staff must not be
  // blocked mid-task until they accept *our* consumer terms for software
  // governed by *their* MSA. Enforced server-side rather than relying on the
  // public runtimeConfig flag the client reads, so the gate cannot be lifted
  // from the browser.
  if (!isLegalAcceptanceRequired()) return
  if (isDemoAccountEmail(email)) return
  if (await hasAcceptedCurrentLegalVersion(userId)) return
  throw createError({
    statusCode: 428,
    statusMessage: 'Accept the current Terms, Privacy Policy and DPA to continue',
    data: { code: 'LEGAL_REACCEPTANCE_REQUIRED', version: CURRENT_LEGAL_VERSION },
  })
}
