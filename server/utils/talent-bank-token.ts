/**
 * Signed links for a candidate to manage their talent-bank consent.
 *
 * Same construction as the referral portal token (server/utils/referral-token.ts).
 * The link is mailed to the candidate and is the only credential they have:
 * there is no candidate account. It identifies the candidate row and nothing
 * else — whether they are still on file is read from the database on every
 * request, so a withdrawn candidate who clicks an old link sees "you are not
 * on file" rather than a silent re-consent.
 *
 * Expiry is long on purpose. The withdraw link in the confirmation email must
 * keep working for the whole period the candidate agreed to, and a little
 * beyond so a late click on the renewal reminder still lands.
 */
import { createHmac, timingSafeEqual } from 'node:crypto'

const TOKEN_PURPOSE = 'talent_bank'
/** 40 months covers the longest allowed retention period plus slack. */
const DEFAULT_EXPIRY_MS = 40 * 31 * 24 * 60 * 60 * 1000

interface TokenPayload {
  /** Candidate UUID */
  id: string
  purpose: typeof TOKEN_PURPOSE
  exp: number
}

function sign(payload: string, secret: string): string {
  return createHmac('sha256', secret).update(payload).digest('hex')
}

export function generateTalentBankToken(
  candidateId: string,
  secret: string,
  expiryMs: number = DEFAULT_EXPIRY_MS,
): string {
  const payload: TokenPayload = { id: candidateId, purpose: TOKEN_PURPOSE, exp: Date.now() + expiryMs }
  const payloadStr = Buffer.from(JSON.stringify(payload)).toString('base64url')
  return `${payloadStr}.${sign(payloadStr, secret)}`
}

export function verifyTalentBankToken(token: string, secret: string): TokenPayload | null {
  const dotIndex = token.indexOf('.')
  if (dotIndex === -1) return null

  const payloadStr = token.slice(0, dotIndex)
  const providedSig = token.slice(dotIndex + 1)
  const expectedSig = sign(payloadStr, secret)
  if (providedSig.length !== expectedSig.length) return null

  let signaturesMatch: boolean
  try {
    signaturesMatch = timingSafeEqual(Buffer.from(providedSig, 'hex'), Buffer.from(expectedSig, 'hex'))
  }
  catch {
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
  if (typeof payload.exp !== 'number' || Date.now() > payload.exp) return null

  return { id: payload.id, purpose: TOKEN_PURPOSE, exp: payload.exp }
}
