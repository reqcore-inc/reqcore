import { eq, and, or, ilike, desc, sql, gte, lte, inArray, isNull, gt, exists, notExists } from 'drizzle-orm'
import { candidate, application, document } from '../../database/schema'
import { candidateQuerySchema } from '../../utils/schemas/candidate'
import { propertyFiltersArraySchema } from '../../utils/schemas/property'
import {
  entityIdsMatchingFilters,
  loadPropertyEntriesForEntities,
  type PropertyFilter,
} from '../../utils/properties'
import {
  anonymousCandidateIds,
  loadAnonymousScreening,
  maskCandidate,
  onlyOnRevealedCandidates,
} from '../../utils/anonymousScreening'

export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { candidate: ['read'] })
  const orgId = session.session.activeOrganizationId

  const query = await getValidatedQuery(event, candidateQuerySchema.parse)
  const ctx = await getAccessContext(event, session)
  if (query.excludeJobId) await requireJobAccess(event, session, query.excludeJobId, 'view')
  // Row-level scope: undefined for anyone who may browse the talent bank.
  const scope = candidateScopeCondition(ctx)

  // Blind first-pass screening: the filters below take exactly the input this
  // list is supposed to be hiding — a name, a gender, a birth date — so each of
  // them is confined to candidates who are already revealed.
  const screening = await loadAnonymousScreening(orgId)

  const offset = (query.page - 1) * query.limit
  // Quarantined candidates (pending GDPR erasure) are hidden from the main list;
  // they're managed from the retention review screen in settings.
  const conditions = [eq(candidate.organizationId, orgId), isNull(candidate.quarantinedAt)]
  if (scope) conditions.push(scope)

  if (query.search) {
    // Escape LIKE meta-characters to prevent pattern injection
    const escaped = query.search.replace(/[%_\\]/g, '\\$&')
    const pattern = `%${escaped}%`
    // Cross-job search: a name, an email, or something written in a CV. The
    // parsed résumé text lives on the document, so "kubernetes" finds every
    // candidate who ever uploaded a CV mentioning it, whichever job it was for.
    conditions.push(onlyOnRevealedCandidates(
      or(
        ilike(candidate.firstName, pattern),
        ilike(candidate.lastName, pattern),
        ilike(candidate.email, pattern),
        ilike(sql`concat(${candidate.firstName}, ' ', ${candidate.lastName})`, pattern),
        exists(
          db.select({ one: sql`1` })
            .from(document)
            .where(and(
              eq(document.candidateId, candidate.id),
              sql`${document.parsedContent}->>'text' ILIKE ${pattern}`,
            )),
        ),
      )!,
      screening,
    ))
  }

  if (query.talentBank === 'true') {
    conditions.push(gt(candidate.talentBankExpiresAt, new Date()))
  }
  else if (query.talentBank === 'false') {
    conditions.push(or(isNull(candidate.talentBankExpiresAt), lte(candidate.talentBankExpiresAt, new Date()))!)
  }

  if (query.excludeJobId) {
    conditions.push(
      notExists(
        db.select({ one: sql`1` })
          .from(application)
          .where(and(
            eq(application.candidateId, candidate.id),
            eq(application.jobId, query.excludeJobId),
          )),
      ),
    )
  }

  if (query.gender) {
    conditions.push(onlyOnRevealedCandidates(eq(candidate.gender, query.gender), screening))
  }

  // dateOfBirth is stored as ISO 8601 text (YYYY-MM-DD), so lexicographic comparison works
  if (query.dobFrom) {
    conditions.push(onlyOnRevealedCandidates(gte(candidate.dateOfBirth, query.dobFrom), screening))
  }
  if (query.dobTo) {
    conditions.push(onlyOnRevealedCandidates(lte(candidate.dateOfBirth, query.dobTo), screening))
  }

  // ── Custom property filters (intersection-based) ──
  let propertyFilters: PropertyFilter[] = []
  if (query.propertyFilters) {
    let raw: unknown
    try {
      raw = JSON.parse(query.propertyFilters)
    } catch {
      throw createError({ statusCode: 400, statusMessage: 'Invalid propertyFilters' })
    }
    const result = propertyFiltersArraySchema.safeParse(raw)
    if (!result.success) {
      throw createError({ statusCode: 400, statusMessage: 'Invalid propertyFilters' })
    }
    propertyFilters = result.data as PropertyFilter[]
  }
  if (propertyFilters.length > 0) {
    const matching = await entityIdsMatchingFilters({
      organizationId: orgId,
      entityType: 'candidate',
      filters: propertyFilters,
    })
    if (!matching || matching.size === 0) {
      return { data: [], total: 0, page: query.page, limit: query.limit }
    }
    conditions.push(inArray(candidate.id, [...matching]))
  }

  const where = and(...conditions)

  const [data, total] = await Promise.all([
    db
      .select({
        id: candidate.id,
        firstName: candidate.firstName,
        lastName: candidate.lastName,
        displayName: candidate.displayName,
        email: candidate.email,
        phone: candidate.phone,
        gender: candidate.gender,
        dateOfBirth: candidate.dateOfBirth,
        quickNotes: candidate.quickNotes,
        talentBankExpiresAt: candidate.talentBankExpiresAt,
        createdAt: candidate.createdAt,
        updatedAt: candidate.updatedAt,
        applicationCount: sql<number>`count(${application.id})::int`,
      })
      .from(candidate)
      .leftJoin(application, eq(application.candidateId, candidate.id))
      .where(where)
      .groupBy(candidate.id)
      .orderBy(desc(candidate.createdAt))
      .limit(query.limit)
      .offset(offset),
    db.$count(candidate, where),
  ])

  // Bulk-attach properties for the current page
  const ids = data.map((c) => c.id)
  const propertyMap = await loadPropertyEntriesForEntities({
    organizationId: orgId,
    entityType: 'candidate',
    entityIds: ids,
  })
  const anonymousIds = await anonymousCandidateIds(orgId, ids, screening)
  const enriched = data.map((c) => maskCandidate(
    { ...c, properties: propertyMap.get(c.id) ?? [] },
    anonymousIds.has(c.id),
  ))

  return { data: enriched, total, page: query.page, limit: query.limit }
})
