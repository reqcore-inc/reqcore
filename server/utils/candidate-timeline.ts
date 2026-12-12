/**
 * Building blocks for the per-candidate timeline (`/api/activity-log/candidate-timeline`).
 *
 * Most entries come straight from `activity_log`. Some — like the candidate's
 * Art. 13 privacy-notice acknowledgment — live in their own table and are
 * derived here at read time, so the timeline can show them without a second,
 * drifting copy of the record.
 */

/**
 * One row in a candidate timeline: the columns the activity-log query selects,
 * with `action` widened to a plain string so derived entries (whose action is
 * not part of `activity_action`) can sit in the same list.
 */
export interface CandidateTimelineEntry {
  id: string
  action: string
  resourceType: string
  resourceId: string
  metadata: Record<string, unknown> | null
  createdAt: Date
  actorId: string | null
  actorName: string | null
  actorEmail: string | null
  actorImage: string | null
}

/** The `application_privacy_notice` columns the timeline needs. */
export interface PrivacyNoticeTimelineSource {
  id: string
  applicationId: string
  noticeVersion: string
  policyUrl: string | null
  policyText: string | null
  aiScreeningDisclosed: boolean
  aiScreeningChoice: 'human_only' | 'allow'
  acceptedAt: Date
}

/** Action name for a derived privacy-notice entry. Not an `activity_action`. */
export const PRIVACY_NOTICE_ACCEPTED_ACTION = 'privacy_notice_accepted'

/**
 * Turn `application_privacy_notice` rows into timeline entries.
 *
 * The acceptance is deliberately *not* mirrored into `activity_log` when the
 * application is submitted. `application_privacy_notice` is the evidence, and a
 * second copy in an append-only log would drift from it — and, worse, outlive
 * it: activity-log rows point at their resource by plain id with no foreign key,
 * so purging a candidate would leave "accepted the privacy notice" standing for
 * ever against a person whose data we promised to erase. Deriving the entry at
 * read time keeps exactly one record, and it is deleted with the candidate.
 *
 * The actor is the candidate, not a Reqcore user: `actorId` stays null (there is
 * no `user` row to join) while `actorName` carries the candidate's name, so the
 * timeline does not attribute the act to "System".
 */
export function privacyNoticeTimelineEntries(
  notices: PrivacyNoticeTimelineSource[],
  candidateName: string,
): CandidateTimelineEntry[] {
  return notices.map(notice => ({
    // Prefixed so a derived entry can never collide with an activity-log id,
    // which the client uses as its list key.
    id: `privacy-notice-${notice.id}`,
    action: PRIVACY_NOTICE_ACCEPTED_ACTION,
    resourceType: 'application',
    resourceId: notice.applicationId,
    metadata: {
      noticeVersion: notice.noticeVersion,
      policyUrl: notice.policyUrl,
      // The employer's own notice text is evidence too, but runs to 5 000
      // characters. The timeline only says that one was shown; the privacy
      // panel on the application reproduces it in full.
      orgNoticeShown: Boolean(notice.policyText),
      aiScreeningDisclosed: notice.aiScreeningDisclosed,
      aiScreeningChoice: notice.aiScreeningChoice,
    },
    createdAt: notice.acceptedAt,
    actorId: null,
    actorName: candidateName,
    actorEmail: null,
    actorImage: null,
  }))
}

/**
 * Newest first, capped at `limit` — the same ordering and ceiling the
 * activity-log query applies, so mixing in derived entries cannot make the
 * response larger than the caller asked for.
 */
export function mergeTimelineEntries(
  sources: CandidateTimelineEntry[][],
  limit: number,
): CandidateTimelineEntry[] {
  return sources
    .flat()
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .slice(0, limit)
}
