/**
 * GET /api/candidates/:id/export
 *
 * Data-subject access export (GDPR Art. 15 / 20). Assembles the candidate's
 * full data graph as a downloadable JSON document. The org is the data
 * controller and is responsible for verifying the requester's identity before
 * sharing this — see DATA-RETENTION.md.
 */
import { eq, and, inArray, or } from 'drizzle-orm'
import { isCandidateAnonymous, loadAnonymousScreening } from '../../../utils/anonymousScreening'
import {
  activityLog,
  application,
  award,
  awardAgreement,
  awardPayment,
  awardReport,
  awardReportFile,
  candidate,
  chatbotConversation,
  chatbotMessage,
  chatbotMessageEntityReference,
  applicationRevision,
  comment,
  propertyValue,
} from '../../../database/schema'
import { candidateIdParamSchema } from '../../../utils/schemas/candidate'
import { recordRetentionAudit } from '../../../utils/erasure'
import { isRankingType } from '../../../../shared/ranking'

export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { candidate: ['read'] })
  const orgId = session.session.activeOrganizationId

  const { id } = await getValidatedRouterParams(event, candidateIdParamSchema.parse)
  await requireCandidateAccess(event, session, id, 'view')

  // While blind screening hides who this person is, the export (which names
  // them) is a privacy action for the people who handle access requests —
  // not something a reviewer can use to see past the masking.
  const screening = await loadAnonymousScreening(orgId)
  if (screening.enabled) {
    const statuses = await db.select({ status: application.status }).from(application)
      .where(and(eq(application.candidateId, id), eq(application.organizationId, orgId)))
    if (isCandidateAnonymous(statuses, screening)) {
      await requirePermission(event, { candidate: ['delete'] })
    }
  }

  const record = await db.query.candidate.findFirst({
    where: and(eq(candidate.id, id), eq(candidate.organizationId, orgId)),
    with: {
      documents: true,
      applications: {
        with: {
          job: { columns: { id: true, title: true } },
          // The question travels with each answer so the export reads on its
          // own; a ranking answer is also spelled out as a numbered list below.
          responses: { with: { question: { columns: { label: true, type: true } } } },
          interviews: true,
          criterionScores: true,
          // AI analysis output is personal data under Art. 15 (incl. any
          // automated-decision logic) and must be included in the export.
          analysisRuns: true,
          source: true,
          conversation: {
            columns: {
              id: true,
              applicationId: true,
              lastMessageAt: true,
              createdAt: true,
              updatedAt: true,
            },
            with: { messages: true },
          },
        },
      },
    },
  })

  if (!record) {
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  }

  const applicationIds = record.applications.map(application => application.id)
  const documentIds = record.documents.map(document => document.id)
  const referenceScopes = [
    and(
      eq(chatbotMessageEntityReference.entityType, 'candidate'),
      eq(chatbotMessageEntityReference.entityId, id),
    ),
    ...(applicationIds.length > 0
      ? [and(
          eq(chatbotMessageEntityReference.entityType, 'application'),
          inArray(chatbotMessageEntityReference.entityId, applicationIds),
        )]
      : []),
    ...(documentIds.length > 0
      ? [and(
          eq(chatbotMessageEntityReference.entityType, 'document'),
          inArray(chatbotMessageEntityReference.entityId, documentIds),
        )]
      : []),
  ]

  const [comments, properties, activity, chatbotReferences] = await Promise.all([
    // Includes private notes on purpose: an Art. 15 access request covers every
    // note about the person, whoever wrote it. See utils/commentVisibility.ts.
    db.select().from(comment).where(
      and(eq(comment.targetType, 'candidate'), eq(comment.targetId, id), eq(comment.organizationId, orgId)),
    ),
    db.select().from(propertyValue).where(
      and(eq(propertyValue.entityType, 'candidate'), eq(propertyValue.entityId, id), eq(propertyValue.organizationId, orgId)),
    ),
    db.select().from(activityLog).where(
      and(eq(activityLog.resourceType, 'candidate'), eq(activityLog.resourceId, id), eq(activityLog.organizationId, orgId)),
    ),
    db.query.chatbotMessageEntityReference.findMany({
      where: and(
        eq(chatbotMessageEntityReference.organizationId, orgId),
        referenceScopes.length === 1 ? referenceScopes[0]! : or(...referenceScopes),
      ),
      columns: { messageId: true, entityType: true, entityId: true },
    }),
  ])

  // Living application: what the applicant changed after applying, including
  // the earlier values — personal data the access request covers.
  const applicationRevisions = applicationIds.length > 0
    ? await db.select().from(applicationRevision).where(and(
        eq(applicationRevision.organizationId, orgId),
        inArray(applicationRevision.applicationId, applicationIds),
      ))
    : []

  // Awards: the agreements the person signed (with the signature evidence),
  // the payment schedule, and the reports they submitted. File contents are
  // listed, not inlined, like candidate documents.
  const awards = applicationIds.length > 0
    ? await db.select().from(award).where(and(eq(award.organizationId, orgId), inArray(award.applicationId, applicationIds)))
    : []
  const awardIds = awards.map(a => a.id)
  const [awardAgreements, awardPayments, awardReports] = awardIds.length > 0
    ? await Promise.all([
        db.select().from(awardAgreement).where(inArray(awardAgreement.awardId, awardIds)),
        db.select().from(awardPayment).where(inArray(awardPayment.awardId, awardIds)),
        db.select().from(awardReport).where(inArray(awardReport.awardId, awardIds)),
      ])
    : [[], [], []]
  const awardReportFiles = awardReports.length > 0
    ? await db.select({
        id: awardReportFile.id,
        reportId: awardReportFile.reportId,
        filename: awardReportFile.filename,
        mimeType: awardReportFile.mimeType,
        sizeBytes: awardReportFile.sizeBytes,
        createdAt: awardReportFile.createdAt,
      }).from(awardReportFile).where(inArray(awardReportFile.reportId, awardReports.map(r => r.id)))
    : []
  const awardActivity = awardIds.length > 0
    ? await db.select().from(activityLog).where(and(
        eq(activityLog.organizationId, orgId),
        eq(activityLog.resourceType, 'award'),
        inArray(activityLog.resourceId, awardIds),
      ))
    : []

  const chatbotMessageIds = [...new Set(chatbotReferences.map(reference => reference.messageId))]
  const chatbotRows = chatbotMessageIds.length > 0
    ? await db.select({
        conversationId: chatbotConversation.id,
        conversationTitle: chatbotConversation.title,
        messageId: chatbotMessage.id,
        role: chatbotMessage.role,
        content: chatbotMessage.content,
        reasoning: chatbotMessage.reasoning,
        toolCalls: chatbotMessage.toolCalls,
        sources: chatbotMessage.sources,
        createdAt: chatbotMessage.createdAt,
      })
        .from(chatbotMessage)
        .innerJoin(chatbotConversation, eq(chatbotMessage.conversationId, chatbotConversation.id))
        .where(and(
          eq(chatbotMessage.organizationId, orgId),
          inArray(chatbotMessage.id, chatbotMessageIds),
        ))
    : []

  await recordRetentionAudit(orgId, id, 'exported', 'success', session.user.id, {})

  setHeader(event, 'Content-Type', 'application/json')
  const filePrefix = (await isGrantsWorkspace(orgId)) ? 'applicant' : 'candidate'
  setHeader(event, 'Content-Disposition', `attachment; filename="${filePrefix}-${id}-export.json"`)

  // A priority ranking is stored as an ordered array; give it its ranks
  // explicitly so the export cannot be read as an unordered list of choices.
  const exportedCandidate = {
    ...record,
    applications: record.applications.map(app => ({
      ...app,
      responses: app.responses.map(response => (
        isRankingType(response.question?.type) && Array.isArray(response.value)
          ? { ...response, ranking: (response.value as string[]).map((item, i) => ({ rank: i + 1, item })) }
          : response
      )),
    })),
  }

  return {
    exportedAt: new Date().toISOString(),
    candidate: exportedCandidate,
    comments,
    properties,
    activity,
    applicationRevisions,
    awards: awards.map(a => ({
      ...a,
      agreements: awardAgreements.filter(x => x.awardId === a.id),
      payments: awardPayments.filter(x => x.awardId === a.id),
      reports: awardReports.filter(x => x.awardId === a.id).map(r => ({
        ...r,
        files: awardReportFiles.filter(f => f.reportId === r.id),
      })),
      activity: awardActivity.filter(x => x.resourceId === a.id),
    })),
    chatbotCopies: chatbotRows.map(message => ({
      ...message,
      entityReferences: chatbotReferences
        .filter(reference => reference.messageId === message.messageId)
        .map(({ entityType, entityId }) => ({ entityType, entityId })),
    })),
    // Note: `candidate.documents` lists uploaded-file metadata (name, type,
    // storage key). The file *contents* (CVs, cover letters) are served
    // separately via the document download endpoints and are not inlined here.
    notice: 'Document file contents are available via their individual download links and are not embedded in this JSON.',
  }
})
