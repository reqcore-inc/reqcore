/**
 * Org usage vs. plan limits — the numbers the billing UI shows free orgs so they
 * can see how close they are to the caps that the upsell is asking them to lift.
 *
 * Every meter mirrors a gate enforced elsewhere:
 *  - activeRoles  → assertActiveRoleLimit concurrent cap (server/utils/billing/plan.ts)
 *  - aiAnalysis   → assertPlatformBudget free-tier count gate (server/utils/ai/budget.ts)
 *  - aiAssistant  → assertChatbotAllowance prompt/credit gate (same file)
 *
 * `limit: null` means "no fixed cap on this tier" (e.g. paid analysis is a $
 * budget, agency roles are unlimited) and is JSON-safe, unlike Infinity.
 *
 * `aiAssistant` reports the exact prompt count on Free, where the public limit
 * is count-based. Paid tiers still report only a credit percentage, keeping raw
 * balances and the credit-to-cost rate private.
 */
import { and, eq, gte, ne, sql } from 'drizzle-orm'
import { analysisRun, candidateMessage } from '../../database/schema'
import { countOpenRoles, resolveOrgEntitlement } from './plan'
import {
  freeRunLimit,
  getChatbotCreditUsage,
  getFreeChatbotPromptUsage,
} from '../ai/budget'
import { creditPercentUsed } from '../ai/credits'
import {
  activeRoleLimitForTier,
  conversationCapStartFor,
  FREE_PLAN_CANDIDATE_CONVERSATION_LIMIT,
  tierUsesFreeAllowances,
  type BillingTier,
} from '../../../shared/billing'

export interface UsageMeter {
  used: number
  /** Hard cap on this tier, or null when there's no fixed count limit. */
  limit: number | null
}

export interface OrgUsage {
  tier: BillingTier
  activeRoles: UsageMeter
  aiAnalysis: UsageMeter
  aiAssistant: UsageMeter
  candidateConversations: UsageMeter
}

/** Count completed platform-paid AI runs for an org (lifetime). */
async function countPlatformRuns(orgId: string): Promise<number> {
  const [row] = await db
    .select({ total: sql<string>`count(*)` })
    .from(analysisRun)
    .where(and(
      eq(analysisRun.billingMode, 'platform'),
      eq(analysisRun.organizationId, orgId),
      eq(analysisRun.status, 'completed'),
    ))
  return Number(row?.total ?? 0)
}

/**
 * Count the distinct candidate conversations an org has started — those holding
 * at least one live (non-failed) outbound message. Mirrors the Free conversation
 * gate enforced in ee/server/utils/candidate-message-allowance.ts
 * (countStartedConversations); the number of messages within a thread is
 * irrelevant, only whether a slot is occupied.
 */
async function countStartedConversations(orgId: string, since: Date | null): Promise<number> {
  const [row] = await db
    .select({ total: sql<string>`count(distinct ${candidateMessage.conversationId})` })
    .from(candidateMessage)
    .where(and(
      eq(candidateMessage.organizationId, orgId),
      eq(candidateMessage.direction, 'outbound'),
      ne(candidateMessage.status, 'failed'),
      // Same window the gate enforces, so the meter can't read 9/5 on a tier the
      // cap only started applying to at GRANDFATHERED_CONVERSATION_CAP_START.
      ...(since ? [gte(candidateMessage.createdAt, since)] : []),
    ))
  return Number(row?.total ?? 0)
}

/**
 * Resolve an org's tier plus its usage against the plan caps. The analysis and
 * candidate-conversation meters only have a fixed limit on the free tier (paid
 * analysis is a monthly $ budget; paid messaging is unlimited), so their `limit`
 * is null for any paid tier. The assistant meter is populated on *every* tier,
 * as a percentage — see the file header.
 */
export async function getOrgUsage(orgId: string): Promise<OrgUsage> {
  const { tier, extraRoleSlots } = await resolveOrgEntitlement(orgId)

  // The open-role count comes from the same query the gate uses
  // (billing/plan.ts), so the meter can never disagree with what is enforced.
  const [openRoles, aiRuns, assistantUsage, conversations] = await Promise.all([
    countOpenRoles(orgId),
    countPlatformRuns(orgId),
    tierUsesFreeAllowances(tier)
      ? getFreeChatbotPromptUsage(orgId)
      : getChatbotCreditUsage(orgId, tier),
    countStartedConversations(orgId, conversationCapStartFor(tier)),
  ])

  // Role packs count: the meter has to read 4/6 for a Start org with a pack, or
  // it tells a paying customer they are over a limit they bought their way past.
  const roleLimit = activeRoleLimitForTier(tier, extraRoleSlots)

  return {
    tier,
    activeRoles: {
      used: openRoles,
      limit: Number.isFinite(roleLimit) ? roleLimit : null,
    },
    aiAnalysis: {
      used: aiRuns,
      limit: tierUsesFreeAllowances(tier) ? freeRunLimit() : null,
    },
    aiAssistant: tierUsesFreeAllowances(tier)
      ? { used: assistantUsage.used, limit: assistantUsage.allowance }
      : {
          // Percentage of a paid credit allowance, never its raw balance.
          used: creditPercentUsed(assistantUsage.used, assistantUsage.allowance),
          limit: 100,
        },
    candidateConversations: {
      used: conversations,
      limit: tierUsesFreeAllowances(tier) ? FREE_PLAN_CANDIDATE_CONVERSATION_LIMIT : null,
    },
  }
}
