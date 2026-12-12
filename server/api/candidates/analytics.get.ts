import { z } from 'zod'
import { and, count, countDistinct, eq, exists, gte, inArray, isNull, lt, sql } from 'drizzle-orm'
import { application, candidate, job } from '../../database/schema'
import {
  ANALYTICS_RANGES,
  DEFAULT_ANALYTICS_RANGE,
  bucketKeys,
  bucketUnit,
  rangeWindow,
  startOfBucket,
  zeroFilledBuckets,
} from '~~/shared/application-analytics'
import type { CandidateAnalytics } from '~~/shared/candidate-analytics'

/**
 * GET /api/candidates/analytics
 *
 * The numbers behind the insights panel on /dashboard/candidates: how the
 * candidate file grew over a rolling window, what it has applied to, and how
 * much of it is still held with valid talent-bank consent.
 *
 * Aggregates only — no row, name or email leaves this endpoint, which is why
 * blind screening needs no masking here: a per-job headcount reveals nothing
 * the jobs list does not already show. Quarantined candidates are excluded
 * throughout, exactly as they are from the list this panel sits above, so the
 * totals match the rows a recruiter can actually open.
 */
export default defineEventHandler(async (event): Promise<CandidateAnalytics> => {
  const session = await requirePermission(event, { candidate: ['read'] })
  const orgId = session.session.activeOrganizationId

  const { range } = await getValidatedQuery(event, z.object({
    range: z.enum(ANALYTICS_RANGES).default(DEFAULT_ANALYTICS_RANGE),
  }).parse)
  const ctx = await getAccessContext(event, session)
  // Row-level scope: undefined for anyone who may browse the talent bank. The
  // application-side counts are scoped the same way so a job the member cannot
  // open never shows up in the ranking.
  const candidateScope = candidateScopeCondition(ctx)
  const applicationScope = applicationScopeCondition(ctx)

  const now = new Date()
  const unit = bucketUnit(range)
  // Snapped to bucket boundaries so every column covers a whole day/week/month;
  // an unsnapped window renders its first column short, which reads as a dip
  // that never happened.
  const bounds = rangeWindow(range, now)
  const from = bounds.from ? startOfBucket(bounds.from, unit) : null
  const previousFrom = bounds.previousFrom ? startOfBucket(bounds.previousFrom, unit) : null

  const orgCandidates = and(
    eq(candidate.organizationId, orgId),
    isNull(candidate.quarantinedAt),
    candidateScope,
  )!
  /** Candidates added in the window (everyone, when the range is `all`). */
  const inWindow = from ? and(orgCandidates, gte(candidate.createdAt, from))! : orgCandidates

  /** The same set as a subquery, for the joins that count their applications. */
  const windowCandidateIds = db.select({ id: candidate.id }).from(candidate).where(inWindow)

  // Formatted in Postgres rather than parsed from a returned timestamp:
  // `timestamp without time zone` comes back as a Date read in the server's
  // local zone, which would shift every bucket by the host's offset. The unit
  // is inlined because Postgres treats two bind parameters as different
  // expressions, which would make the grouped column look ungrouped; it is one
  // of three literals from `bucketUnit`, never user input.
  const truncUnit = sql.raw(`'${unit}'`)
  const bucketExpr = sql<string>`to_char(date_trunc(${truncUnit}, ${candidate.createdAt}), 'YYYY-MM-DD')`

  const [
    addedCount,
    previousCount,
    allTimeCount,
    withApplicationsCount,
    applicationCount,
    consentRow,
    jobRows,
    trendRows,
    firstRow,
  ] = await Promise.all([
    db.$count(candidate, inWindow),

    // The equally long window before this one. Both ends are snapped the same
    // way, so the two windows are the same length and the delta is honest.
    previousFrom && from
      ? db.$count(candidate, and(
          orgCandidates,
          gte(candidate.createdAt, previousFrom),
          lt(candidate.createdAt, from),
        ))
      : Promise.resolve(null),

    db.$count(candidate, orgCandidates),

    db.$count(candidate, and(
      inWindow,
      exists(db.select({ one: sql`1` }).from(application).where(eq(application.candidateId, candidate.id))),
    )),

    db.$count(application, and(
      eq(application.organizationId, orgId),
      inArray(application.candidateId, windowCandidateIds),
      applicationScope,
    )),

    // Consent is a point-in-time fact, so "still valid" is measured against now
    // rather than against the end of the window.
    db
      .select({
        active: sql<number>`count(*) filter (where ${candidate.talentBankExpiresAt} > now())`,
        expired: sql<number>`count(*) filter (where ${candidate.talentBankExpiresAt} is not null and ${candidate.talentBankExpiresAt} <= now())`,
        never: sql<number>`count(*) filter (where ${candidate.talentBankExpiresAt} is null)`,
      })
      .from(candidate)
      .where(inWindow),

    // Counted distinctly: a candidate who applied to the same job twice is one
    // person in this ranking, not two.
    db
      .select({ id: job.id, title: job.title, count: countDistinct(application.candidateId).as('count') })
      .from(application)
      .innerJoin(job, eq(job.id, application.jobId))
      .where(and(
        eq(application.organizationId, orgId),
        inArray(application.candidateId, windowCandidateIds),
        applicationScope,
      ))
      .groupBy(job.id, job.title)
      .orderBy(sql`count(distinct ${application.candidateId}) desc`)
      .limit(8),

    db
      .select({ bucket: bucketExpr, count: count().as('count') })
      .from(candidate)
      .where(inWindow)
      .groupBy(bucketExpr),

    // Where the chart starts when the range is `all`: the first candidate ever
    // added. Formatted in SQL for the same reason as the buckets.
    db
      .select({ first: sql<string | null>`to_char(min(${candidate.createdAt}), 'YYYY-MM-DD')` })
      .from(candidate)
      .where(orgCandidates),
  ])

  // `date_trunc` returns only the buckets that have rows, so the empty ones are
  // filled in here: a week where nobody was added has to draw as a gap in the
  // chart, not as a chart with one fewer column.
  const trendStart = from
    ?? (firstRow[0]?.first ? new Date(`${firstRow[0].first}T00:00:00Z`) : now)
  const counts = Object.fromEntries(trendRows.map(row => [row.bucket, Number(row.count)]))
  const trend = zeroFilledBuckets(bucketKeys(trendStart, now, unit), counts)

  const consent = consentRow[0]

  return {
    range,
    unit,
    from: from?.toISOString() ?? null,
    totals: {
      added: addedCount,
      previous: previousCount,
      talentBank: Number(consent?.active ?? 0),
      withApplications: withApplicationsCount,
      // One decimal: "1.8 applications each" is a rate, and rounding it to 2
      // would claim a precision a handful of candidates cannot support.
      averageApplications: addedCount > 0 ? Math.round((applicationCount / addedCount) * 10) / 10 : null,
      allTime: allTimeCount,
    },
    trend,
    byJob: jobRows.map(row => ({ id: row.id, title: row.title, count: Number(row.count) })),
    byTalentBank: [
      { status: 'active', count: Number(consent?.active ?? 0) },
      { status: 'expired', count: Number(consent?.expired ?? 0) },
      { status: 'never', count: Number(consent?.never ?? 0) },
    ],
  }
})
