import { and, eq, inArray } from 'drizzle-orm'
import { application } from '../../database/schema'
import {
  getConfiguredAreas,
  getOpenApplicationJob,
  getOpenApplicationSettings,
  openApplicationWaitingByArea,
} from '../../utils/open-application'
import { stageKeysInCategories } from '../../utils/pipelineStages'
import { orgContentLanguage } from '../../utils/emails/org-language'

/**
 * GET /api/open-application
 *
 * Everything the settings page needs in one call: whether the org has an open
 * application, its areas, its policy, and the numbers that tell the recruiter
 * whether anyone is actually working the inbox.
 *
 * `job: null` is the "never set up" state, not an error — the page renders its
 * explanation and a single button in that case.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { job: ['read'] })
  const orgId = session.session.activeOrganizationId

  // The org's content language, not the request locale: it decides which
  // default acknowledgement the editor is pre-filled with, and which locale
  // the shareable link to the form is built in. See shared/content-language.ts.
  const contentLanguage = await orgContentLanguage(orgId)

  const [openJob, settings] = await Promise.all([
    getOpenApplicationJob(orgId),
    getOpenApplicationSettings(orgId, contentLanguage),
  ])

  if (!openJob) {
    return { job: null, contentLanguage, areas: [], waitingByArea: [], waitingTotal: 0, untriagedCount: 0, settings }
  }
  // The open application is a job like any other for reach: out of scope → 404.
  await requireJobAccess(event, session, openJob.id, 'view')

  const [areas, waiting, untriagedCount] = await Promise.all([
    getConfiguredAreas(orgId),
    openApplicationWaitingByArea(orgId),
    // Still sitting in the inbox stage: what the routing rules could not file,
    // which is the pile that actually needs a person. Resolved through the
    // stage *category* rather than the literal `new` key, so an org that
    // renamed or replaced its inbox still gets a true number.
    db.$count(application, and(
      eq(application.organizationId, orgId),
      eq(application.jobId, openJob.id),
      inArray(application.status, stageKeysInCategories(orgId, ['new'])),
    )),
  ])

  return {
    job: {
      id: openJob.id,
      title: openJob.title,
      slug: openJob.slug,
      status: openJob.status,
      createdAt: openJob.createdAt,
    },
    contentLanguage,
    areas,
    waitingByArea: waiting.byArea,
    /**
     * Distinct people, counted server-side. The page cannot derive it from
     * `waitingByArea` — the areas question is a multi-select, so summing the
     * buckets counts a candidate once per area they ticked.
     */
    waitingTotal: waiting.total,
    untriagedCount,
    settings,
  }
})
