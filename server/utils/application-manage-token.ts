/**
 * Signed links for an applicant to view and update one application.
 *
 * Same construction as the talent-bank and referral-portal tokens: an HMAC over
 * a small payload, mailed to the applicant, and the only credential they have —
 * there is no candidate account. The token names the application and nothing
 * else; whether it can still be edited is read from the database on every
 * request, so an old link never outlives a decision or a closed job.
 *
 * Shorter-lived than the talent-bank link because it grants more: anyone
 * holding it can change the application. An applicant whose link expired asks
 * for a fresh one on /application with their email.
 */
import { createHmac, timingSafeEqual } from 'node:crypto'

const TOKEN_PURPOSE = 'application_manage'
/** 30 days: long enough to come back after an interview invite, short enough to limit a forwarded link. */
export const APPLICATION_MANAGE_LINK_TTL_MS = 30 * 24 * 60 * 60 * 1000

interface TokenPayload {
  /** Application UUID */
  id: string
  purpose: typeof TOKEN_PURPOSE
  exp: number
}

function sign(payload: string, secret: string): string {
  return createHmac('sha256', secret).update(payload).digest('hex')
}

export function generateApplicationManageToken(
  applicationId: string,
  secret: string,
  expiryMs: number = APPLICATION_MANAGE_LINK_TTL_MS,
): string {
  const payload: TokenPayload = { id: applicationId, purpose: TOKEN_PURPOSE, exp: Date.now() + expiryMs }
  const payloadStr = Buffer.from(JSON.stringify(payload)).toString('base64url')
  return `${payloadStr}.${sign(payloadStr, secret)}`
}

export type ManageTokenResult =
  | { ok: true, applicationId: string }
  /**
   * A genuine link past its expiry still proves which application it was for,
   * which is enough to mail a fresh link to the address on file — never enough
   * to read or change the application.
   */
  | { ok: false, reason: 'expired', applicationId: string }
  | { ok: false, reason: 'invalid' }

/**
 * Verify a manage token. Distinguishes "expired" from "invalid" so the page can
 * offer a fresh link for the first and simply refuse the second.
 */
export function verifyApplicationManageToken(token: string, secret: string, now: number = Date.now()): ManageTokenResult {
  const dotIndex = token.indexOf('.')
  if (dotIndex === -1) return { ok: false, reason: 'invalid' }

  const payloadStr = token.slice(0, dotIndex)
  const providedSig = token.slice(dotIndex + 1)
  const expectedSig = sign(payloadStr, secret)
  if (providedSig.length !== expectedSig.length) return { ok: false, reason: 'invalid' }

  try {
    if (!timingSafeEqual(Buffer.from(providedSig, 'hex'), Buffer.from(expectedSig, 'hex'))) {
      return { ok: false, reason: 'invalid' }
    }
  }
  catch {
    return { ok: false, reason: 'invalid' }
  }

  let decoded: unknown
  try {
    decoded = JSON.parse(Buffer.from(payloadStr, 'base64url').toString('utf8'))
  }
  catch {
    return { ok: false, reason: 'invalid' }
  }

  const payload = decoded as Partial<TokenPayload>
  if (payload.purpose !== TOKEN_PURPOSE || typeof payload.id !== 'string' || typeof payload.exp !== 'number') {
    return { ok: false, reason: 'invalid' }
  }
  if (payload.exp <= now) return { ok: false, reason: 'expired', applicationId: payload.id }

  return { ok: true, applicationId: payload.id }
}
