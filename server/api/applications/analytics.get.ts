import { z } from 'zod'
import { and, count, eq, gte, inArray, isNull, lt, sql } from 'drizzle-orm'
import { application, candidate, job } from '../../database/schema'
import { listAllPipelineStages } from '../../utils/pipelineStages'
import { resolveStage } from '~~/shared/pipeline-stages'
import {
  ANALYTICS_RANGES,
  DEFAULT_ANALYTICS_RANGE,
  bucketKeys,
  bucketUnit,
  rangeWindow,
  startOfBucket,
  zeroFilledBuckets,
  type ApplicationAnalytics,
} from '~~/shared/application-analytics'

/**
 * GET /api/applications/analytics
 *
 * The numbers behind /dashboard/applications/analytics: one organization's
 * applications, summarized over a rolling window. Aggregates only — no row ever
 * leaves this endpoint, which is why blind screening needs no masking here (a
 * per-stage count reveals nothing a stage tab does not already show).
 *
 * Quarantined candidates are excluded throughout, so every figure matches the
 * list this view reports on rather than quietly counting rows the recruiter
 * cannot see.
 */
export default defineEventHandler(async (event): Promise<ApplicationAnalytics> => {
  const session = await requirePermission(event, { application: ['read'] })
  const orgId = session.session.activeOrganizationId

  const { range } = await getValidatedQuery(event, z.object({
    range: z.enum(ANALYTICS_RANGES).default(DEFAULT_ANALYTICS_RANGE),
  }).parse)
  const ctx = await getAccessContext(event, session)
  // Row-level scope: undefined when the member reaches every job in the org.
  const scope = applicationScopeCondition(ctx)

  const now = new Date()
  const unit = bucketUnit(range)
  // Snapped to bucket boundaries so every column of the trend chart covers a
  // whole day/week/month. An unsnapped window starts mid-day and renders its
  // first column short, which reads as a dip that never happened. The current
  // bucket is still in progress, as on any rolling dashboard.
  const bounds = rangeWindow(range, now)
  const from = bounds.from ? startOfBucket(bounds.from, unit) : null
  const previousFrom = bounds.previousFrom ? startOfBucket(bounds.previousFrom, unit) : null

  const activeCandidateIds = db.select({ id: candidate.id }).from(candidate).where(and(
    eq(candidate.organizationId, orgId),
    isNull(candidate.quarantinedAt),
  ))
  const orgApplications = and(
    eq(application.organizationId, orgId),
    inArray(application.candidateId, activeCandidateIds),
    scope,
  )!
  /** Applications received in the window (everything, when the range is `all`). */
  const inWindow = from ? and(orgApplications, gte(application.createdAt, from))! : orgApplications

  // The bucket key is formatted in Postgres rather than parsed from a returned
  // timestamp: `timestamp without time zone` comes back as a Date read in the
  // server's local zone, which would shift every bucket by the host's offset.
  //
  // The unit is inlined rather than bound. This expression appears in both the
  // select list and the GROUP BY, and Postgres treats two bind parameters as
  // different expressions even when they carry the same value — which makes the
  // grouped column look ungrouped ("must appear in the GROUP BY clause").
  // `unit` is one of three literals from `bucketUnit`, never user input.
  const truncUnit = sql.raw(`'${unit}'`)
  const bucketExpr = sql<string>`to_char(date_trunc(${truncUnit}, ${application.createdAt}), 'YYYY-MM-DD')`

  const [
    stages,
    receivedCount,
    previousCount,
    allTimeCount,
    toReviewCount,
    stageRows,
    jobRows,
    scoreRow,
    trendRows,
    firstRow,
  ] = await Promise.all([
    // Every stage of the organization, including stages owned by a single job:
    // this list is cross-job, so an application can sit in a stage the shared
    // pipeline has never heard of.
    listAllPipelineStages(orgId),

    db.$count(application, inWindow),

    // The equally long window before this one. Both ends are snapped the same
    // way, so the two windows are the same length and the delta is honest.
    previousFrom && from
      ? db.$count(application, and(
          orgApplications,
          gte(application.createdAt, previousFrom),
          lt(application.createdAt, from),
        ))
      : Promise.resolve(null),

    db.$count(application, orgApplications),

    // Read receipts, not the inbox stage — the same definition the list's
    // "not viewed by me" filter and the dashboard's "to review" tile use.
    db.$count(application, from
      ? and(unviewedApplicationCondition({ organizationId: orgId, userId: session.user.id }), gte(application.createdAt, from), scope)
      : and(unviewedApplicationCondition({ organizationId: orgId, userId: session.user.id }), scope)),

    db
      .select({ status: application.status, count: count().as('count') })
      .from(application)
      .where(inWindow)
      .groupBy(application.status),

    // Top jobs by volume. Capped: past a handful of bars the ranking is the
    // story and the tail belongs in the list itself.
    db
      .select({ id: job.id, title: job.title, count: count(application.id).as('count') })
      .from(application)
      .innerJoin(job, eq(job.id, application.jobId))
      .where(inWindow)
      .groupBy(job.id, job.title)
      .orderBy(sql`count(${application.id}) desc`)
      .limit(8),

    // Bands, not a histogram: they are the buckets the list's score filter
    // offers, so a recruiter can click through to exactly these rows.
    db
      .select({
        high: sql<number>`count(*) filter (where ${application.score} >= 75)`,
        medium: sql<number>`count(*) filter (where ${application.score} >= 40 and ${application.score} < 75)`,
        low: sql<number>`count(*) filter (where ${application.score} < 40)`,
        none: sql<number>`count(*) filter (where ${application.score} is null)`,
        average: sql<number | null>`avg(${application.score})`,
        scored: sql<number>`count(${application.score})`,
      })
      .from(application)
      .where(inWindow),

    db
      .select({ bucket: bucketExpr, count: count().as('count') })
      .from(application)
      .where(inWindow)
      .groupBy(bucketExpr),

    // Where the chart starts when the range is `all`: the first application
    // ever received. Formatted in SQL for the same reason as the buckets.
    db
      .select({ first: sql<string | null>`to_char(min(${application.createdAt}), 'YYYY-MM-DD')` })
      .from(application)
      .where(orgApplications),
  ])

  // ── Trend ──
  // `date_trunc` returns only the buckets that have rows, so the empty ones are
  // filled in here: a week with no applications has to draw as a gap in the
  // chart, not as a chart with one fewer column.
  const trendStart = from
    ?? (firstRow[0]?.first ? new Date(`${firstRow[0].first}T00:00:00Z`) : now)
  const counts = Object.fromEntries(trendRows.map(row => [row.bucket, Number(row.count)]))
  const trend = zeroFilledBuckets(bucketKeys(trendStart, now, unit), counts)

  // ── Stage breakdown ──
  // Shared stages always appear, at zero if empty, so the pipeline reads in its
  // own order instead of rearranging itself as volume moves. Job-owned stages
  // only appear once something is actually sitting in them.
  const stageCounts = new Map(stageRows.map(row => [row.status, Number(row.count)]))
  const sharedKeys = stages.filter(s => s.jobId === null).map(s => s.key)
  const extraKeys = [...stageCounts.keys()].filter(key => !sharedKeys.includes(key))
  const byStage = [...sharedKeys, ...extraKeys].map((key) => {
    const stage = resolveStage(stages, key)
    return {
      key,
      name: stage.name,
      color: stage.color,
      category: stage.category,
      count: stageCounts.get(key) ?? 0,
    }
  })

  const scores = scoreRow[0]
  const averageScore = scores?.average == null ? null : Math.round(Number(scores.average))

  return {
    range,
    unit,
    from: from?.toISOString() ?? null,
    totals: {
      received: receivedCount,
      previous: previousCount,
      hired: byStage
        .filter(stage => stage.category === 'hired')
        .reduce((sum, stage) => sum + stage.count, 0),
      toReview: toReviewCount,
      averageScore,
      scored: Number(scores?.scored ?? 0),
      allTime: allTimeCount,
    },
    trend,
    byStage,
    byJob: jobRows.map(row => ({ id: row.id, title: row.title, count: Number(row.count) })),
    byScore: {
      high: Number(scores?.high ?? 0),
      medium: Number(scores?.medium ?? 0),
      low: Number(scores?.low ?? 0),
      none: Number(scores?.none ?? 0),
    },
  }
})
