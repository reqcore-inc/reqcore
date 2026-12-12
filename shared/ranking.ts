/**
 * Priority ranking questions: the recruiter lists items, the applicant puts
 * every one of them in order, most important first.
 *
 * The answer is stored like a multi-select — a `string[]` of the item labels —
 * except that order is the whole point: index 0 is rank 1. Every item must
 * appear exactly once (no ties, no skipping), which `isCompleteRanking` checks
 * on both the form and the server. No weights, no scores.
 */

export const RANKING_QUESTION_TYPE = 'ranking'

/** Fewest and most items a ranking question may list. */
export const RANKING_MIN_ITEMS = 2
export const RANKING_MAX_ITEMS = 20

export function isRankingType(type: string | null | undefined): boolean {
  return type === RANKING_QUESTION_TYPE
}

/**
 * True when `value` ranks every one of `items` exactly once. Labels compare
 * exactly: they are the recruiter's own strings, sent back as they were given.
 */
export function isCompleteRanking(value: unknown, items: readonly string[] | null | undefined): value is string[] {
  if (!Array.isArray(value) || !items?.length) return false
  if (value.length !== items.length) return false
  if (!value.every(v => typeof v === 'string')) return false
  const seen = new Set(value as string[])
  return seen.size === items.length && items.every(item => seen.has(item))
}

/** Move the item at `from` to `to` and return the new order (a copy). */
export function moveRankingItem<T>(order: readonly T[], from: number, to: number): T[] {
  const next = [...order]
  if (from < 0 || from >= next.length || to < 0 || to >= next.length || from === to) return next
  const [item] = next.splice(from, 1)
  next.splice(to, 0, item as T)
  return next
}

/** "1. A\n2. B" — for plain-text surfaces such as exports and AI context. */
export function formatRankingText(value: readonly string[]): string {
  return value.map((item, i) => `${i + 1}. ${item}`).join('\n')
}
