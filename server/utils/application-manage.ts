/**
 * The living application, server side: resolving an applicant's manage link to
 * their application, deciding whether it can still be edited, and mailing the
 * links that get them back in.
 *
 * There is no candidate account. The signed link (application-manage-token.ts)
 * is the credential, and every request re-reads the application, so a link
 * never outlives a decision or a closed job.
 */
import { and, asc, desc, eq, sql } from 'drizzle-orm'
import {
  application, candidate, document, job, jobQuestion, organization, orgSettings, questionResponse,
} from '../database/schema'
import {
  applicationEditBlock, canApplicantWithdraw, type AnswerValue, type ApplicationEditBlock,
} from '../../shared/application-revisions'
import { isJobPubliclyReachable } from '../../shared/job-types'
import type { QuestionCondition } from '../../shared/question-conditions'
import { generateApplicationManageToken, verifyApplicationManageToken } from './application-manage-token'
import { appBaseUrl } from './appUrl'
import { sendApplicationLinksEmail, sendApplicationReceivedEmail } from './email'
import { jobAcceptsApplications } from './jobAvailability'
import { pipelineStagesByKey } from './pipelineStages'
import { recordActivity } from './recordActivity'
import { syncReferralForApplication } from './referrals'
import { orgContentLanguage } from './emails/org-language'
import { getDemoOrgIds, getWriteGuardedDemoSlugs } from './demoOrg'
import { createPreviewReadOnlyError } from './previewReadOnly'

/** The org's living-application switch. No settings row means the default: on. */
export async function livingApplicationsEnabled(organizationId: string): Promise<boolean> {
  const row = await db.query.orgSettings.findFirst({
    where: eq(orgSettings.organizationId, organizationId),
    columns: { livingApplicationsEnabled: true },
  })
  return row?.livingApplicationsEnabled ?? true
}

/** The link an applicant uses to view and update one application. */
export function applicationManageUrl(applicationId: string): string {
  const token = generateApplicationManageToken(applicationId, env.BETTER_AUTH_SECRET)
  return `${appBaseUrl()}/application/${encodeURIComponent(token)}`
}

/** Question types the applicant can edit in place. Files are replaced, not edited, and are out of scope here. */
export function isEditableQuestionType(type: string): boolean {
  return type !== 'file_upload'
}

export interface ManageContext {
  application: {
    id: string
    organizationId: string
    candidateId: string
    jobId: string
    status: string
    coverLetterText: string | null
    createdAt: Date
    withdrawnAt: Date | null
  }
  candidate: { id: string, firstName: string, lastName: string, email: string, phone: string | null }
  job: {
    id: string
    slug: string
    title: string
    kind: string
    phoneRequirement: 'hidden' | 'optional' | 'required'
    resumeRequirement: 'hidden' | 'optional' | 'required'
    requireCoverLetter: boolean
    /** True when the public job page still exists (so the page can borrow its branding). */
    publiclyReachable: boolean
  }
  organizationName: string
  questions: {
    id: string, type: string, label: string, description: string | null, required: boolean, options: string[] | null
    showIf: QuestionCondition | null
  }[]
  /** questionId → current answer (editable questions only). */
  answers: Record<string, AnswerValue>
  /** The newest résumé on file for the candidate. */
  resume: { id: string, filename: string, createdAt: Date } | null
  editBlock: ApplicationEditBlock | null
  /**
   * Whether the applicant may still withdraw: no decision yet and not already
   * withdrawn. Unlike editing, a closed deadline or the living-application
   * setting does not stop it — taking yourself out of the running is always
   * the applicant's call until the funder has decided.
   */
  canWithdraw: boolean
}

/** Load everything the manage page and the update endpoint need, by application id. */
export async function loadManageContext(applicationId: string): Promise<ManageContext | null> {
  const app = await db.query.application.findFirst({
    where: eq(application.id, applicationId),
    columns: {
      id: true, organizationId: true, candidateId: true, jobId: true, status: true,
      coverLetterText: true, createdAt: true, withdrawnAt: true,
    },
  })
  if (!app) return null

  const [cand, jobRow, org, questions, responses, resumeRow, stages, featureEnabled] = await Promise.all([
    db.query.candidate.findFirst({
      where: eq(candidate.id, app.candidateId),
      columns: { id: true, firstName: true, lastName: true, email: true, phone: true, quarantinedAt: true },
    }),
    db.query.job.findFirst({
      where: eq(job.id, app.jobId),
      columns: {
        id: true, slug: true, title: true, kind: true, status: true, validThrough: true, visibility: true,
        phoneRequirement: true, resumeRequirement: true, requireCoverLetter: true,
      },
    }),
    db.query.organization.findFirst({ where: eq(organization.id, app.organizationId), columns: { name: true } }),
    db.select({
      id: jobQuestion.id, type: jobQuestion.type, label: jobQuestion.label, description: jobQuestion.description,
      required: jobQuestion.required, options: jobQuestion.options, showIf: jobQuestion.showIf,
    })
      .from(jobQuestion)
      .where(eq(jobQuestion.jobId, app.jobId))
      .orderBy(asc(jobQuestion.displayOrder), asc(jobQuestion.createdAt)),
    db.select({ questionId: questionResponse.questionId, value: questionResponse.value })
      .from(questionResponse)
      .where(eq(questionResponse.applicationId, app.id)),
    db.select({ id: document.id, filename: document.originalFilename, createdAt: document.createdAt })
      .from(document)
      .where(and(eq(document.candidateId, app.candidateId), eq(document.type, 'resume')))
      .orderBy(desc(document.createdAt))
      .limit(1),
    pipelineStagesByKey(app.organizationId),
    livingApplicationsEnabled(app.organizationId),
  ])

  // A quarantined candidate is on their way to erasure: the link stops working.
  if (!cand || cand.quarantinedAt || !jobRow || !org) return null

  const editable = questions.filter(q => isEditableQuestionType(q.type))
  const editableIds = new Set(editable.map(q => q.id))
  const answers: Record<string, AnswerValue> = {}
  for (const r of responses) {
    if (editableIds.has(r.questionId)) answers[r.questionId] = r.value as AnswerValue
  }

  return {
    application: app,
    candidate: { id: cand.id, firstName: cand.firstName, lastName: cand.lastName, email: cand.email, phone: cand.phone },
    job: {
      id: jobRow.id,
      slug: jobRow.slug,
      title: jobRow.title,
      kind: jobRow.kind,
      phoneRequirement: jobRow.phoneRequirement,
      resumeRequirement: jobRow.resumeRequirement,
      requireCoverLetter: jobRow.requireCoverLetter,
      publiclyReachable: isJobPubliclyReachable(jobRow),
    },
    organizationName: org.name,
    questions: editable.map(q => ({ ...q, options: (q.options as string[] | null) ?? null })),
    answers,
    resume: resumeRow[0] ?? null,
    editBlock: app.withdrawnAt
      ? 'decided'
      : applicationEditBlock({
          jobAcceptsApplications: jobAcceptsApplications(jobRow) && isJobPubliclyReachable(jobRow),
          stageCategory: stages.get(app.status)?.category ?? null,
          featureEnabled,
        }),
    canWithdraw: !app.withdrawnAt && canApplicantWithdraw(stages.get(app.status)?.category ?? null),
  }
}

/**
 * Resolve a manage token for reading or writing. An expired or forged link is a
 * 400 with a code the page turns into "ask for a new link"; a link to an
 * application that no longer exists is a 404.
 */
export async function resolveManageToken(token: string): Promise<ManageContext> {
  const result = verifyApplicationManageToken(token, env.BETTER_AUTH_SECRET)
  if (!result.ok) {
    throw createError({
      statusCode: 400,
      statusMessage: result.reason === 'expired' ? 'This link has expired.' : 'This link is invalid.',
      data: { code: result.reason === 'expired' ? 'link_expired' : 'link_invalid' },
    })
  }
  const ctx = await loadManageContext(result.applicationId)
  if (!ctx) {
    throw createError({ statusCode: 404, statusMessage: 'This application is no longer available.', data: { code: 'not_found' } })
  }
  return ctx
}

/** The shared read-only demo: applications there cannot be changed from outside either. */
export async function assertApplicationOrgWritable(organizationId: string): Promise<void> {
  const { slugs } = getWriteGuardedDemoSlugs()
  if (slugs.length === 0) return
  const guarded = await getDemoOrgIds(slugs)
  if (guarded.has(organizationId)) throw createPreviewReadOnlyError()
}

// ─── Emails ────────────────────────────────────────────────────────

/**
 * The receipt sent after applying, carrying the manage link. Fire-and-forget:
 * a failed email must never fail the application it confirms.
 */
export async function sendApplicationReceipt(params: {
  applicationId: string
  organizationId: string
  organizationName: string
  jobTitle: string
  candidateEmail: string
  candidateName: string
}): Promise<void> {
  try {
    // Off: no link to hand out, so no receipt either (the behaviour before
    // living applications existed).
    if (!(await livingApplicationsEnabled(params.organizationId))) return
    await sendApplicationReceivedEmail({
      to: params.candidateEmail,
      candidateName: params.candidateName,
      organizationName: params.organizationName,
      jobTitle: params.jobTitle,
      manageUrl: applicationManageUrl(params.applicationId),
      language: await orgContentLanguage(params.organizationId),
      workspaceMode: (await db.query.orgSettings.findFirst({
        where: eq(orgSettings.organizationId, params.organizationId),
        columns: { workspaceMode: true },
      }))?.workspaceMode ?? 'recruiting',
    })
  }
  catch (err) {
    logWarn('application.receipt_email_failed', {
      application_id: params.applicationId,
      error_message: err instanceof Error ? err.message : String(err),
    })
  }
}

/**
 * Mail fresh manage links for every application this address can still update.
 *
 * Says nothing about the outcome to the caller on purpose: the request page
 * answers the same way whether or not the address is known, so it cannot be
 * used to find out who applied where.
 */
export async function sendManageLinksForEmail(email: string): Promise<{ sent: number }> {
  const normalized = email.trim().toLowerCase()
  if (!normalized) return { sent: 0 }

  const rows = await db
    .select({ applicationId: application.id })
    .from(application)
    .innerJoin(candidate, eq(candidate.id, application.candidateId))
    .where(sql`lower(${candidate.email}) = ${normalized}`)
    .orderBy(desc(application.createdAt))
    .limit(25)

  const contexts = (await Promise.all(rows.map(r => loadManageContext(r.applicationId))))
    .filter((ctx): ctx is ManageContext => ctx !== null && ctx.editBlock === null)

  if (contexts.length === 0) return { sent: 0 }

  const first = contexts[0]!
  await sendApplicationLinksEmail({
    to: first.candidate.email,
    candidateName: first.candidate.firstName,
    applications: contexts.map(ctx => ({
      jobTitle: ctx.job.title,
      organizationName: ctx.organizationName,
      manageUrl: applicationManageUrl(ctx.application.id),
    })),
    language: await orgContentLanguage(first.application.organizationId),
  })
  return { sent: contexts.length }
}

/**
 * "Email me a fresh link" from an expired one. The expired token still proves
 * which application it was for; the new link goes to the address on file, never
 * to an address the requester supplies.
 */
export async function resendManageLinkFromExpiredToken(token: string): Promise<void> {
  const result = verifyApplicationManageToken(token, env.BETTER_AUTH_SECRET)
  const applicationId = result.ok ? result.applicationId : result.reason === 'expired' ? result.applicationId : null
  if (!applicationId) return
  const ctx = await loadManageContext(applicationId)
  if (!ctx || ctx.editBlock !== null) return
  await sendApplicationLinksEmail({
    to: ctx.candidate.email,
    candidateName: ctx.candidate.firstName,
    applications: [{ jobTitle: ctx.job.title, organizationName: ctx.organizationName, manageUrl: applicationManageUrl(ctx.application.id) }],
    language: await orgContentLanguage(ctx.application.organizationId),
  })
}

// ─── Link requests (one route: see [token].post.ts) ────────────────

/** Path segment the "find my application" form posts to instead of a token. */
export const FIND_APPLICATION_SEGMENT = 'find'

const recentByEmail = new Map<string, number[]>()
const EMAIL_WINDOW_MS = 60 * 60 * 1000
const EMAIL_MAX = 3

/** Upper bound on tracked addresses, so a flood of unique emails cannot grow memory without limit. */
const MAX_TRACKED_EMAILS = 10_000

/** At most a few link emails per address per hour, from however many IPs. */
function allowLinkEmail(email: string, now = Date.now()): boolean {
  if (recentByEmail.size >= MAX_TRACKED_EMAILS) {
    for (const [key, times] of recentByEmail) {
      if (times.every(t => now - t >= EMAIL_WINDOW_MS)) recentByEmail.delete(key)
    }
    // Still full of live entries: refuse rather than grow. The request still
    // answers { ok: true }, so this reveals nothing.
    if (recentByEmail.size >= MAX_TRACKED_EMAILS && !recentByEmail.has(email)) return false
  }
  const hits = (recentByEmail.get(email) ?? []).filter(t => now - t < EMAIL_WINDOW_MS)
  if (hits.length >= EMAIL_MAX) {
    recentByEmail.set(email, hits)
    return false
  }
  hits.push(now)
  recentByEmail.set(email, hits)
  return true
}

/**
 * Ask for fresh manage links, either by email ("find my application") or from
 * an expired link ("email me a new link"). Fire-and-forget: the caller always
 * answers the same, and the time taken must not reveal whether a mail was sent.
 */
export function requestManageLinks(request: { email: string } | { expiredToken: string }): void {
  if ('email' in request) {
    const normalized = request.email.trim().toLowerCase()
    if (!allowLinkEmail(normalized)) return
    void sendManageLinksForEmail(normalized).catch((err) => {
      logWarn('application.manage_links_failed', { error_message: err instanceof Error ? err.message : String(err) })
    })
    return
  }
  void resendManageLinkFromExpiredToken(request.expiredToken).catch((err) => {
    logWarn('application.manage_link_resend_failed', { error_message: err instanceof Error ? err.message : String(err) })
  })
}

/**
 * The applicant takes themselves out of the running from their manage link.
 *
 * The application moves to the fixed `rejected` stage so every queue, count,
 * reviewer list and report stops treating it as live, and `withdrawnAt` /
 * `withdrawalReason` record that it was the applicant's decision rather than
 * the organization's. The timeline gets a system entry (no member acted).
 * Guarded on the row itself so a double click, or a decision made a moment
 * earlier by staff, never overwrites anything.
 */
export async function withdrawApplication(ctx: ManageContext, reason: string | null): Promise<void> {
  if (!ctx.canWithdraw) {
    throw createError({
      statusCode: 409,
      statusMessage: 'This application can no longer be withdrawn.',
      data: { code: 'not_withdrawable' },
    })
  }
  const orgId = ctx.application.organizationId
  const fromStatus = ctx.application.status
  const stages = await pipelineStagesByKey(orgId)
  const now = new Date()

  const [updated] = await db.update(application)
    .set({ status: 'rejected', withdrawnAt: now, withdrawalReason: reason, updatedAt: now })
    .where(and(
      eq(application.id, ctx.application.id),
      eq(application.status, fromStatus),
      sql`${application.withdrawnAt} IS NULL`,
    ))
    .returning({ id: application.id })
  if (!updated) {
    throw createError({
      statusCode: 409,
      statusMessage: 'This application can no longer be withdrawn.',
      data: { code: 'not_withdrawable' },
    })
  }

  try {
    await syncReferralForApplication({
      organizationId: orgId,
      applicationId: ctx.application.id,
      stageCategory: 'rejected',
      stageKey: 'rejected',
    })
  }
  catch (err) {
    logWarn('referral.stage_sync_failed', {
      org_id: orgId,
      application_id: ctx.application.id,
      error_message: err instanceof Error ? err.message : String(err),
    })
  }

  await recordActivity({
    organizationId: orgId,
    actorId: null,
    action: 'status_changed',
    resourceType: 'application',
    resourceId: ctx.application.id,
    metadata: {
      from: fromStatus,
      to: 'rejected',
      fromLabel: stages.get(fromStatus)?.name ?? fromStatus,
      toLabel: stages.get('rejected')?.name ?? 'Rejected',
      withdrawnByApplicant: true,
      ...(reason ? { reason } : {}),
    },
  })
}
