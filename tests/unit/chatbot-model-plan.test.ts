/**
 * Which engine and which model a plan is allowed to decide, on the 2026-09 price
 * list: the assistant is included everywhere, *choosing its model* is Team.
 *
 * Three endpoints read this — starting a conversation, patching one, and the
 * turn itself — so the rule is a pure function and these tests are the contract
 * between them. What the assistant is allowed to *spend* is a separate gate,
 * covered in tests/unit/ai-budget-ledgers.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { chatbotPlanRestrictions } from '../../server/utils/chatbotPlan'
import { DEFAULT_CHATBOT_MODEL_ID, FREE_PLAN_CHATBOT_MODEL_ID } from '../../shared/chatbot-models'

const originalEnv = { ...process.env }

/** Stripe fully configured — the hosted mode where plan limits apply. */
function enableBilling() {
  process.env.STRIPE_SECRET_KEY = 'sk_test_x'
  process.env.STRIPE_WEBHOOK_SECRET = 'whsec_x'
}

function disableBilling() {
  for (const key of Object.keys(process.env)) {
    if (key.startsWith('STRIPE_')) delete process.env[key]
  }
}

beforeEach(enableBilling)
afterEach(() => { process.env = { ...originalEnv } })

describe('chatbotPlanRestrictions', () => {
  it('pins a Free org to the platform engine and the cheap model', () => {
    // Free is metered by a lifetime prompt count priced around this model, and
    // BYOK is a paid capability — a free org with its own key would get the
    // uncapped assistant for nothing.
    expect(chatbotPlanRestrictions('free')).toEqual({
      pinEngineToPlatform: true,
      canChooseModel: false,
      pinnedModel: FREE_PLAN_CHATBOT_MODEL_ID,
    })
  })

  it('gives Start the platform default model, not the Free one', () => {
    // Start pays for unlimited prompts. Taking away the *choice* is the sale;
    // moving it down onto the cheap model would be a downgrade nobody bought.
    const start = chatbotPlanRestrictions('solo')
    expect(start.canChooseModel).toBe(false)
    expect(start.pinnedModel).toBe(DEFAULT_CHATBOT_MODEL_ID)
    // Its own key still names its own model — BYOK is a Start entitlement.
    expect(start.pinEngineToPlatform).toBe(false)
  })

  it('lets Team and Enterprise choose', () => {
    for (const tier of ['team', 'agency'] as const) {
      expect(chatbotPlanRestrictions(tier)).toEqual({
        pinEngineToPlatform: false,
        canChooseModel: true,
        pinnedModel: null,
      })
    }
  })

  it('keeps the grandfathered bargain — its own key, its own model', () => {
    expect(chatbotPlanRestrictions('grandfathered').canChooseModel).toBe(true)
  })

  it('leaves a legacy Scale subscriber choosing, as they always could', () => {
    expect(chatbotPlanRestrictions('scale').canChooseModel).toBe(true)
  })

  it('gates nothing when billing is disabled (self-hosted)', () => {
    disableBilling()
    expect(chatbotPlanRestrictions('free')).toEqual({
      pinEngineToPlatform: false,
      canChooseModel: true,
      pinnedModel: null,
    })
  })
})
