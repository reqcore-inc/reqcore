/**
 * Restricted-egress posture for this instance.
 *
 * `OFFLINE_MODE=true` is a claim the customer's security team will want to
 * verify, so it is implemented as one gate that every outbound code path
 * consults, and reported verbatim by `reqcorectl doctor`. A flag scattered
 * across five call sites is a flag nobody can audit — and "we checked the
 * other four" is not an answer that survives a vendor security review.
 *
 * Deliberately not inferred from anything else. An air-gapped deployment is
 * air-gapped because the operator declared it, not because some unrelated
 * variable happened to be unset.
 */

export interface EgressPosture {
  /** True when every internet-bound code path is disabled. */
  offline: boolean
  /**
   * The headline claim, reported verbatim by `reqcorectl doctor`:
   * `none` means this instance initiates no internet connections.
   */
  outbound: 'none' | 'allowed'
  /**
   * Internet integrations that are configured but actively disabled by
   * OFFLINE_MODE. Reported rather than silently dropped: an operator who set
   * POSTHOG_PUBLIC_KEY and sees no telemetry needs to know why, and an auditor
   * needs to see the suppression is real and not just absent config.
   */
  suppressed: string[]
  /**
   * Configured integrations that require internet access and will therefore
   * fail on this network. Named separately from `suppressed` because these are
   * a misconfiguration to fix, not a policy we are enforcing.
   */
  unreachable: string[]
  /**
   * Integrations that stay live in offline mode because their endpoint is
   * normally inside the customer's own network — an internal SMTP relay, an
   * internal OIDC provider. Disabling these would break the deployment rather
   * than secure it: SMTP is how an air-gapped instance sends mail at all.
   */
  localOnly: string[]
}

/** Whether this instance is configured for a network with no outbound access. */
export function isOfflineMode(): boolean {
  return env.OFFLINE_MODE === true
}

/**
 * The GitHub release check in `/api/updates/version` is the one internet call
 * the app makes on its own initiative. Off in offline mode: on a restricted
 * network it cannot succeed anyway, and a failing call on every page view
 * looks exactly like a phone-home attempt in the customer's egress logs.
 */
export function isUpdateCheckEnabled(): boolean {
  return !isOfflineMode()
}

/**
 * Analytics. False in offline mode even when POSTHOG_PUBLIC_KEY is set, so a
 * key inherited from a copied .env cannot quietly re-enable egress.
 */
export function isTelemetryEnabled(): boolean {
  if (isOfflineMode()) return false
  return !!process.env.POSTHOG_PUBLIC_KEY
}

/**
 * Lifecycle (activation) emails route through Resend, which is both egress and
 * a disclosure of a user's email address to a third party. Already fail-closed
 * by default; offline mode makes it unconditional.
 */
export function isLifecycleEmailEnabled(): boolean {
  if (isOfflineMode()) return false
  return env.LIFECYCLE_EMAILS_ENABLED === true
}

/**
 * Reported by `/api/updates/system` and collected into every `reqcorectl
 * doctor` bundle, so "this instance makes no outbound connections" is
 * something the customer can read off their own box instead of taking on
 * trust. Their firewall is the second, authoritative check — a vendor flag
 * they cannot verify is worth nothing to them, which is exactly why this is
 * reported rather than merely asserted in a datasheet.
 */
export function getEgressPosture(): EgressPosture {
  const offline = isOfflineMode()

  // Internet-bound and switched off by OFFLINE_MODE.
  const suppressible: Array<[string, boolean]> = [
    ['github-update-check', true],
    ['posthog', !!process.env.POSTHOG_PUBLIC_KEY],
    ['lifecycle-emails', env.LIFECYCLE_EMAILS_ENABLED === true],
  ]
  // Internet-bound vendor services that offline mode does not switch off
  // because they have no local equivalent — they simply will not work.
  const internetOnly: Array<[string, boolean]> = [
    ['resend', !!env.RESEND_API_KEY],
    ['stripe', !!env.STRIPE_SECRET_KEY],
    ['openrouter', !!env.OPENROUTER_API_KEY],
  ]
  // Endpoints that are normally inside the customer's own network.
  const local: Array<[string, boolean]> = [
    ['smtp', !!env.SMTP_HOST],
    ['oidc', !!env.OIDC_DISCOVERY_URL],
    ['s3', true],
  ]

  const names = (pairs: Array<[string, boolean]>) =>
    pairs.filter(([, on]) => on).map(([name]) => name)

  return {
    offline,
    outbound: offline ? 'none' : 'allowed',
    suppressed: offline ? names(suppressible) : [],
    unreachable: offline ? names(internetOnly) : [],
    localOnly: names(local),
  }
}
