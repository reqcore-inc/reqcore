/**
 * The moment an organization is refused something because of its plan.
 *
 * Four of these exist, and each one is an org using more than it pays for while
 * someone is still at the keyboard: the role cap (402), the free AI-run
 * allowance, the started-conversation cap and the assistant prompt cap. They are
 * the only signals the product emits that mean "this customer needs the next
 * tier *today*", which is why they leave the codebase as their own PostHog event
 * rather than as one more `api error` among thousands.
 *
 * Fire-and-forget on purpose: a refused role must not also fail because
 * telemetry is down, so every path here swallows its own errors. The structured
 * log line is emitted first, so an instance with no PostHog key (self-hosted,
 * OFFLINE_MODE) still has a record of the refusal.
 *
 * Alerting on `billing upsell_signal` in PostHog is what turns this into a call
 * within the hour; the event carries the org group so the notification names the
 * customer rather than a user id.
 */
import { logInfo } from '../logger'
import { useServerPostHog } from '../posthog'
import type { BillingTier } from '../../../shared/billing'

export type UpsellSignal =
  /** Tried to open one role more than the tier (plus packs) allows. */
  | 'active_role_limit'
  /** Ran out of an allowance the Free tier meters by count (AI runs, prompts, conversations). */
  | 'free_allowance_exhausted'

export interface UpsellSignalInput {
  signal: UpsellSignal
  orgId: string
  tier: BillingTier
  /** Signal-specific detail (the cap, what was used, which allowance). */
  properties?: Record<string, unknown>
}

/**
 * Record that a plan gate just refused an org, for sales alerting.
 *
 * Never throws and never awaits: callers are on the request path of the action
 * being refused, and the refusal itself is the thing that has to happen.
 */
export function reportUpsellSignal({ signal, orgId, tier, properties }: UpsellSignalInput): void {
  const attributes = { signal, organization_id: orgId, tier, ...properties }

  try {
    logInfo('billing.upsell_signal', attributes)
  }
  catch {
    // Logging must never break the refusal it is describing.
  }

  try {
    const ph = useServerPostHog()
    if (!ph) return

    ph.capture({
      // No session here — the gates run deep in the request, below auth. The org
      // group is what sales acts on anyway; the person who hit the wall is
      // recoverable from the surrounding `api error` event.
      distinctId: `org:${orgId}`,
      event: 'billing upsell_signal',
      groups: { organization: orgId },
      properties: attributes,
    })
  }
  catch {
    // Tracking must never break the primary operation.
  }
}
