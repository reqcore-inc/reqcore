/**
 * HMAC-signed tokens for candidate-facing interview links.
 *
 * Tokens encode {id, purpose, exp} and are signed with BETTER_AUTH_SECRET
 * using HMAC-SHA256. This lets candidates respond to an interview, or pick a
 * time from a booking request, via a simple link — no authentication
 * required, no inbound email infrastructure needed. The `purpose` field keeps
 * the two link kinds from being swapped for one another.
 */
import { createHmac, timingSafeEqual } from 'node:crypto'

/** Default token expiry: 7 days */
const DEFAULT_EXPIRY_MS = 7 * 24 * 60 * 60 * 1000
const TOKEN_PURPOSE = 'interview_response'
const BOOKING_TOKEN_PURPOSE = 'interview_booking'
/**
 * A booking link keeps resolving for a while after the request expires so the
 * candidate lands on an "this link has expired" page instead of a bare 400.
 * The request row, not the token, decides whether a slot can still be booked.
 */
const BOOKING_TOKEN_GRACE_MS = 30 * 24 * 60 * 60 * 1000
const LEGACY_ACTIONS = ['accepted', 'declined', 'tentative']

interface TokenPayload {
  /** Interview UUID */
  id: string
  /** Prevents this token from being used by another signed-link flow */
  purpose: typeof TOKEN_PURPOSE
  /** Expiry timestamp (ms since epoch) */
  exp: number
}

interface DecodedTokenPayload {
  id?: unknown
  purpose?: unknown
  action?: unknown
  exp?: unknown
}

/**
 * Compute HMAC-SHA256 signature for a payload string.
 */
function sign(payload: string, secret: string): string {
  return createHmac('sha256', secret).update(payload).digest('hex')
}

/**
 * Generate a signed interview response token.
 *
 * Token format: base64url({id, purpose, exp}).signature
 * The signature prevents tampering; expiry prevents indefinite reuse.
 */
export function generateInterviewToken(
  interviewId: string,
  secret: string,
  expiryMs: number = DEFAULT_EXPIRY_MS,
): string {
  const payload: TokenPayload = {
    id: interviewId,
    purpose: TOKEN_PURPOSE,
    exp: Date.now() + expiryMs,
  }

  const payloadStr = Buffer.from(JSON.stringify(payload)).toString('base64url')
  const signature = sign(payloadStr, secret)

  return `${payloadStr}.${signature}`
}

/**
 * Check the signature and decode the payload of any signed link token.
 * Returns the raw payload if the signature is valid and the token has not
 * expired, or null otherwise. Callers check `purpose`.
 */
function decodeSignedToken(token: string, secret: string): DecodedTokenPayload | null {
  const dotIndex = token.indexOf('.')
  if (dotIndex === -1) return null

  const payloadStr = token.slice(0, dotIndex)
  const providedSig = token.slice(dotIndex + 1)

  // Verify signature with timing-safe comparison
  const expectedSig = sign(payloadStr, secret)
  if (providedSig.length !== expectedSig.length) return null

  const providedSigBuffer = Buffer.from(providedSig, 'hex')
  const expectedSigBuffer = Buffer.from(expectedSig, 'hex')
  if (providedSigBuffer.length !== expectedSigBuffer.length) return null

  const sigValid = timingSafeEqual(providedSigBuffer, expectedSigBuffer)
  if (!sigValid) return null

  // Decode and validate payload
  let decodedPayload: DecodedTokenPayload
  try {
    const decoded = Buffer.from(payloadStr, 'base64url').toString('utf-8')
    decodedPayload = JSON.parse(decoded) as DecodedTokenPayload
  }
  catch {
    return null
  }

  // Validate structure
  if (
    typeof decodedPayload.id !== 'string'
    || typeof decodedPayload.exp !== 'number'
  ) {
    return null
  }

  // Check expiry
  if (Date.now() > decodedPayload.exp) return null

  return decodedPayload
}

/**
 * Verify and decode an interview response token.
 * Returns the payload if valid, or null if the signature is invalid, the token
 * is expired, or it was issued for another purpose (e.g. a booking link).
 */
export function verifyInterviewToken(
  token: string,
  secret: string,
): TokenPayload | null {
  const decodedPayload = decodeSignedToken(token, secret)
  if (!decodedPayload) return null

  // Action-bound tokens were sent before the flow moved to one neutral link.
  const isLegacyResponseToken = typeof decodedPayload.action === 'string'
    && LEGACY_ACTIONS.includes(decodedPayload.action)
  if (decodedPayload.purpose !== TOKEN_PURPOSE && !isLegacyResponseToken) return null

  return {
    id: decodedPayload.id as string,
    purpose: TOKEN_PURPOSE,
    exp: decodedPayload.exp as number,
  }
}

/**
 * Build the candidate response URL for an interview.
 */
export function buildResponseUrl(
  baseUrl: string,
  interviewId: string,
  secret: string,
): string {
  const token = generateInterviewToken(interviewId, secret)
  return `${baseUrl}/interview/respond?token=${encodeURIComponent(token)}`
}

// ─────────────────────────────────────────────
// Self-service booking links
// ─────────────────────────────────────────────

interface BookingTokenPayload {
  /** Booking request UUID */
  id: string
  purpose: typeof BOOKING_TOKEN_PURPOSE
  exp: number
}

/**
 * Generate a signed booking-link token for an interview booking request.
 * The token outlives the request's own expiry by a grace period so the link
 * still opens to an explanatory page afterwards.
 */
export function generateBookingToken(
  requestId: string,
  secret: string,
  requestExpiresAt: Date,
): string {
  const payload: BookingTokenPayload = {
    id: requestId,
    purpose: BOOKING_TOKEN_PURPOSE,
    exp: requestExpiresAt.getTime() + BOOKING_TOKEN_GRACE_MS,
  }
  const payloadStr = Buffer.from(JSON.stringify(payload)).toString('base64url')
  return `${payloadStr}.${sign(payloadStr, secret)}`
}

/**
 * Verify a booking-link token. A response token never verifies here (and vice
 * versa): the purpose is part of the signed payload.
 */
export function verifyBookingToken(
  token: string,
  secret: string,
): BookingTokenPayload | null {
  const decodedPayload = decodeSignedToken(token, secret)
  if (!decodedPayload || decodedPayload.purpose !== BOOKING_TOKEN_PURPOSE) return null
  return {
    id: decodedPayload.id as string,
    purpose: BOOKING_TOKEN_PURPOSE,
    exp: decodedPayload.exp as number,
  }
}

/** Build the public URL where a candidate picks an interview time. */
export function buildBookingUrl(
  baseUrl: string,
  requestId: string,
  secret: string,
  requestExpiresAt: Date,
): string {
  const token = generateBookingToken(requestId, secret, requestExpiresAt)
  return `${baseUrl}/interview/book?token=${encodeURIComponent(token)}`
}
