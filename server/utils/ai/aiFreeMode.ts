/**
 * Server-side enforcement of AI-Free mode. See shared/ai-features.ts.
 *
 * The UI hides AI controls, but this is what makes the promise true: every
 * path to a model goes through `resolveAnalysisProvider` /
 * `resolveChatbotProvider`, which call `assertAiFeatureEnabled` first, so an
 * AI-Free org gets a 403 before any data leaves the server.
 */
import { eq } from 'drizzle-orm'
import { orgSettings } from '../../database/schema'
import {
  AI_FREE_MODE_ERROR_CODE,
  aiFreeModeBlockedMessage,
  isAiFeatureEnabled,
  type AiFeature,
  type AiPolicy,
} from '../../../shared/ai-features'

export async function getOrgAiPolicy(orgId: string): Promise<AiPolicy> {
  const row = await db.query.orgSettings.findFirst({
    where: eq(orgSettings.organizationId, orgId),
    columns: { aiFreeMode: true },
  })
  return { aiFreeMode: row?.aiFreeMode ?? false }
}

export async function isAiFreeMode(orgId: string): Promise<boolean> {
  return (await getOrgAiPolicy(orgId)).aiFreeMode
}

/**
 * Throw a 403 if `feature` is turned off for this org.
 *
 * `feature` is null only for legacy callers that have not named their
 * feature yet; those are still blocked in AI-Free mode, just with a generic
 * message.
 */
export async function assertAiFeatureEnabled(orgId: string, feature: AiFeature | null): Promise<void> {
  const policy = await getOrgAiPolicy(orgId)
  const allowed = feature ? isAiFeatureEnabled(policy, feature) : !policy.aiFreeMode
  if (allowed) return
  throw createError({
    statusCode: 403,
    statusMessage: aiFreeModeBlockedMessage(feature),
    data: { code: AI_FREE_MODE_ERROR_CODE, feature },
  })
}
