import { eq, and, isNull, max } from 'drizzle-orm'
import { application, candidate, orgSettings } from '../../database/schema'
import { candidateIdParamSchema } from '../../utils/schemas/candidate'
import { loadPropertyEntriesForEntity } from '../../utils/properties'
import { computeRetentionState } from '../../utils/retention'
import { talentBankStatus } from '../../../shared/talent-bank'
import { isCandidateAnonymous, loadAnonymousScreening, maskCandidate } from '../../utils/anonymousScreening'
import { anonymousDocumentName } from '../../../shared/anonymous-screening'

export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { candidate: ['read'] })
  const orgId = session.session.activeOrganizationId

  const { id } = await getValidatedRouterParams(event, candidateIdParamSchema.parse)
  await requireCandidateAccess(event, session, id, 'view')

  const result = await db.query.candidate.findFirst({
    where: and(
      eq(candidate.id, id),
      eq(candidate.organizationId, orgId),
      isNull(candidate.quarantinedAt),
    ),
    columns: {
      id: true,
      firstName: true,
      lastName: true,
      displayName: true,
      email: true,
      phone: true,
      gender: true,
      dateOfBirth: true,
      quickNotes: true,
      retentionExemptUntil: true,
      retentionReviewedAt: true,
      quarantinedAt: true,
      scheduledPurgeAt: true,
      talentBankExpiresAt: true,
      talentBankReminderSentAt: true,
      createdAt: true,
      updatedAt: true,
    },
    with: {
      applications: {
        columns: { id: true, status: true, createdAt: true },
        with: {
          job: {
            columns: { id: true, title: true },
          },
        },
        orderBy: (application, { desc }) => [desc(application.createdAt)],
      },
      documents: {
        columns: { id: true, type: true, originalFilename: true, mimeType: true, parsedContent: true, createdAt: true },
        orderBy: (document, { desc }) => [desc(document.createdAt)],
      },
    },
  })

  if (!result) {
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  }

  // Replace heavy parsedContent with a lightweight `parsed` boolean
  const { documents, ...rest } = result

  const properties = await loadPropertyEntriesForEntity({
    organizationId: orgId,
    entityType: 'candidate',
    entityId: result.id,
  })
  const [settings, latestProcess] = await Promise.all([
    db.query.orgSettings.findFirst({
      where: eq(orgSettings.organizationId, orgId),
      columns: {
        retentionEnabled: true,
        retentionMonths: true,
        retentionActivatedAt: true,
      },
    }),
    db
      .select({ latest: max(application.updatedAt) })
      .from(application)
      .where(and(
        eq(application.organizationId, orgId),
        eq(application.candidateId, id),
      ))
      .then(rows => rows[0]?.latest ?? null),
  ])
  const retention = settings?.retentionEnabled
    ? {
        enabled: true as const,
        ...computeRetentionState({
          latestProcessEnd: latestProcess,
          candidateCreatedAt: result.createdAt,
          lastReviewedAt: result.retentionReviewedAt,
          retentionActivatedAt: settings.retentionActivatedAt,
          retentionMonths: settings.retentionMonths,
          exemptUntil: result.retentionExemptUntil,
          talentBankExpiresAt: result.talentBankExpiresAt,
          now: new Date(),
        }),
        quarantinedAt: result.quarantinedAt,
        scheduledPurgeAt: result.scheduledPurgeAt,
      }
    : { enabled: false as const }

  const {
    retentionExemptUntil: _retentionExemptUntil,
    retentionReviewedAt: _retentionReviewedAt,
    quarantinedAt: _quarantinedAt,
    scheduledPurgeAt: _scheduledPurgeAt,
    talentBankReminderSentAt: _talentBankReminderSentAt,
    ...publicCandidate
  } = rest

  // Blind first-pass screening. Every application this person has is already
  // loaded above, so whether they have been shortlisted anywhere is answered
  // without another query.
  const screening = await loadAnonymousScreening(orgId)
  const anonymized = isCandidateAnonymous(result.applications, screening)

  return {
    ...maskCandidate(publicCandidate, anonymized),
    talentBank: {
      status: talentBankStatus(result.talentBankExpiresAt),
      expiresAt: result.talentBankExpiresAt,
    },
    retention,
    documents: documents.map(({ parsedContent, ...doc }) => ({
      ...doc,
      // The filename carries the name far more often than not.
      originalFilename: anonymized
        ? anonymousDocumentName(result.id, doc.type)
        : doc.originalFilename,
      parsed: parsedContent != null,
    })),
    properties,
  }
})
