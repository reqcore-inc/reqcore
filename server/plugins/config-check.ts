/**
 * Nitro plugin: validate deployment-shaped configuration at boot.
 *
 * The failures this catches are all ones that are otherwise discovered by a
 * candidate — days later, in an email with a broken link, on a customer's
 * instance we cannot see. Failing at startup means the operator finds them
 * while they are still installing, which is the only cheap moment.
 *
 * Split into hard failures (refuse to boot) and warnings (boot, but say so).
 * The line between them: a hard failure would send wrong data to a third party
 * or produce candidate-facing links to the wrong host. A warning is a
 * configuration that is merely inconsistent.
 */
export default defineNitroPlugin(() => {
  if (import.meta.prerender) return

  const problems: string[] = []
  const warnings: string[] = []

  // ── Public URL ──
  // Every candidate-facing email builds links from this. There is no longer a
  // `https://reqcore.com` fallback (see server/utils/appUrl.ts), so a missing
  // value now throws at send time — which would be a *silent* failure inside a
  // background outbox worker. Surface it here instead.
  try {
    appBaseUrl()
  }
  catch (err) {
    problems.push(err instanceof Error ? err.message : String(err))
  }

  // ── Restricted egress consistency ──
  if (isOfflineMode()) {
    const posture = getEgressPosture()
    if (posture.unreachable.length > 0) {
      warnings.push(
        `OFFLINE_MODE=true, but these internet-only integrations are configured `
        + `and will fail: ${posture.unreachable.join(', ')}. Remove their `
        + `credentials, or point them at an internal equivalent.`,
      )
    }
    if (posture.suppressed.length > 0) {
      console.log(
        `[Reqcore] OFFLINE_MODE: suppressed ${posture.suppressed.join(', ')} — `
        + `this instance initiates no internet connections.`,
      )
    }
  }

  // ── Legal configuration ──
  // A deployment that stopped enforcing acceptance but still links to
  // reqcore.com's documents is the exact half-configured state that reads, in
  // a procurement review, as the vendor not having thought about it.
  if (!isLegalAcceptanceRequired()) {
    const urls = legalDocumentUrls()
    const stillHosted = Object.entries(urls)
      .filter(([, url]) => url.includes('reqcore.com'))
      .map(([key]) => key)
    if (stillHosted.length > 0) {
      warnings.push(
        `LEGAL_ACCEPTANCE_REQUIRED=false, but ${stillHosted.join(', ')} still `
        + `link to reqcore.com. Set LEGAL_TERMS_URL / LEGAL_PRIVACY_URL / `
        + `LEGAL_DPA_URL to your own documents so your staff are shown the `
        + `agreement that actually governs them.`,
      )
    }
  }

  for (const warning of warnings) {
    console.warn(`[Reqcore] ⚠️  ${warning}`)
    logWarn('config.warning', { detail: warning })
  }

  if (problems.length > 0) {
    const detail = problems.map(p => `  - ${p}`).join('\n')
    console.error(`\n[Reqcore] ❌ Invalid deployment configuration:\n${detail}\n`)
    // Refuse to serve. A running instance that silently emails wrong links is
    // worse than one that did not start: the second is obvious and reversible.
    throw new Error(`Invalid deployment configuration:\n${detail}`)
  }
})
