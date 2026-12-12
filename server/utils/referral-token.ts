/**
 * HMAC-signed tokens for the employee referral portal.
 *
 * Same shape as the candidate interview links (server/utils/interview-token.ts):
 * the token *is* the authorization, so employees never need an ATS account to
 * refer someone or to follow what happened to the people they referred.
 *
 * One difference matters. An interview token dies with the interview; a portal
 * token is a standing credential mailed to a member of staff, so it carries the
 * referrer's `portalTokenVersion` and is checked against the current value on
 * every request. Bumping that column — which is what offboarding does — retires
 * every link that person was ever sent, without invalidating anyone else's.
 */
import { createHmac, timingSafeEqual } from 'node:crypto'

/** Default token expiry: 365 days. Long-lived by design — it is a standing link. */
const DEFAULT_EXPIRY_MS = 365 * 24 * 60 * 60 * 1000
const TOKEN_PURPOSE = 'referral_portal'

interface TokenPayload {
  /** Referrer UUID */
  id: string
  /** Prevents this token from being replayed against another signed-link flow */
  purpose: typeof TOKEN_PURPOSE
  /** Referrer's portalTokenVersion at issue time */
  v: number
  /** Expiry timestamp (ms since epoch) */
  exp: number
}

function sign(payload: string, secret: string): string {
  return createHmac('sha256', secret).update(payload).digest('hex')
}

/**
 * Generate a signed referral portal token.
 *
 * Token format: base64url({id, purpose, v, exp}).signature
 */
export function generateReferralToken(
  referrerId: string,
  tokenVersion: number,
  secret: string,
  expiryMs: number = DEFAULT_EXPIRY_MS,
): string {
  const payload: TokenPayload = {
    id: referrerId,
    purpose: TOKEN_PURPOSE,
    v: tokenVersion,
    exp: Date.now() + expiryMs,
  }

  const payloadStr = Buffer.from(JSON.stringify(payload)).toString('base64url')
  return `${payloadStr}.${sign(payloadStr, secret)}`
}

/**
 * Verify and decode a referral portal token.
 *
 * Returns the payload, or null if the signature is invalid, the token is
 * expired, or it was minted for a different flow. The caller still has to
 * compare `v` against the referrer's current `portalTokenVersion` — this
 * function cannot reach the database.
 */
export function verifyReferralToken(
  token: string,
  secret: string,
): TokenPayload | null {
  const dotIndex = token.indexOf('.')
  if (dotIndex === -1) return null

  const payloadStr = token.slice(0, dotIndex)
  const providedSig = token.slice(dotIndex + 1)

  const expectedSig = sign(payloadStr, secret)
  if (providedSig.length !== expectedSig.length) return null

  let signaturesMatch: boolean
  try {
    signaturesMatch = timingSafeEqual(
      Buffer.from(providedSig, 'hex'),
      Buffer.from(expectedSig, 'hex'),
    )
  }
  catch {
    // Non-hex signature — Buffer.from produced a shorter buffer than expected.
    return null
  }
  if (!signaturesMatch) return null

  let decoded: unknown
  try {
    decoded = JSON.parse(Buffer.from(payloadStr, 'base64url').toString('utf8'))
  }
  catch {
    return null
  }

  if (typeof decoded !== 'object' || decoded === null) return null
  const payload = decoded as Record<string, unknown>

  if (typeof payload.id !== 'string' || payload.id.length === 0) return null
  if (payload.purpose !== TOKEN_PURPOSE) return null
  if (typeof payload.v !== 'number' || !Number.isInteger(payload.v)) return null
  if (typeof payload.exp !== 'number' || Date.now() > payload.exp) return null

  return { id: payload.id, purpose: TOKEN_PURPOSE, v: payload.v, exp: payload.exp }
}
