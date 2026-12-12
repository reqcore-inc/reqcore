/**
 * ─────────────────────────────────────────────
 * Interview scorecards — single source of truth
 * ─────────────────────────────────────────────
 *
 * A scorecard is the evaluation model the ATS previously had no room for. The
 * AI scoring rubric (`scoring_criterion` / `criterion_score`) grades a written
 * application; nothing recorded what a human concluded after meeting someone,
 * so panel decisions lived in a meeting, in a chat thread, or in a memory.
 *
 * The model has three moving parts:
 *
 *   1. A **template** — the questions and the scale. Owned by the org, optionally
 *      pinned to one job. Every interviewer on an interview answers the same
 *      questions on the same scale, which is what makes two opinions comparable
 *      at all.
 *   2. A **snapshot**. Attaching a template to an interview copies its criteria
 *      and scale onto the interview. Editing the template afterwards never
 *      rewrites what a panel was actually asked — an evaluation record that can
 *      be revised retroactively is not a record.
 *   3. A **scorecard per interviewer**, holding one rating per criterion plus a
 *      hire recommendation.
 *
 * ── Why the blind is the feature ──────────────
 *
 * The whole point is independence. If a panellist can read a colleague's verdict
 * before writing their own, the second opinion is not a second opinion; it is an
 * echo, and the panel has less information than it thinks it has — exactly when
 * it is deciding whether to hire someone.
 *
 * So the rule is enforced server-side, not merely hidden in the UI: while you
 * owe the panel a scorecard, you cannot read anyone else's. You get access the
 * moment you submit, and the panel is revealed to everyone once the last
 * scorecard is in (or when an admin reveals it early, because someone left
 * mid-loop and the rest of the panel still has to decide).
 *
 * Someone who is *not* on the panel — a hiring manager reading results, a
 * recruiter coordinating — has no opinion to bias and reads freely.
 */

// ─── Scale ─────────────────────────────────────────────────────────

/**
 * Scores run 1..scaleMax. The default is deliberately even: a four-point scale
 * has no middle box to hide in, so "I would hire them" and "I would not" both
 * have to be said out loud.
 */
export const SCORECARD_DEFAULT_SCALE_MAX = 4
export const SCORECARD_MIN_SCALE_MAX = 2
export const SCORECARD_MAX_SCALE_MAX = 10

/** Default labels for the default scale. Orgs may replace them per template. */
export const SCORECARD_DEFAULT_SCALE_LABELS: string[] = [
  'Well below the bar',
  'Below the bar',
  'Meets the bar',
  'Clearly above the bar',
]

/** Labels for a scale, falling back to bare numbers when none were authored. */
export function scorecardScaleLabels(scaleMax: number, labels?: string[] | null): string[] {
  const authored = labels?.filter(l => typeof l === 'string' && l.trim().length > 0)
  if (authored && authored.length === scaleMax) return authored
  if (scaleMax === SCORECARD_DEFAULT_SCALE_MAX) return SCORECARD_DEFAULT_SCALE_LABELS
  return Array.from({ length: scaleMax }, (_, i) => String(i + 1))
}

/**
 * How far two panellists have to be apart before the disagreement is called out
 * rather than averaged away. Scaled to the rubric: on the default 4-point scale
 * a 2-point gap is one person saying "no" and another saying "yes".
 */
export function scorecardSplitThreshold(scaleMax: number): number {
  return Math.max(2, Math.round(scaleMax * 0.4))
}

// ─── Recommendation ────────────────────────────────────────────────

/**
 * The hire question, asked separately from the criteria. A panellist can rate
 * every competence well and still not want to hire; folding the conclusion into
 * an average would lose that.
 */
export const SCORECARD_RECOMMENDATIONS = ['strong_no', 'no', 'yes', 'strong_yes'] as const
export type ScorecardRecommendation = typeof SCORECARD_RECOMMENDATIONS[number]

export const SCORECARD_RECOMMENDATION_LABELS: Record<ScorecardRecommendation, string> = {
  strong_no: 'Strong no',
  no: 'No',
  yes: 'Yes',
  strong_yes: 'Strong yes',
}

/** Signed weight used to describe which way a panel leans. */
export const SCORECARD_RECOMMENDATION_WEIGHT: Record<ScorecardRecommendation, number> = {
  strong_no: -2,
  no: -1,
  yes: 1,
  strong_yes: 2,
}

// ─── Status ────────────────────────────────────────────────────────

export const SCORECARD_STATUSES = ['pending', 'submitted'] as const
export type ScorecardStatus = typeof SCORECARD_STATUSES[number]

// ─── Criteria ──────────────────────────────────────────────────────

/** A criterion as copied onto an interview. Never changes once attached. */
export interface ScorecardCriterionSnapshot {
  key: string
  title: string
  /** What "meets the bar" looks like, so two interviewers read the scale alike. */
  description: string | null
}

export const SCORECARD_MAX_CRITERIA = 20

/**
 * Normalize a free-text criterion title into a stable key. Ratings are stored
 * against keys, so a key has to survive the criterion being renamed.
 */
export function scorecardCriterionKey(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/æ/g, 'ae')
    .replace(/ø/g, 'o')
    .replace(/å/g, 'a')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48)
  return slug || 'criterion'
}

/** Assign unique keys across a criterion list, preserving any already set. */
export function assignCriterionKeys<T extends { key?: string | null, title: string }>(
  criteria: T[],
): (T & { key: string })[] {
  const used = new Set<string>()
  return criteria.map((c) => {
    const base = c.key?.trim() || scorecardCriterionKey(c.title)
    let key = base
    let n = 2
    while (used.has(key)) key = `${base}_${n++}`
    used.add(key)
    return { ...c, key }
  })
}

// ─── Presets ───────────────────────────────────────────────────────

export interface ScorecardPreset {
  id: string
  name: string
  description: string
  criteria: { title: string, description: string }[]
  /** A preset that implies its own scale (grant reviews are scored 1–10). Absent = keep the form's scale. */
  scaleMax?: number
}

/**
 * Starter rubrics for a grants workspace: a panel reviewing a written
 * application, scored 1–10 with a note per criterion.
 */
export const GRANT_REVIEW_PRESETS: ScorecardPreset[] = [
  {
    id: 'grant_review',
    name: 'Grant application review',
    description: 'For a review panel scoring written grant applications.',
    scaleMax: 10,
    criteria: [
      { title: 'Alignment with our mission', description: 'How closely the project serves the purpose of this grant program.' },
      { title: 'Need and impact', description: 'The problem is real and well evidenced, and the project would make a measurable difference.' },
      { title: 'Feasibility and plan', description: 'Clear goals, a realistic timeline and a plan the team can actually deliver.' },
      { title: 'Budget', description: 'Costs are reasonable, justified and match the plan.' },
      { title: 'Capacity of the applicant', description: 'The organization or team has the experience and resources to carry it out.' },
    ],
  },
]

/**
 * Starter rubrics. These exist so an org's first scorecard is written by editing
 * something rather than by staring at an empty form — the reason most
 * structured-interview rollouts stall on day one.
 */
export const SCORECARD_PRESETS: ScorecardPreset[] = [
  {
    id: 'general',
    name: 'General interview',
    description: 'A broad rubric that works for most roles and most first interviews.',
    criteria: [
      { title: 'Role competence', description: 'Can they do the work this role actually requires? Judge on worked examples, not job titles.' },
      { title: 'Problem solving', description: 'How they break down something unfamiliar, and whether they notice what they do not know.' },
      { title: 'Collaboration', description: 'Evidence of working well with others: handling disagreement, giving and taking feedback.' },
      { title: 'Communication', description: 'Explains their reasoning clearly and at the right level for the listener.' },
      { title: 'Motivation', description: 'Why this role and this company, specifically. Not enthusiasm — reasons.' },
    ],
  },
  {
    id: 'technical',
    name: 'Technical interview',
    description: 'For a hands-on session where work is produced or discussed in depth.',
    criteria: [
      { title: 'Technical depth', description: 'Depth in the areas the role needs. Can they go one level below the summary?' },
      { title: 'Problem solving', description: 'Approach to an unfamiliar problem: framing, trade-offs, checking their own work.' },
      { title: 'Code and craft', description: 'Quality, readability and testing of what they produced or described.' },
      { title: 'Debugging and judgement', description: 'How they narrow down a failure and decide what is worth fixing.' },
      { title: 'Technical communication', description: 'Explains technical choices to someone who was not in the room.' },
    ],
  },
  {
    id: 'manager',
    name: 'Hiring manager interview',
    description: 'For the manager conversation: scope, ownership and how they work with a team.',
    criteria: [
      { title: 'Ownership', description: 'Takes responsibility for outcomes, not just tasks. Evidence of following something through.' },
      { title: 'Scope and impact', description: 'The size of problem they have handled, and what actually changed as a result.' },
      { title: 'Working with others', description: 'How they operate across a team: stakeholders, conflict, unclear ownership.' },
      { title: 'Judgement under pressure', description: 'Decisions made with incomplete information, and what they would do differently.' },
      { title: 'Growth', description: 'What they have learned recently and how. Response to feedback they disagreed with.' },
    ],
  },
]

// ─── Comparison ────────────────────────────────────────────────────

export interface ScorecardRatingLike {
  criterionKey: string
  score: number | null
  comment?: string | null
}

export interface ScorecardLike {
  id: string
  userId: string
  status: ScorecardStatus
  recommendation: ScorecardRecommendation | null
  ratings: ScorecardRatingLike[]
}

export interface CriterionComparison {
  key: string
  title: string
  description: string | null
  /** One entry per submitted scorecard that actually rated this criterion. */
  scores: { userId: string, score: number }[]
  average: number | null
  low: number | null
  high: number | null
  spread: number | null
  /** The panel disagreed by at least `scorecardSplitThreshold(scaleMax)`. */
  split: boolean
}

export interface ScorecardComparison {
  total: number
  submitted: number
  pending: number
  /** Every panellist has submitted. */
  complete: boolean
  criteria: CriterionComparison[]
  /** Mean of every score across every submitted scorecard, or null. */
  averageScore: number | null
  recommendations: Record<ScorecardRecommendation, number>
  /** Everyone who gave a recommendation landed on the same side of the line. */
  unanimous: boolean
  /** Criterion keys the panel is split on, worst disagreement first. */
  splitCriteria: string[]
}

function mean(values: number[]): number | null {
  if (!values.length) return null
  return Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 100) / 100
}

/**
 * Compare a panel's submitted scorecards against the criteria they were asked.
 *
 * Pending scorecards contribute nothing but the pending count: a half-written
 * draft is not an opinion, and averaging it in would make the panel look more
 * decided than it is.
 */
export function compareScorecards(
  criteria: ScorecardCriterionSnapshot[],
  scorecards: ScorecardLike[],
  scaleMax: number = SCORECARD_DEFAULT_SCALE_MAX,
): ScorecardComparison {
  const submitted = scorecards.filter(s => s.status === 'submitted')
  const threshold = scorecardSplitThreshold(scaleMax)

  const comparisons: CriterionComparison[] = criteria.map((criterion) => {
    const scores: { userId: string, score: number }[] = []
    for (const card of submitted) {
      const rating = card.ratings.find(r => r.criterionKey === criterion.key)
      if (rating && typeof rating.score === 'number') {
        scores.push({ userId: card.userId, score: rating.score })
      }
    }
    const values = scores.map(s => s.score)
    const low = values.length ? Math.min(...values) : null
    const high = values.length ? Math.max(...values) : null
    const spread = low !== null && high !== null ? high - low : null
    return {
      key: criterion.key,
      title: criterion.title,
      description: criterion.description,
      scores,
      average: mean(values),
      low,
      high,
      spread,
      split: spread !== null && spread >= threshold,
    }
  })

  const recommendations = { strong_no: 0, no: 0, yes: 0, strong_yes: 0 } as Record<ScorecardRecommendation, number>
  for (const card of submitted) {
    if (card.recommendation) recommendations[card.recommendation]++
  }

  const given = submitted
    .map(s => s.recommendation)
    .filter((r): r is ScorecardRecommendation => !!r)
  const positives = given.filter(r => SCORECARD_RECOMMENDATION_WEIGHT[r] > 0).length
  const unanimous = given.length > 0 && (positives === 0 || positives === given.length)

  return {
    total: scorecards.length,
    submitted: submitted.length,
    pending: scorecards.length - submitted.length,
    complete: scorecards.length > 0 && submitted.length === scorecards.length,
    criteria: comparisons,
    averageScore: mean(comparisons.flatMap(c => c.scores.map(s => s.score))),
    recommendations,
    unanimous,
    splitCriteria: comparisons
      .filter(c => c.split)
      .sort((a, b) => (b.spread ?? 0) - (a.spread ?? 0))
      .map(c => c.key),
  }
}

// ─── The blind ─────────────────────────────────────────────────────

export type ScorecardVisibility =
  /** Revealed by an admin, or the last scorecard came in. */
  | 'revealed'
  /** The viewer submitted theirs, so nobody else's can influence it. */
  | 'submitted_own'
  /** The viewer owes nothing to this panel and reads freely. */
  | 'not_on_panel'
  /** The viewer still owes a scorecard. Everyone else's answers stay hidden. */
  | 'blind'

/**
 * Decide whether a viewer may read the rest of the panel's answers.
 *
 * Called on the server before anything is serialized, and again in the UI to
 * explain *why* something is hidden. Never call it only in the UI.
 */
export function scorecardVisibility(params: {
  /** The viewer's own scorecard on this interview, if they are on the panel. */
  viewerScorecard: { status: ScorecardStatus } | null
  revealedAt: Date | string | null
}): ScorecardVisibility {
  if (params.revealedAt) return 'revealed'
  if (!params.viewerScorecard) return 'not_on_panel'
  if (params.viewerScorecard.status === 'submitted') return 'submitted_own'
  return 'blind'
}

export function scorecardsAreVisible(visibility: ScorecardVisibility): boolean {
  return visibility !== 'blind'
}
