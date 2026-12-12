import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { isLegalAcceptanceProtectedAuthMutation } from '../../server/utils/legal-auth-policy'
import {
  createSignupLegalProof,
  getSignupLegalProof,
  SIGNUP_LEGAL_PROOF_COOKIE,
  SIGNUP_LEGAL_PROOF_MAX_AGE_SECONDS,
  verifySignupLegalProof,
} from '../../server/utils/legal-signup-proof'

const ROOT = resolve(__dirname, '../..')
const read = (rel: string) => readFileSync(resolve(ROOT, rel), 'utf8')

describe('signup legal proof', () => {
  const secret = 'a'.repeat(32)
  const now = new Date('2026-09-02T12:00:00Z').getTime()

  it('accepts an untampered current-version proof from the auth cookie', () => {
    const proof = createSignupLegalProof(secret, now)
    const headers = new Headers({
      cookie: `another=value; ${SIGNUP_LEGAL_PROOF_COOKIE}=${encodeURIComponent(proof)}`,
    })

    expect(getSignupLegalProof(headers)).toBe(proof)
    expect(verifySignupLegalProof(proof, secret, now)).toBe(true)
  })

  it('rejects missing, tampered, wrongly signed, and expired proof', () => {
    const proof = createSignupLegalProof(secret, now)
    const tampered = `${proof.startsWith('a') ? 'b' : 'a'}${proof.slice(1)}`

    expect(verifySignupLegalProof(undefined, secret, now)).toBe(false)
    expect(verifySignupLegalProof(tampered, secret, now)).toBe(false)
    expect(verifySignupLegalProof(proof, 'b'.repeat(32), now)).toBe(false)
    expect(verifySignupLegalProof(
      proof,
      secret,
      now + SIGNUP_LEGAL_PROOF_MAX_AGE_SECONDS * 1000 + 1,
    )).toBe(false)
  })
})

describe('Better Auth legal re-acceptance gate', () => {
  it('covers organization, invitation, and billing mutations', () => {
    expect(isLegalAcceptanceProtectedAuthMutation('/organization/create', 'POST')).toBe(true)
    expect(isLegalAcceptanceProtectedAuthMutation('/organization/invite-member', 'POST')).toBe(true)
    expect(isLegalAcceptanceProtectedAuthMutation('/organization/accept-invitation', 'POST')).toBe(true)
    expect(isLegalAcceptanceProtectedAuthMutation('/subscription/upgrade', 'POST')).toBe(true)
    expect(isLegalAcceptanceProtectedAuthMutation('/subscription/billing-portal', 'POST')).toBe(true)
  })

  it('does not gate reads or unrelated authentication mutations', () => {
    expect(isLegalAcceptanceProtectedAuthMutation('/organization/list', 'GET')).toBe(false)
    expect(isLegalAcceptanceProtectedAuthMutation('/subscription/list', 'GET')).toBe(false)
    expect(isLegalAcceptanceProtectedAuthMutation('/sign-out', 'POST')).toBe(false)
    expect(isLegalAcceptanceProtectedAuthMutation('/sign-in/email', 'POST')).toBe(false)
  })

  it('applies the gate in the Better Auth catch-all before dispatch', () => {
    const authRoute = read('server/api/auth/[...all].ts')
    const gate = authRoute.indexOf('requireCurrentLegalAcceptance(session.user.id, session.user.email)')
    const dispatch = authRoute.indexOf('auth.handler(toWebRequest(event))')
    expect(gate).toBeGreaterThan(-1)
    expect(dispatch).toBeGreaterThan(gate)
  })
})
