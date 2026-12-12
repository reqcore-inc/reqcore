/**
 * Signed links for an applicant to reopen one saved draft.
 *
 * Same construction as the application-manage token (an HMAC over a small
 * payload, mailed to the applicant), with its own purpose so neither kind of
 * link can stand in for the other. The token names the draft and nothing else;
 * everything about it is read from the database on each request.
 */
import { createHmac, timingSafeEqual } from 'node:crypto'
import { DRAFT_LINK_TTL_MS } from '../../shared/application-drafts'

const TOKEN_PURPOSE = 'application_draft'

interface TokenPayload {
  id: string
  purpose: typeof TOKEN_PURPOSE
  exp: number
}

function sign(payload: string, secret: string): string {
  return createHmac('sha256', secret).update(payload).digest('hex')
}

export function generateApplicationDraftToken(draftId: string, secret: string, expiryMs: number = DRAFT_LINK_TTL_MS): string {
  const payload: TokenPayload = { id: draftId, purpose: TOKEN_PURPOSE, exp: Date.now() + expiryMs }
  const payloadStr = Buffer.from(JSON.stringify(payload)).toString('base64url')
  return `${payloadStr}.${sign(payloadStr, secret)}`
}

export type DraftTokenResult =
  | { ok: true, draftId: string }
  | { ok: false, reason: 'expired' | 'invalid' }

export function verifyApplicationDraftToken(token: string, secret: string, now: number = Date.now()): DraftTokenResult {
  const dotIndex = token.indexOf('.')
  if (dotIndex === -1) return { ok: false, reason: 'invalid' }
  const payloadStr = token.slice(0, dotIndex)
  const providedSig = token.slice(dotIndex + 1)
  const expectedSig = sign(payloadStr, secret)
  if (providedSig.length !== expectedSig.length) return { ok: false, reason: 'invalid' }
  try {
    if (!timingSafeEqual(Buffer.from(providedSig, 'hex'), Buffer.from(expectedSig, 'hex'))) return { ok: false, reason: 'invalid' }
  }
  catch {
    return { ok: false, reason: 'invalid' }
  }
  let payload: Partial<TokenPayload>
  try {
    payload = JSON.parse(Buffer.from(payloadStr, 'base64url').toString('utf8'))
  }
  catch {
    return { ok: false, reason: 'invalid' }
  }
  if (payload.purpose !== TOKEN_PURPOSE || typeof payload.id !== 'string' || typeof payload.exp !== 'number') {
    return { ok: false, reason: 'invalid' }
  }
  if (payload.exp <= now) return { ok: false, reason: 'expired' }
  return { ok: true, draftId: payload.id }
}
