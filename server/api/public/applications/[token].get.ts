import { desc, eq } from 'drizzle-orm'
import { z } from 'zod'
import { applicationRevision, orgSettings } from '../../../database/schema'
import { resolveManageToken } from '../../../utils/application-manage'
import { resolveApplicantUploadLimit } from '../../../utils/upload-limit'

/**
 * GET /api/public/applications/:token
 *
 * What the applicant's manage link shows: their application as it stands, the
 * form it was submitted on, and whether it can still be changed. No auth — the
 * signed token is the credential.
 */
export default defineEventHandler(async (event) => {
  // Personal data behind a bearer link: never stored by a browser or proxy cache.
  setResponseHeader(event, 'Cache-Control', 'no-store')
  setResponseHeader(event, 'Referrer-Policy', 'no-referrer')
  const { token } = await getValidatedRouterParams(event, z.object({ token: z.string().min(10).max(2000) }).parse)
  const ctx = await resolveManageToken(token)

  const uploadLimit = await resolveApplicantUploadLimit(ctx.application.organizationId)
  // A grants workspace's applicant reads grant wording, as on the public form.
  const settings = await db.query.orgSettings.findFirst({
    where: eq(orgSettings.organizationId, ctx.application.organizationId),
    columns: { workspaceMode: true },
  })
  const [lastRevision] = await db
    .select({ createdAt: applicationRevision.createdAt })
    .from(applicationRevision)
    .where(eq(applicationRevision.applicationId, ctx.application.id))
    .orderBy(desc(applicationRevision.createdAt))
    .limit(1)

  return {
    editable: ctx.editBlock === null,
    editBlock: ctx.editBlock,
    canWithdraw: ctx.canWithdraw,
    withdrawnAt: ctx.application.withdrawnAt,
    organizationName: ctx.organizationName,
    workspaceMode: settings?.workspaceMode ?? 'recruiting',
    job: {
      slug: ctx.job.slug,
      title: ctx.job.title,
      /** Whether the public job page still exists, for the header and the back link. */
      isPublic: ctx.job.publiclyReachable && ctx.editBlock !== 'job_closed',
    },
    submittedAt: ctx.application.createdAt,
    lastUpdatedAt: lastRevision?.createdAt ?? null,
    values: {
      firstName: ctx.candidate.firstName,
      lastName: ctx.candidate.lastName,
      email: ctx.candidate.email,
      phone: ctx.candidate.phone ?? '',
      coverLetterText: ctx.application.coverLetterText ?? '',
    },
    responses: ctx.answers,
    resume: ctx.resume ? { filename: ctx.resume.filename, uploadedAt: ctx.resume.createdAt } : null,
    form: {
      phoneRequirement: ctx.job.phoneRequirement,
      resumeRequirement: ctx.job.resumeRequirement,
      requireCoverLetter: ctx.job.requireCoverLetter,
      questions: ctx.questions,
      maxUploadMb: uploadLimit.mb,
    },
  }
})
