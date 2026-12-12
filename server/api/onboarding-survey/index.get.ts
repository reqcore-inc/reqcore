import { and, eq } from 'drizzle-orm'
import { member, onboardingSurveyResponse, user } from '../../database/schema'

/**
 * Whether the current user has finished the onboarding survey, and whether
 * they must finish it before using the dashboard.
 *
 * Partial rows are saved per answer, so the presence of a row means nothing on
 * its own — completedAt is the source of truth.
 *
 * `required` is true only for a new account (`user.onboardingRequired`, false
 * for every account that existed before the flag) that owns the active
 * workspace and hasn't finished. Teammates who joined through an invitation
 * never have to: the survey asks about the company and sets the workspace's AI
 * choice, which is the creator's call. The require-org middleware sends a
 * required user to /onboarding/welcome until they finish.
 */
export default defineEventHandler(async (event) => {
  const session = await requireAuth(event)
  const userId = session.user.id
  const orgId = session.session.activeOrganizationId

  // The shared demo account never gets the onboarding survey (nor its
  // re-prompt banner) — it's a read-only showcase, not a real signup.
  if (isDemoAccountEmail(session.user.email)) {
    return { completed: true, required: false }
  }

  const [row, account, membership] = await Promise.all([
    db.query.onboardingSurveyResponse.findFirst({
      where: eq(onboardingSurveyResponse.userId, userId),
      columns: { completedAt: true },
    }),
    db.query.user.findFirst({
      where: eq(user.id, userId),
      columns: { onboardingRequired: true },
    }),
    orgId
      ? db.query.member.findFirst({
          where: and(eq(member.userId, userId), eq(member.organizationId, orgId)),
          columns: { role: true },
        })
      : Promise.resolve(undefined),
  ])

  const completed = !!row?.completedAt
  const ownsWorkspace = (membership?.role ?? '').split(',').map(r => r.trim()).includes('owner')

  return {
    completed,
    required: !completed && !!account?.onboardingRequired && ownsWorkspace,
  }
})
