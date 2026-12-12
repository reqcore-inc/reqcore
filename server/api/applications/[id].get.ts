import { eq, and, desc, inArray, isNull } from 'drizzle-orm'
import { application, applicationRevision, candidate } from '../../database/schema'
import { applicationIdParamSchema } from '../../utils/schemas/application'
import { loadPropertyEntriesForEntity } from '../../utils/properties'
import { loadAnonymousScreening } from '../../utils/anonymousScreening'
import { anonymousAlias, anonymousDisplayName, anonymousDocumentName } from '../../../shared/anonymous-screening'
import { maskRevisionChanges } from '../../../shared/application-revisions'

/**
 * GET /api/applications/:id
 * Single application detail with related candidate, job, and question responses.
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { application: ['read'] })
  const orgId = session.session.activeOrganizationId

  const { id } = await getValidatedRouterParams(event, applicationIdParamSchema.parse)
  await requireApplicationAccess(event, session, id, 'view')
  const activeCandidateIds = db.select({ id: candidate.id }).from(candidate).where(and(
    eq(candidate.organizationId, orgId),
    isNull(candidate.quarantinedAt),
  ))

  const result = await db.query.application.findFirst({
    where: and(
      eq(application.id, id),
      eq(application.organizationId, orgId),
      inArray(application.candidateId, activeCandidateIds),
    ),
    with: {
      candidate: {
        columns: { id: true, firstName: true, lastName: true, email: true, phone: true },
        with: {
          documents: {
            columns: {
              id: true,
              type: true,
              originalFilename: true,
              mimeType: true,
              createdAt: true,
            },
            orderBy: (document, { desc }) => [desc(document.createdAt)],
          },
        },
      },
      job: {
        columns: { id: true, title: true, status: true, slug: true },
      },
      responses: {
        with: {
          question: {
            columns: { id: true, label: true, type: true, options: true },
          },
        },
        orderBy: (r, { asc }) => [asc(r.createdAt)],
      },
      // Proof the applicant was shown the privacy notice, rendered by
      // <ApplicationPrivacyPanel>. IP and user agent are stored but deliberately
      // not returned: the recruiter needs to know an acceptance exists, which
      // version, and what it said — not where the candidate sat.
      privacyNotice: {
        columns: {
          noticeVersion: true,
          acceptedAt: true,
          policyUrl: true,
          policyText: true,
          aiScreeningDisclosed: true,
          aiScreeningChoice: true,
        },
      },
    },
  })

  if (!result) {
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  }

  const properties = await loadPropertyEntriesForEntity({
    organizationId: orgId,
    entityType: 'application',
    entityId: result.id,
    jobId: result.jobId,
  })

  // Blind first-pass screening: an application still in the inbox comes back
  // under an alias, with the document filenames — routinely "Ola Nordmann
  // CV.pdf" — swapped for the alias too. The files themselves are not redacted;
  // see shared/anonymous-screening.ts.
  //
  // Written out field by field rather than through a generic helper: this
  // response is what `$fetch('/api/applications/:id')` is typed from, and a
  // helper that returns an intersection over the Drizzle row is enough to
  // collapse that inference to `{}` across every component reading it.
  const screening = await loadAnonymousScreening(orgId)
  const anonymized = screening.isPreShortlist(result.status)
  const alias = anonymousDisplayName(result.candidateId)
  const { documents: candidateDocuments, ...candidateFields } = result.candidate

  // Not named `candidate`: that identifier is the schema table imported above,
  // and shadowing it makes the whole handler's inference collapse.
  const screenedCandidate = {
    ...candidateFields,
    firstName: anonymized ? alias : candidateFields.firstName,
    lastName: anonymized ? '' : candidateFields.lastName,
    /** Set only while masked; `formatCandidateName` prefers it over the parts. */
    displayName: anonymized ? alias : null,
    email: anonymized ? '' : candidateFields.email,
    phone: anonymized ? null : candidateFields.phone,
    documents: candidateDocuments.map(doc => ({
      ...doc,
      originalFilename: anonymized
        ? anonymousDocumentName(result.candidateId, doc.type)
        : doc.originalFilename,
    })),
  }

  // Opening the detail is what "viewing an applicant" means, and every surface
  // (pipeline, table drawer, full page) goes through here — so the receipt is
  // logged once, server-side, instead of at each call site.
  await recordApplicationView({
    organizationId: orgId,
    applicationId: result.id,
    userId: session.user.id,
    userEmail: session.user.email,
  })

  // Living application: what the applicant changed after applying, newest
  // first. Carried here rather than on its own route to keep Nitro's typed
  // route table small. Name, phone and résumé filenames are withheld while the
  // application is masked, like the rest of the candidate.
  const revisionRows = await db
    .select({ id: applicationRevision.id, changes: applicationRevision.changes, createdAt: applicationRevision.createdAt })
    .from(applicationRevision)
    .where(and(eq(applicationRevision.applicationId, result.id), eq(applicationRevision.organizationId, orgId)))
    .orderBy(desc(applicationRevision.createdAt))
    .limit(100)
  // `changes` is typed as `unknown[]` on purpose: the full discriminated union
  // (shared/application-revisions.ts) is expensive inside Nitro's typed route
  // table, and the component that renders it already declares the real type.
  const candidateRevisions: { id: string, createdAt: Date, changes: unknown[] }[] = revisionRows.map(r => ({
    ...r,
    changes: anonymized ? maskRevisionChanges(r.changes) : r.changes,
  }))

  return {
    ...result,
    candidate: screenedCandidate,
    anonymized,
    anonymousAlias: anonymized ? anonymousAlias(result.candidateId) : null,
    properties,
    candidateRevisions,
  }
})
