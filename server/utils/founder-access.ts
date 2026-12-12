import { env } from './env'

/**
 * Pure access checks for the founder console. Kept free of side effects and
 * auto-imports so server/utils/auth.ts can import it without a cycle; the
 * request-level gate built on these lives in ./founder.ts.
 */

/** A mutation needs a session created within this window. */
export const FOUNDER_SESSION_MAX_AGE_MS = 12 * 60 * 60 * 1000

/** Error code the console UI keys on to offer "sign in again". */
export const FOUNDER_REAUTH_CODE = 'FOUNDER_REAUTH_REQUIRED'

/** Parse FOUNDER_EMAILS into a normalized set. Blank entries are dropped. */
export function parseFounderEmails(raw: string | undefined | null): Set<string> {
  if (!raw) return new Set()
  return new Set(
    raw.split(',')
      .map(entry => entry.trim().toLowerCase())
      .filter(entry => entry.length > 0 && entry.includes('@')),
  )
}

interface FounderCandidate {
  email?: string | null
  emailVerified?: boolean | null
}

/** Whether this user is an operator of the instance. Pure, for tests and the gate. */
export function isFounderUser(user: FounderCandidate | null | undefined, allowlist: Set<string>): boolean {
  if (!user?.email || user.emailVerified !== true) return false
  return allowlist.has(user.email.trim().toLowerCase())
}

/** The configured allowlist. Read per call so a redeploy with a new value applies. */
export function founderAllowlist(): Set<string> {
  return parseFounderEmails(env.FOUNDER_EMAILS)
}

/**
 * Whether a session is recent enough to change anything. Sessions are long-lived
 * and refreshed in place, so `createdAt` — when the person last actually signed
 * in — is the field that measures it, not `expiresAt`.
 */
export function isFreshFounderSession(createdAt: Date | string | null | undefined, now: Date = new Date()): boolean {
  if (!createdAt) return false
  const created = new Date(createdAt).getTime()
  if (Number.isNaN(created)) return false
  return now.getTime() - created <= FOUNDER_SESSION_MAX_AGE_MS
}

/**
 * Whether the request was sent by this app's own pages. Browsers always attach
 * Origin to a cross-site POST, so a request whose Origin is not ours is refused
 * — and so is one with none, since the console is only driven from its page.
 */
export function isSameOriginRequest(originHeader: string | undefined, allowedOrigins: string[]): boolean {
  if (!originHeader) return false
  let origin: string
  try {
    origin = new URL(originHeader).origin
  }
  catch {
    return false
  }
  return allowedOrigins.some((allowed) => {
    try {
      return new URL(allowed).origin === origin
    }
    catch {
      return false
    }
  })
}
