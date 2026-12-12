/**
 * ─────────────────────────────────────────────
 * Talent bank — pure helpers shared by client and server
 * ─────────────────────────────────────────────
 *
 * The talent bank is the set of candidates who ticked "keep my application on
 * file for future roles" and whose agreement has not run out. Nothing here
 * touches a database: the date arithmetic and the matching heuristics live in
 * one place so the settings page, the candidates list, the public renew page
 * and the cron agree on what "in the bank" means.
 */

/** Bounds for how long an org may keep opted-in candidates on file. */
export const TALENT_BANK_MONTHS_MIN = 3
export const TALENT_BANK_MONTHS_MAX = 36
export const TALENT_BANK_MONTHS_DEFAULT = 12

/** Days before expiry that the renewal reminder goes out. */
export const TALENT_BANK_REMINDER_DAYS = 30

export type TalentBankStatus = 'none' | 'active' | 'expiring' | 'expired'

/** Add calendar months, clamping to the end of the target month. */
export function addCalendarMonths(date: Date, months: number): Date {
  const d = new Date(date.getTime())
  const targetMonth = d.getMonth() + months
  d.setMonth(targetMonth)
  if (d.getMonth() !== ((targetMonth % 12) + 12) % 12) d.setDate(0)
  return d
}

/**
 * What a new grant of `months` from `now` extends the on-file period to.
 * Never shortens: a renewal on an application form two weeks after the
 * previous grant must not pull the expiry back.
 */
export function extendTalentBankExpiry(
  current: Date | null | undefined,
  now: Date,
  months: number,
): Date {
  const proposed = addCalendarMonths(now, months)
  if (current && current > proposed) return current
  return proposed
}

export function talentBankStatus(
  expiresAt: Date | string | null | undefined,
  now: Date = new Date(),
  reminderDays: number = TALENT_BANK_REMINDER_DAYS,
): TalentBankStatus {
  if (!expiresAt) return 'none'
  const expiry = expiresAt instanceof Date ? expiresAt : new Date(expiresAt)
  if (Number.isNaN(expiry.getTime())) return 'none'
  if (now >= expiry) return 'expired'
  if (now.getTime() >= expiry.getTime() - reminderDays * 24 * 60 * 60 * 1000) return 'expiring'
  return 'active'
}

export function isInTalentBank(expiresAt: Date | string | null | undefined, now: Date = new Date()): boolean {
  const status = talentBankStatus(expiresAt, now)
  return status === 'active' || status === 'expiring'
}

// ─── Matching ────────────────────────────────────────────────────

/**
 * Words too common to say anything about fit. Short and deliberately
 * language-agnostic-ish: Norwegian and English stopwords both appear because
 * the same org writes ads in either.
 */
const STOPWORDS = new Set([
  'and', 'the', 'for', 'with', 'you', 'our', 'are', 'will', 'have', 'this', 'that', 'from', 'your',
  'who', 'can', 'all', 'not', 'but', 'has', 'was', 'per', 'til', 'som', 'med', 'for', 'det', 'har',
  'skal', 'kan', 'ved', 'også', 'våre', 'vår', 'vil', 'blir', 'være', 'eller', 'ikke', 'and/or',
  'job', 'jobb', 'role', 'rolle', 'stilling', 'position', 'team', 'work', 'arbeid', 'company',
  'selskap', 'experience', 'erfaring', 'about', 'more', 'than', 'into', 'over', 'under', 'well',
  'good', 'strong', 'ability', 'skills', 'looking', 'seeking', 'søker', 'ønsker', 'etter', 'hos',
  'senior', 'junior', 'lead', 'manager', 'medarbeider', 'konsulent', 'consultant', 'specialist',
])

/** Lower-case word tokens of at least three letters, deduplicated. */
export function keywordTokens(text: string | null | undefined, max = 60): string[] {
  if (!text) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of text.toLowerCase().split(/[^\p{L}\p{N}+#.]+/u)) {
    const word = raw.replace(/^[.#+]+|[.#+]+$/g, '')
    if (word.length < 3 || STOPWORDS.has(word) || /^\d+$/.test(word)) continue
    if (seen.has(word)) continue
    seen.add(word)
    out.push(word)
    if (out.length >= max) break
  }
  return out
}

export interface TalentBankMatchInput {
  /** Words from the job title, weighted highest. */
  titleTerms: string[]
  /** Words from the description and the scoring criteria. */
  bodyTerms: string[]
  /**
   * The open-application areas of interest this role belongs to — normally
   * one, from `job.areaOfInterest`. Empty when the org runs no open
   * application or nobody tagged the role.
   */
  areas?: string[]
}

export interface TalentBankCandidateMaterial {
  /** Concatenated resume text, cover letters and quick notes. */
  text: string
  /** Titles of jobs the candidate applied to before. */
  previousJobTitles: string[]
  /** Best pipeline stage category the candidate reached anywhere. */
  bestStageCategory: 'new' | 'in_progress' | 'hired' | 'rejected' | null
  /** Highest AI score across previous applications, 0–100, if any. */
  bestScore: number | null
  /**
   * Areas of interest the candidate chose on their open application, if they
   * sent one. Empty for someone who arrived through an ordinary application.
   */
  areas?: string[]
  /** When the candidate last applied. Drives the recency weighting. */
  lastAppliedAt?: Date | string | null
}

export interface TalentBankMatch {
  score: number
  /** Terms from the job that appear in the candidate's material, for the UI to show why. */
  matchedTerms: string[]
  /**
   * Areas of interest shared by the role and the candidate's open
   * application. Shown as its own badge, because "they asked for exactly this
   * kind of work" is a categorically better reason than "their CV happens to
   * contain the word".
   */
  matchedAreas: string[]
}

/**
 * How long a candidate's stated interest counts as current.
 *
 * Someone who said six weeks ago that they want warehouse work almost
 * certainly still does. Someone who said it two years ago may well have found
 * it. The weighting decays over this window rather than cutting off at it —
 * the consent, not this number, decides who is still in the bank at all.
 */
export const TALENT_BANK_RECENCY_WINDOW_DAYS = 365

/**
 * A deliberately simple keyword-overlap ranking. It exists so the panel on a
 * new job has an order that is better than "most recent", not to replace the
 * AI scoring that runs once a candidate is actually added to the pipeline.
 *
 * Two signals sit above the keywords. An area of interest is worth more than
 * any number of matching words because it is not inference: the candidate was
 * shown a list and picked this one. And recency, because a stated preference
 * is a claim about a moment — the whole point of the open application is to
 * reach people while they still want the work they said they wanted.
 */
export function scoreTalentBankMatch(
  jobTerms: TalentBankMatchInput,
  material: TalentBankCandidateMaterial,
  now: Date = new Date(),
): TalentBankMatch {
  const haystack = ` ${material.text.toLowerCase()} ${material.previousJobTitles.join(' ').toLowerCase()} `
  const matched: string[] = []
  let score = 0

  for (const term of jobTerms.titleTerms) {
    if (haystack.includes(term)) {
      score += 6
      matched.push(term)
    }
  }
  for (const term of jobTerms.bodyTerms) {
    if (matched.includes(term)) continue
    if (haystack.includes(term)) {
      score += 1
      matched.push(term)
    }
  }

  // An area the candidate chose themselves outweighs the whole keyword
  // overlap: they were shown a list of the org's role families and said "that
  // one". Nothing inferred from a CV is that direct.
  const jobAreas = (jobTerms.areas ?? []).map(a => a.trim().toLowerCase()).filter(Boolean)
  const candidateAreas = material.areas ?? []
  const matchedAreas = candidateAreas.filter(a => jobAreas.includes(a.trim().toLowerCase()))
  score += matchedAreas.length * 12

  // Someone who got to an interview before is worth a second look before
  // someone who was screened out at the inbox.
  if (material.bestStageCategory === 'in_progress') score += 4
  else if (material.bestStageCategory === 'hired') score += 2
  if (material.bestScore != null) score += Math.round(material.bestScore / 25)

  // Recency, applied as a decay over the whole score rather than as a bonus.
  // A bonus would let a two-year-old application with a dense keyword overlap
  // outrank last month's exact-area match, which is the wrong answer for a
  // recruiter about to send an invitation — the older candidate is the one
  // more likely to have moved on.
  score = Math.round(score * recencyWeight(material.lastAppliedAt, now))

  return { score, matchedTerms: matched.slice(0, 8), matchedAreas }
}

/**
 * 1.0 for an application sent today, decaying linearly to 0.5 at the end of
 * the recency window and holding there.
 *
 * It floors at 0.5 rather than 0 on purpose: someone who has been on file for
 * three years and renewed their consent to stay there is still a real
 * candidate, and halving them is enough to put this year's applicants first
 * without burying them.
 */
export function recencyWeight(
  lastAppliedAt: Date | string | null | undefined,
  now: Date = new Date(),
): number {
  if (!lastAppliedAt) return 0.75 // unknown: neither fresh nor stale
  const when = lastAppliedAt instanceof Date ? lastAppliedAt : new Date(lastAppliedAt)
  if (Number.isNaN(when.getTime())) return 0.75
  const days = (now.getTime() - when.getTime()) / (24 * 60 * 60 * 1000)
  if (days <= 0) return 1
  if (days >= TALENT_BANK_RECENCY_WINDOW_DAYS) return 0.5
  return 1 - 0.5 * (days / TALENT_BANK_RECENCY_WINDOW_DAYS)
}
