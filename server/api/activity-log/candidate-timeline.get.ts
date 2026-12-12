import { eq, and, desc, or, inArray, sql } from 'drizzle-orm'
import { z } from 'zod'
import { activityLog, user, application, applicationPrivacyNotice, job, candidate, award, orgSettings } from '../../database/schema'
import { isCandidateAnonymous, loadAnonymousScreening } from '../../utils/anonymousScreening'
import { anonymousDisplayName } from '../../../shared/anonymous-screening'
import { activityHidesPrivateNotesFrom } from '../../utils/commentVisibility'
import { mergeTimelineEntries, privacyNoticeTimelineEntries } from '../../utils/candidate-timeline'

const querySchema = z.object({
  candidateId: z.string().min(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
})

/**
 * GET /api/activity-log/candidate-timeline?candidateId=…
 *
 * Returns activity-log entries related to a specific candidate:
 *   - Direct candidate-resource events
 *   - Events on any application belonging to this candidate
 *   - The candidate's privacy-notice acknowledgment, derived from
 *     `application_privacy_notice` rather than duplicated into the audit log
 *
 * Used by the CandidateDetailSidebar "Timeline" tab.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { activityLog: ['read'] })
  const orgId = session.session.activeOrganizationId

  const query = await getValidatedQuery(event, querySchema.parse)
  const { ctx } = await requireCandidateAccess(event, session, query.candidateId, 'view')

  // 1. Load application IDs for this candidate (within the org), limited to
  //    the applications this member can open so events on another team's job
  //    do not surface through the candidate.
  const candidateApps = await db
    .select({ id: application.id, status: application.status })
    .from(application)
    .where(and(
      eq(application.organizationId, orgId),
      eq(application.candidateId, query.candidateId),
      applicationScopeCondition(ctx),
    ))

  const appIds = candidateApps.map(a => a.id)

  // 2. Build OR conditions for resource matching
  const resourceConditions = [
    and(eq(activityLog.resourceType, 'candidate'), eq(activityLog.resourceId, query.candidateId)),
  ]
  if (appIds.length > 0) {
    resourceConditions.push(
      and(eq(activityLog.resourceType, 'application'), inArray(activityLog.resourceId, appIds)),
    )
  }

  // A grants workspace's applicant record also shows what happened after the
  // application itself: the review panel's work and the award (agreement,
  // payments, reports). Recruiting timelines are unchanged.
  const settings = await db.query.orgSettings.findFirst({
    where: eq(orgSettings.organizationId, orgId),
    columns: { workspaceMode: true },
  })
  if (settings?.workspaceMode === 'grants' && appIds.length > 0) {
    const awards = await db.select({ id: award.id }).from(award)
      .where(and(eq(award.organizationId, orgId), inArray(award.applicationId, appIds)))
    if (awards.length) {
      resourceConditions.push(and(eq(activityLog.resourceType, 'award'), inArray(activityLog.resourceId, awards.map(a => a.id))))
    }
    resourceConditions.push(and(
      eq(activityLog.resourceType, 'applicationReview'),
      inArray(sql<string>`${activityLog.metadata}->>'applicationId'`, appIds),
    ))
  }

  // 3. Fetch activity entries
  const data = await db
    .select({
      id: activityLog.id,
      action: activityLog.action,
      resourceType: activityLog.resourceType,
      resourceId: activityLog.resourceId,
      metadata: activityLog.metadata,
      createdAt: activityLog.createdAt,
      actorId: activityLog.actorId,
      actorName: user.name,
      actorEmail: user.email,
      actorImage: user.image,
    })
    .from(activityLog)
    // Left join: system-actor entries (null actorId) still appear in the timeline.
    .leftJoin(user, eq(user.id, activityLog.actorId))
    .where(and(
      eq(activityLog.organizationId, orgId),
      or(...resourceConditions),
      // Others' private notes stay invisible, down to the fact one was written.
      activityHidesPrivateNotesFrom(session.user.id),
    ))
    .orderBy(desc(activityLog.createdAt))
    .limit(query.limit)

  // 4. Enrich application events with job title
  const jobIdsForApps = new Set<string>()
  if (appIds.length > 0) {
    const appJobs = await db
      .select({ id: application.id, jobId: application.jobId, jobTitle: job.title })
      .from(application)
      .innerJoin(job, eq(job.id, application.jobId))
      .where(inArray(application.id, appIds))
    for (const aj of appJobs) {
      jobIdsForApps.add(aj.jobId)
    }
    var appJobMap = new Map(appJobs.map(a => [a.id, { jobId: a.jobId, jobTitle: a.jobTitle }]))
  }

  // 5. Get candidate name for display
  const [cand] = await db
    .select({ firstName: candidate.firstName, lastName: candidate.lastName })
    .from(candidate)
    .where(and(eq(candidate.id, query.candidateId), eq(candidate.organizationId, orgId)))
    .limit(1)

  // Blind screening: the timeline names the applicant only once their name is
  // visible everywhere else. Otherwise it would undo the masking.
  const screening = await loadAnonymousScreening(orgId)
  const anonymous = isCandidateAnonymous(candidateApps, screening)
  const candidateName = anonymous
    ? anonymousDisplayName(query.candidateId)
    : cand ? `${cand.firstName} ${cand.lastName}` : 'Unknown'

  // 6. Fold in the Art. 13 privacy-notice acknowledgments. These are not in the
  //    activity log by design — see privacyNoticeTimelineEntries — so they are
  //    read from their own table and merged into the same ordered list.
  const notices = appIds.length > 0
    ? await db
        .select({
          id: applicationPrivacyNotice.id,
          applicationId: applicationPrivacyNotice.applicationId,
          noticeVersion: applicationPrivacyNotice.noticeVersion,
          policyUrl: applicationPrivacyNotice.policyUrl,
          policyText: applicationPrivacyNotice.policyText,
          aiScreeningDisclosed: applicationPrivacyNotice.aiScreeningDisclosed,
          aiScreeningChoice: applicationPrivacyNotice.aiScreeningChoice,
          acceptedAt: applicationPrivacyNotice.acceptedAt,
        })
        .from(applicationPrivacyNotice)
        .where(and(
          eq(applicationPrivacyNotice.organizationId, orgId),
          inArray(applicationPrivacyNotice.applicationId, appIds),
        ))
    : []

  const entries = mergeTimelineEntries(
    [data, privacyNoticeTimelineEntries(notices, candidateName)],
    query.limit,
  )

  // 7. Enrich items
  const items = entries.map((item) => {
    let resourceName: string | null = null
    let jobTitle: string | null = null

    if (item.resourceType === 'candidate') {
      resourceName = candidateName
    } else if (item.resourceType === 'application' && appJobMap) {
      const info = appJobMap.get(item.resourceId)
      if (info) {
        resourceName = `${candidateName} → ${info.jobTitle}`
        jobTitle = info.jobTitle
      }
    }

    return {
      ...item,
      resourceName,
      jobTitle,
      candidateName,
    }
  })

  return { items, candidateId: query.candidateId, candidateName }
})
