import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { CURRENT_LEGAL_VERSION } from '~~/shared/legal'

export const SIGNUP_LEGAL_PROOF_COOKIE = 'reqcore_signup_legal'
export const SIGNUP_LEGAL_PROOF_MAX_AGE_SECONDS = 30 * 60

interface SignupLegalProofPayload {
  purpose: 'signup_legal_acceptance'
  version: string
  issuedAt: number
  expiresAt: number
  nonce: string
}

function sign(payload: string, secret: string): string {
  return createHmac('sha256', secret).update(payload).digest('base64url')
}

export function createSignupLegalProof(secret: string, now = Date.now()): string {
  const payload: SignupLegalProofPayload = {
    purpose: 'signup_legal_acceptance',
    version: CURRENT_LEGAL_VERSION,
    issuedAt: now,
    expiresAt: now + SIGNUP_LEGAL_PROOF_MAX_AGE_SECONDS * 1000,
    nonce: randomBytes(16).toString('base64url'),
  }
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url')
  return `${encoded}.${sign(encoded, secret)}`
}

export function verifySignupLegalProof(
  token: string | undefined,
  secret: string,
  now = Date.now(),
): boolean {
  if (!token) return false
  const separator = token.lastIndexOf('.')
  if (separator <= 0) return false

  const encoded = token.slice(0, separator)
  const providedSignature = Buffer.from(token.slice(separator + 1), 'base64url')
  const expectedSignature = Buffer.from(sign(encoded, secret), 'base64url')
  if (
    providedSignature.length !== expectedSignature.length
    || !timingSafeEqual(providedSignature, expectedSignature)
  ) return false

  try {
    const payload = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8'),
    ) as Partial<SignupLegalProofPayload>

    return payload.purpose === 'signup_legal_acceptance'
      && payload.version === CURRENT_LEGAL_VERSION
      && typeof payload.issuedAt === 'number'
      && typeof payload.expiresAt === 'number'
      && typeof payload.nonce === 'string'
      && payload.nonce.length > 0
      && payload.issuedAt <= now + 60_000
      && payload.expiresAt >= now
      && payload.expiresAt - payload.issuedAt === SIGNUP_LEGAL_PROOF_MAX_AGE_SECONDS * 1000
  }
  catch {
    return false
  }
}

export function getSignupLegalProof(headers?: Headers): string | undefined {
  const cookieHeader = headers?.get('cookie')
  if (!cookieHeader) return undefined

  for (const cookie of cookieHeader.split(';')) {
    const separator = cookie.indexOf('=')
    if (separator < 0) continue
    if (cookie.slice(0, separator).trim() !== SIGNUP_LEGAL_PROOF_COOKIE) continue
    try {
      return decodeURIComponent(cookie.slice(separator + 1).trim())
    }
    catch {
      return undefined
    }
  }
  return undefined
}

export function hasValidSignupLegalProof(headers: Headers | undefined, secret: string): boolean {
  return verifySignupLegalProof(getSignupLegalProof(headers), secret)
}
