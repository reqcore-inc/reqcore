import { eq, and, isNull, inArray } from 'drizzle-orm'
import { candidate, document } from '../../database/schema'
import { parseAndPersistDocument } from '../../utils/document-parser'

/**
 * POST /api/documents/parse-all
 *
 * Re-parse all documents in the organization that have no parsedContent.
 * Processes documents sequentially to avoid memory spikes.
 * Returns a summary of successes and failures.
 *
 * Security:
 *   - Auth required (admin/owner)
 *   - Org-scoped — only processes documents belonging to the authenticated org
 */
export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { document: ['update'] })
  const orgId = session.session.activeOrganizationId
  // A scoped member only re-parses documents of candidates they can reach.
  const ctx = await getAccessContext(event, session)
  const candidateScope = candidateScopeCondition(ctx)

  // Fetch all documents without parsed content
  const unparsedDocs = await db.select({
    id: document.id,
    storageKey: document.storageKey,
    mimeType: document.mimeType,
    originalFilename: document.originalFilename,
  })
    .from(document)
    .where(and(
      eq(document.organizationId, orgId),
      isNull(document.parsedContent),
      candidateScope
        ? inArray(
            document.candidateId,
            db.select({ id: candidate.id }).from(candidate).where(and(
              eq(candidate.organizationId, orgId),
              candidateScope,
            )),
          )
        : undefined,
    ))

  if (unparsedDocs.length === 0) {
    return { total: 0, parsed: 0, failed: 0, failures: [] }
  }

  let parsed = 0
  const failures: { id: string; filename: string; error: string }[] = []

  for (const doc of unparsedDocs) {
    try {
      const parsedContent = await parseAndPersistDocument(doc)

      if (parsedContent) {
        parsed++
      }
      else {
        failures.push({
          id: doc.id,
          filename: doc.originalFilename,
          error: 'No text could be extracted',
        })
      }
    }
    catch (error: any) {
      failures.push({
        id: doc.id,
        filename: doc.originalFilename,
        error: error?.message ?? 'Unknown error',
      })
    }
  }

  return {
    total: unparsedDocs.length,
    parsed,
    failed: failures.length,
    failures,
  }
})
