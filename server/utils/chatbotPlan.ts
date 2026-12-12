/**
 * What an org's plan is allowed to decide about the assistant.
 *
 * Three endpoints pin the engine and the model — starting a conversation,
 * patching one, and the turn itself — and they have to agree, or a conversation
 * created under one rule streams under another and the customer is billed for a
 * model they were never offered. The rule lives here once.
 *
 * Two separate boundaries, deliberately not one:
 *
 *  - **Which engine.** Free is pinned to the platform engine, because BYOK is a
 *    paid entitlement (`byok`, Start and up) and a free workspace with its own
 *    key would get the uncapped assistant for nothing. Every paid tier picks its
 *    own engine.
 *  - **Which model.** Choosing one is a Team entitlement
 *    (`assistantModelChoice`). Below it the org gets a model chosen for it, not
 *    a lesser assistant: Free stays on the cheap model its lifetime prompt
 *    allowance is priced around, and Start — which pays for unlimited prompts —
 *    gets the platform default, the same model a Team org lands on before it
 *    picks anything.
 *
 * The model pin only reaches the platform engine. `resolveChatbotProvider` drops
 * it on a BYOK path, where the org's own config names the model — so a Start org
 * that brings its own key still runs whatever that key can run, which is the
 * BYOK entitlement it paid for.
 *
 * Billing-disabled (self-hosted) installs gate nothing, matching every other
 * plan check: the instance is running on its own key and its own bill.
 */
import { isBillingDisabled } from './billing/plan'
import { tierHasFeature, type BillingTier } from '../../shared/billing'
import { DEFAULT_CHATBOT_MODEL_ID, FREE_PLAN_CHATBOT_MODEL_ID } from '../../shared/chatbot-models'

export interface ChatbotPlanRestrictions {
  /** Free only: the conversation is forced onto the platform engine. */
  pinEngineToPlatform: boolean
  /** Whether the org may choose the platform model at all (Team and up). */
  canChooseModel: boolean
  /** The model to use when it may not — null when the org chooses for itself. */
  pinnedModel: string | null
}

export function chatbotPlanRestrictions(plan: BillingTier): ChatbotPlanRestrictions {
  if (isBillingDisabled()) {
    return { pinEngineToPlatform: false, canChooseModel: true, pinnedModel: null }
  }

  const pinEngineToPlatform = plan === 'free'
  const canChooseModel = tierHasFeature(plan, 'assistantModelChoice')

  return {
    pinEngineToPlatform,
    canChooseModel,
    pinnedModel: canChooseModel
      ? null
      : (plan === 'free' ? FREE_PLAN_CHATBOT_MODEL_ID : DEFAULT_CHATBOT_MODEL_ID),
  }
}
