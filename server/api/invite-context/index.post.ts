import { and, desc, eq } from 'drizzle-orm'
import { application, candidate, interview, invitationContext, member } from '../../database/schema'
import { createContextualInviteSchema } from '../../utils/schemas/invite-context'
import { grantJobRole, orgRoleForJobRole, resolveGrantee } from '../../utils/grants'
import { runWithInviteContext } from '../../utils/invite-context'
import { isCandidateAnonymous, loadAnonymousScreening, maskCandidate } from '../../utils/anonymousScreening'
import { inviteContextLandingPath } from '~~/shared/invite-context'
import type { JobRole } from '~~/shared/access'
import type { H3Event } from 'h3'

/**
 * POST /api/invite-context
 * Invite someone to one job, one candidate or one interview — from that
 * page, not from settings (shared/invite-context.ts).
 *
 * Three things happen in one step: the person is put on the hiring team of
 * the job the thing belongs to (so a scoped role can actually open it), an
 * org invitation goes out if they are not a member yet — with the email
 * naming what it is about — and the invitation remembers its context so
 * accepting lands them on this page. For an interview the invitee also goes
 * on the panel, which is what lets an `interviewer` reach that application.
 */

type Session = Awaited<ReturnType<typeof requirePermission>>

interface Target {
  /** Job title, candidate name or interview title. */
  label: string
  /** The job the access goes through; null for a candidate with no application. */
  jobId: string | null
  jobTitle: string | null
  /** Interview time, formatted, for the email. */
  when: string | null
  defaultJobRole: JobRole
  interview: { id: string, interviewers: string[] } | null
}

async function resolveTarget(
  event: H3Event,
  session: Session,
  body: { resourceType: 'job' | 'candidate' | 'interview', resourceId: string, applicationId?: string },
): Promise<Target> {
  const orgId = session.session.activeOrganizationId

  if (body.resourceType === 'job') {
    const { job } = await requireJobAccess(event, session, body.resourceId, 'manage')
    return { label: job.title, jobId: job.id, jobTitle: null, when: null, defaultJobRole: 'hiring_manager', interview: null }
  }

  if (body.resourceType === 'candidate') {
    await requireCandidateAccess(event, session, body.resourceId, 'view')
    const row = await db.query.candidate.findFirst({
      where: and(eq(candidate.id, body.resourceId), eq(candidate.organizationId, orgId)),
      columns: { id: true, firstName: true, lastName: true, displayName: true, email: true, phone: true, gender: true, dateOfBirth: true },
      with: { applications: { columns: { id: true, status: true, createdAt: true } } },
    })
    if (!row) throw createError({ statusCode: 404, statusMessage: 'Candidate not found' })

    // Under blind screening the inviter sees an alias, so the email must too.
    const screening = await loadAnonymousScreening(orgId)
    const { applications: apps, ...person } = row
    const masked = maskCandidate(person, isCandidateAnonymous(apps, screening))
    const label = masked.anonymized
      ? `candidate ${masked.anonymousAlias}`
      : (masked.displayName?.trim() || `${masked.firstName} ${masked.lastName}`.trim())

    // The access goes through one of their applications: the one chosen, or
    // the latest. `manage` on that job is what adding to a hiring team takes.
    let chosen: { id: string, jobId: string } | undefined
    if (body.applicationId) {
      const { application: app } = await requireApplicationAccess(event, session, body.applicationId, 'manage')
      if (app.candidateId !== row.id) {
        throw createError({ statusCode: 400, statusMessage: 'That application belongs to another candidate' })
      }
      chosen = { id: app.id, jobId: app.jobId }
    } else {
      const latest = await db.query.application.findFirst({
        where: and(eq(application.organizationId, orgId), eq(application.candidateId, row.id)),
        columns: { id: true, jobId: true },
        orderBy: [desc(application.createdAt)],
      })
      if (latest) {
        await requireJobAccess(event, session, latest.jobId, 'manage')
        chosen = latest
      }
    }

    if (!chosen) {
      return { label, jobId: null, jobTitle: null, when: null, defaultJobRole: 'hiring_manager', interview: null }
    }
    const { job } = await requireJobAccess(event, session, chosen.jobId, 'view')
    return { label, jobId: job.id, jobTitle: job.title, when: null, defaultJobRole: 'hiring_manager', interview: null }
  }

  const row = await db.query.interview.findFirst({
    where: and(eq(interview.id, body.resourceId), eq(interview.organizationId, orgId)),
    columns: { id: true, title: true, scheduledAt: true, timezone: true, applicationId: true, interviewers: true },
  })
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Interview not found' })
  // Shaping the panel is scheduling; the hiring-team row itself needs manage.
  const { job } = await requireApplicationAccess(event, session, row.applicationId, 'schedule')
  await requireJobAccess(event, session, job.id, 'manage')

  let when: string | null = null
  try {
    when = new Intl.DateTimeFormat('en-GB', { dateStyle: 'full', timeStyle: 'short', timeZone: row.timezone }).format(row.scheduledAt)
  } catch {
    when = row.scheduledAt.toISOString()
  }

  return {
    label: row.title,
    jobId: job.id,
    jobTitle: job.title,
    when,
    defaultJobRole: 'interviewer',
    interview: { id: row.id, interviewers: row.interviewers ?? [] },
  }
}

const SCOPED_ORG_ROLES = new Set(['hiringManager', 'interviewer'])

export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { invitation: ['create'] })
  const orgId = session.session.activeOrganizationId
  const body = await readValidatedBody(event, createContextualInviteSchema.parse)

  const target = await resolveTarget(event, session, body)
  const jobRole = body.jobRole ?? target.defaultJobRole
  const orgRole = body.orgRole ?? orgRoleForJobRole(jobRole)
  const note = body.note?.trim() || null

  // A scoped role reaches candidates only through jobs it is on. With no job
  // to attach, the invitation would open onto nothing.
  if (!target.jobId && SCOPED_ORG_ROLES.has(orgRole)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'This candidate has no application to attach the access to. Invite them as an admin or recruiter instead.',
    })
  }

  const grantee = await runWithInviteContext(
    { resourceType: body.resourceType, label: target.label, jobTitle: target.jobTitle, when: target.when, note },
    () => resolveGrantee({
      organizationId: orgId,
      userId: body.userId,
      email: body.email,
      orgRole,
      headers: event.headers,
      inviter: session.user,
    }),
  )

  if (grantee.kind === 'user' && !target.jobId) {
    const membership = await db.query.member.findFirst({
      where: and(eq(member.organizationId, orgId), eq(member.userId, grantee.userId)),
      columns: { role: true },
    })
    if (membership && SCOPED_ORG_ROLES.has(membership.role)) {
      throw createError({
        statusCode: 400,
        statusMessage: `${grantee.name ?? grantee.email} only sees candidates through the roles they are on, and this candidate has no application to attach.`,
      })
    }
  }

  let grantId: string | null = null
  if (target.jobId) {
    const row = await grantJobRole({
      organizationId: orgId,
      jobId: target.jobId,
      grantee,
      role: jobRole,
      createdById: session.user.id,
    })
    grantId = row.id
  }

  // On the panel by email: that is how a panellist reaches the application
  // (server/utils/access.ts panelMembershipCondition), and what the page lists.
  if (target.interview) {
    const email = grantee.email.toLowerCase()
    const current = target.interview.interviewers
    const onPanel = current.some(name => name.trim().toLowerCase() === email)
    if (!onPanel && current.length < 20) {
      await db
        .update(interview)
        .set({ interviewers: [...current, grantee.email], updatedAt: new Date() })
        .where(eq(interview.id, target.interview.id))
    }
  }

  if (grantee.kind === 'invitee' && grantee.invitationId) {
    await db.insert(invitationContext).values({
      invitationId: grantee.invitationId,
      organizationId: orgId,
      resourceType: body.resourceType,
      resourceId: body.resourceId,
      jobId: target.jobId,
      note,
      createdById: session.user.id,
    })
  }

  recordActivity({
    organizationId: orgId,
    actorId: session.user.id,
    action: grantee.kind === 'invitee' ? 'member_invited' : 'member_role_changed',
    resourceType: body.resourceType,
    resourceId: body.resourceId,
    metadata: {
      email: grantee.email,
      userId: grantee.kind === 'user' ? grantee.userId : null,
      invited: grantee.kind === 'invitee',
      jobId: target.jobId,
      grantId,
      jobRole: target.jobId ? jobRole : null,
      orgRole: grantee.kind === 'invitee' ? orgRole : null,
    },
  })

  return {
    kind: grantee.kind === 'invitee' ? 'invited' as const : 'granted' as const,
    email: grantee.email,
    name: grantee.kind === 'user' ? grantee.name : null,
    landingPath: inviteContextLandingPath(body),
    jobRole: target.jobId ? jobRole : null,
  }
})
