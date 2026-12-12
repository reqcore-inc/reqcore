import { FOUNDER_SESSION_MAX_AGE_MS } from '../../utils/founder-access'

/**
 * GET /api/founder/me
 * Whether the caller may use the founder console. 404 for everyone else — the
 * page uses this to decide whether to render at all.
 */
export default defineEventHandler(async (event) => {
  const session = await requireFounder(event)
  const createdAt = new Date(session.session.createdAt).getTime()
  return {
    email: session.user.email,
    // When mutations will start asking for a fresh sign-in.
    sessionFreshUntil: new Date(createdAt + FOUNDER_SESSION_MAX_AGE_MS).toISOString(),
  }
})
