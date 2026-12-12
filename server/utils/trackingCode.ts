/**
 * Short, unguessable codes for `?ref=` tracking links.
 *
 * Shared by recruiter-created campaign links and the personal links issued to
 * employees in the referral programme, so both live in the same `tracking_link`
 * code space and a collision retry means the same thing in both places.
 */

/** Generate a cryptographically random URL-safe tracking code (8 chars). */
export function generateTrackingCode(): string {
  const bytes = new Uint8Array(6)
  crypto.getRandomValues(bytes)
  // Base64url encoding without padding — 8 chars from 6 bytes
  return Buffer.from(bytes).toString('base64url')
}

/** True when a write failed because the generated code was already taken. */
export function isTrackingCodeCollision(err: unknown): boolean {
  return err instanceof Error && err.message.includes('unique')
}
