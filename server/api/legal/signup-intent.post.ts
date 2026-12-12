import { z } from 'zod'
import {
  createSignupLegalProof,
  SIGNUP_LEGAL_PROOF_COOKIE,
  SIGNUP_LEGAL_PROOF_MAX_AGE_SECONDS,
} from '../../utils/legal-signup-proof'

const bodySchema = z.object({
  accepted: z.literal(true),
  businessUse: z.literal(true),
}).strict()

export default defineEventHandler(async (event) => {
  await readValidatedBody(event, bodySchema.parse)

  setCookie(event, SIGNUP_LEGAL_PROOF_COOKIE, createSignupLegalProof(env.BETTER_AUTH_SECRET), {
    httpOnly: true,
    secure: !import.meta.dev,
    sameSite: 'lax',
    maxAge: SIGNUP_LEGAL_PROOF_MAX_AGE_SECONDS,
    path: '/api/auth',
  })

  return { accepted: true }
})
