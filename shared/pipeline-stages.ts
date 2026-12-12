/**
 * ─────────────────────────────────────────────
 * Pipeline stages — single source of truth
 * ─────────────────────────────────────────────
 *
 * An organization's hiring pipeline is a list of stages it defines itself.
 * Every application stores the `key` of the stage it is in (`application.status`),
 * and a composite foreign key guarantees the key always refers to a stage that
 * exists for the same organization.
 *
 * Three stages exist in every organization and cannot be deleted — their keys
 * are fixed so the rest of the system can rely on them:
 *
 *   - `new`      — where every application lands (category `new`)
 *   - `hired`    — the successful terminal stage (category `hired`)
 *   - `rejected` — the unsuccessful terminal stage (category `rejected`)
 *
 * They can still be renamed and recoloured. Everything else is customisable:
 * add, rename, recolour, reorder and delete stages. Deleting a stage moves the
 * applications in it to a stage of the caller's choosing in the same transaction.
 *
 * Each stage has a `category` that carries the *meaning* the rest of the app needs
 * (which stages count as "still in play", which are terminal, which mean
 * "decided against"). Code must branch on category, never on a stage key, except
 * for the three fixed keys above.
 *
 * Applications may move from any stage to any other stage. Transition graphs are
 * deliberately not configurable: a recruiter dragging a candidate back one step
 * should never be told the move is illegal, and the audit trail records every
 * move regardless.
 *
 * A job normally runs on the organization's shared pipeline. A job can instead
 * have its own: the three system stages stay shared, and the in-between stages
 * become the job's own rows (`jobId` set). `effectivePipelineStages` builds the
 * list a given job actually uses; everything that offers "move to" choices or
 * validates a stage key for an application must go through it.
 *
 * Imported by both the client and the server so labels, colours and validation
 * never drift.
 */

// ─── Categories ────────────────────────────────────────────────────

export const STAGE_CATEGORIES = ['new', 'in_progress', 'hired', 'rejected'] as const
export type StageCategory = typeof STAGE_CATEGORIES[number]

/** Categories a user may pick for a custom stage. `new` is reserved for the inbox. */
export const CUSTOM_STAGE_CATEGORIES = ['in_progress', 'hired', 'rejected'] as const satisfies readonly StageCategory[]

export const STAGE_CATEGORY_LABELS: Record<StageCategory, string> = {
  new: 'Inbox',
  in_progress: 'In progress',
  hired: 'Hired',
  rejected: 'Rejected',
}

export const STAGE_CATEGORY_DESCRIPTIONS: Record<StageCategory, string> = {
  new: 'Where every new application lands.',
  in_progress: 'The candidate is still being considered.',
  hired: 'The candidate got the job. Counts as a hire in reports.',
  rejected: 'The candidate is out of the running. Hidden from "to review" counts.',
}

/** The same categories as a grants workspace reads them. */
export const GRANTS_STAGE_CATEGORY_LABELS: Record<StageCategory, string> = {
  new: 'Inbox',
  in_progress: 'In progress',
  hired: 'Awarded',
  rejected: 'Declined',
}

export const GRANTS_STAGE_CATEGORY_DESCRIPTIONS: Record<StageCategory, string> = {
  new: 'Where every new application lands.',
  in_progress: 'The application is still being reviewed.',
  hired: 'The application was funded. Counts as an award in reports.',
  rejected: 'The application was declined or withdrawn. Hidden from "to review" counts.',
}

/** Display order of categories: inbox first, terminal stages last. */
const CATEGORY_RANK: Record<StageCategory, number> = {
  new: 0,
  in_progress: 1,
  hired: 2,
  rejected: 3,
}

/** Stages in these categories are still "in play" for a job. */
export const ACTIVE_STAGE_CATEGORIES: readonly StageCategory[] = ['new', 'in_progress']

// ─── Fixed (system) stages ─────────────────────────────────────────

export const SYSTEM_STAGE_KEYS = ['new', 'hired', 'rejected'] as const
export type SystemStageKey = typeof SYSTEM_STAGE_KEYS[number]

export const INITIAL_STAGE_KEY: SystemStageKey = 'new'

export function isSystemStageKey(key: string): key is SystemStageKey {
  return (SYSTEM_STAGE_KEYS as readonly string[]).includes(key)
}

// ─── Colours ───────────────────────────────────────────────────────
// A fixed palette so a stage colour is a token, not arbitrary CSS. Every entry
// carries complete class strings — Tailwind only ships classes it can see in
// source, so these must never be built by string concatenation.

export const STAGE_COLORS = [
  'blue', 'violet', 'amber', 'teal', 'green', 'gray',
  'rose', 'orange', 'cyan', 'indigo', 'pink', 'lime', 'emerald', 'fuchsia',
] as const
export type StageColor = typeof STAGE_COLORS[number]

export interface StageColorClasses {
  /** Small dot / bar segment (solid fill). */
  dot: string
  /** Soft badge with ring: pipeline header badge, table chips. */
  badge: string
  /** Soft badge without ring: timeline chips. */
  chip: string
  /** Text colour on a light background. */
  text: string
  /** Soft background tile (dashboard stage tiles). */
  tile: string
  /** Solid call-to-action button. */
  button: string
  /** Quiet text button (pipeline cards). */
  buttonQuiet: string
}

export const STAGE_COLOR_CLASSES: Record<StageColor, StageColorClasses> = {
  blue: {
    dot: 'bg-blue-500 dark:bg-blue-400',
    badge: 'bg-blue-50 text-blue-700 ring-blue-200 dark:bg-blue-950/50 dark:text-blue-400 dark:ring-blue-800',
    chip: 'bg-blue-100 text-blue-700 dark:bg-blue-900/60 dark:text-blue-300',
    text: 'text-blue-600 dark:text-blue-400',
    tile: 'bg-blue-50 dark:bg-blue-950/40',
    button: 'bg-blue-600 text-white hover:bg-blue-700',
    buttonQuiet: 'text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950',
  },
  violet: {
    dot: 'bg-violet-500 dark:bg-violet-400',
    badge: 'bg-violet-50 text-violet-700 ring-violet-200 dark:bg-violet-950/50 dark:text-violet-400 dark:ring-violet-800',
    chip: 'bg-violet-100 text-violet-700 dark:bg-violet-900/60 dark:text-violet-300',
    text: 'text-violet-600 dark:text-violet-400',
    tile: 'bg-violet-50 dark:bg-violet-950/40',
    button: 'bg-violet-600 text-white hover:bg-violet-700',
    buttonQuiet: 'text-violet-600 dark:text-violet-400 hover:bg-violet-50 dark:hover:bg-violet-950',
  },
  amber: {
    dot: 'bg-amber-500 dark:bg-amber-400',
    badge: 'bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-950/50 dark:text-amber-400 dark:ring-amber-800',
    chip: 'bg-amber-100 text-amber-700 dark:bg-amber-900/60 dark:text-amber-300',
    text: 'text-amber-600 dark:text-amber-400',
    tile: 'bg-amber-50 dark:bg-amber-950/40',
    button: 'bg-amber-600 text-white hover:bg-amber-700',
    buttonQuiet: 'text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950',
  },
  teal: {
    dot: 'bg-teal-500 dark:bg-teal-400',
    badge: 'bg-teal-50 text-teal-700 ring-teal-200 dark:bg-teal-950/50 dark:text-teal-400 dark:ring-teal-800',
    chip: 'bg-teal-100 text-teal-700 dark:bg-teal-900/60 dark:text-teal-300',
    text: 'text-teal-600 dark:text-teal-400',
    tile: 'bg-teal-50 dark:bg-teal-950/40',
    button: 'bg-teal-600 text-white hover:bg-teal-700',
    buttonQuiet: 'text-teal-600 dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950',
  },
  green: {
    dot: 'bg-green-600 dark:bg-green-300',
    badge: 'bg-green-50 text-green-700 ring-green-200 dark:bg-green-950/50 dark:text-green-400 dark:ring-green-800',
    chip: 'bg-green-100 text-green-700 dark:bg-green-900/60 dark:text-green-300',
    text: 'text-green-600 dark:text-green-400',
    tile: 'bg-green-50 dark:bg-green-950/40',
    button: 'bg-green-700 text-white hover:bg-green-800',
    buttonQuiet: 'text-green-700 dark:text-green-300 hover:bg-green-100 dark:hover:bg-green-900',
  },
  gray: {
    dot: 'bg-surface-400 dark:bg-surface-500',
    badge: 'bg-surface-100 text-surface-500 ring-surface-200 dark:bg-surface-800/50 dark:text-surface-400 dark:ring-surface-700',
    chip: 'bg-surface-200 text-surface-600 dark:bg-surface-700 dark:text-surface-300',
    text: 'text-surface-500 dark:text-surface-400',
    tile: 'bg-surface-100 dark:bg-surface-800',
    button: 'bg-surface-700 text-white hover:bg-surface-800 dark:bg-surface-600 dark:hover:bg-surface-500',
    buttonQuiet: 'text-surface-600 dark:text-surface-300 hover:bg-surface-100 dark:hover:bg-surface-700',
  },
  rose: {
    dot: 'bg-rose-500 dark:bg-rose-400',
    badge: 'bg-rose-50 text-rose-700 ring-rose-200 dark:bg-rose-950/50 dark:text-rose-400 dark:ring-rose-800',
    chip: 'bg-rose-100 text-rose-700 dark:bg-rose-900/60 dark:text-rose-300',
    text: 'text-rose-600 dark:text-rose-400',
    tile: 'bg-rose-50 dark:bg-rose-950/40',
    button: 'bg-rose-600 text-white hover:bg-rose-700',
    buttonQuiet: 'text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950',
  },
  orange: {
    dot: 'bg-orange-500 dark:bg-orange-400',
    badge: 'bg-orange-50 text-orange-700 ring-orange-200 dark:bg-orange-950/50 dark:text-orange-400 dark:ring-orange-800',
    chip: 'bg-orange-100 text-orange-700 dark:bg-orange-900/60 dark:text-orange-300',
    text: 'text-orange-600 dark:text-orange-400',
    tile: 'bg-orange-50 dark:bg-orange-950/40',
    button: 'bg-orange-600 text-white hover:bg-orange-700',
    buttonQuiet: 'text-orange-600 dark:text-orange-400 hover:bg-orange-50 dark:hover:bg-orange-950',
  },
  cyan: {
    dot: 'bg-cyan-500 dark:bg-cyan-400',
    badge: 'bg-cyan-50 text-cyan-700 ring-cyan-200 dark:bg-cyan-950/50 dark:text-cyan-400 dark:ring-cyan-800',
    chip: 'bg-cyan-100 text-cyan-700 dark:bg-cyan-900/60 dark:text-cyan-300',
    text: 'text-cyan-600 dark:text-cyan-400',
    tile: 'bg-cyan-50 dark:bg-cyan-950/40',
    button: 'bg-cyan-600 text-white hover:bg-cyan-700',
    buttonQuiet: 'text-cyan-600 dark:text-cyan-400 hover:bg-cyan-50 dark:hover:bg-cyan-950',
  },
  indigo: {
    dot: 'bg-indigo-500 dark:bg-indigo-400',
    badge: 'bg-indigo-50 text-indigo-700 ring-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-400 dark:ring-indigo-800',
    chip: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/60 dark:text-indigo-300',
    text: 'text-indigo-600 dark:text-indigo-400',
    tile: 'bg-indigo-50 dark:bg-indigo-950/40',
    button: 'bg-indigo-600 text-white hover:bg-indigo-700',
    buttonQuiet: 'text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950',
  },
  pink: {
    dot: 'bg-pink-500 dark:bg-pink-400',
    badge: 'bg-pink-50 text-pink-700 ring-pink-200 dark:bg-pink-950/50 dark:text-pink-400 dark:ring-pink-800',
    chip: 'bg-pink-100 text-pink-700 dark:bg-pink-900/60 dark:text-pink-300',
    text: 'text-pink-600 dark:text-pink-400',
    tile: 'bg-pink-50 dark:bg-pink-950/40',
    button: 'bg-pink-600 text-white hover:bg-pink-700',
    buttonQuiet: 'text-pink-600 dark:text-pink-400 hover:bg-pink-50 dark:hover:bg-pink-950',
  },
  lime: {
    dot: 'bg-lime-500 dark:bg-lime-400',
    badge: 'bg-lime-50 text-lime-700 ring-lime-200 dark:bg-lime-950/50 dark:text-lime-400 dark:ring-lime-800',
    chip: 'bg-lime-100 text-lime-700 dark:bg-lime-900/60 dark:text-lime-300',
    text: 'text-lime-600 dark:text-lime-400',
    tile: 'bg-lime-50 dark:bg-lime-950/40',
    button: 'bg-lime-600 text-white hover:bg-lime-700',
    buttonQuiet: 'text-lime-600 dark:text-lime-400 hover:bg-lime-50 dark:hover:bg-lime-950',
  },
  emerald: {
    dot: 'bg-emerald-500 dark:bg-emerald-400',
    badge: 'bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-400 dark:ring-emerald-800',
    chip: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/60 dark:text-emerald-300',
    text: 'text-emerald-600 dark:text-emerald-400',
    tile: 'bg-emerald-50 dark:bg-emerald-950/40',
    button: 'bg-emerald-600 text-white hover:bg-emerald-700',
    buttonQuiet: 'text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950',
  },
  fuchsia: {
    dot: 'bg-fuchsia-500 dark:bg-fuchsia-400',
    badge: 'bg-fuchsia-50 text-fuchsia-700 ring-fuchsia-200 dark:bg-fuchsia-950/50 dark:text-fuchsia-400 dark:ring-fuchsia-800',
    chip: 'bg-fuchsia-100 text-fuchsia-700 dark:bg-fuchsia-900/60 dark:text-fuchsia-300',
    text: 'text-fuchsia-600 dark:text-fuchsia-400',
    tile: 'bg-fuchsia-50 dark:bg-fuchsia-950/40',
    button: 'bg-fuchsia-600 text-white hover:bg-fuchsia-700',
    buttonQuiet: 'text-fuchsia-600 dark:text-fuchsia-400 hover:bg-fuchsia-50 dark:hover:bg-fuchsia-950',
  },
}

/** Solid button used for moving a candidate into a `rejected`-category stage. */
export const REJECT_BUTTON_CLASSES = 'bg-danger-600 text-white hover:bg-danger-700'
export const REJECT_BUTTON_QUIET_CLASSES = 'text-danger-600 dark:text-danger-400 hover:bg-danger-50 dark:hover:bg-danger-950'
/** Outline button used for moving a candidate back to the inbox. */
export const REOPEN_BUTTON_CLASSES = 'border border-surface-300 dark:border-surface-700 text-surface-600 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-800'

export function isStageColor(value: string): value is StageColor {
  return (STAGE_COLORS as readonly string[]).includes(value)
}

// ─── Shape ─────────────────────────────────────────────────────────

export interface PipelineStage {
  id: string
  /** Stable identifier stored on applications. Immutable once created. */
  key: string
  /** Display label, editable. */
  name: string
  category: StageCategory
  color: StageColor
  displayOrder: number
  /** Fixed stage (`new` / `hired` / `rejected`): cannot be deleted or re-categorised. */
  isSystem: boolean
  /** Null for a stage of the organization's shared pipeline; the owning job's id otherwise. */
  jobId: string | null
}

/** The minimum a caller needs to render a stage: enough for fallbacks. */
export type StageLike = Pick<PipelineStage, 'key' | 'name' | 'category' | 'color'>

// ─── Defaults ──────────────────────────────────────────────────────
// Mirrors the six statuses every organization had before stages became
// configurable, so existing pipelines look identical after the migration.

export type DefaultStageSeed = Omit<PipelineStage, 'id' | 'jobId'>

export const DEFAULT_PIPELINE_STAGES: readonly DefaultStageSeed[] = [
  { key: 'new', name: 'New', category: 'new', color: 'blue', displayOrder: 0, isSystem: true },
  { key: 'screening', name: 'Screening', category: 'in_progress', color: 'violet', displayOrder: 1, isSystem: false },
  { key: 'interview', name: 'Interview', category: 'in_progress', color: 'amber', displayOrder: 2, isSystem: false },
  { key: 'offer', name: 'Offer', category: 'in_progress', color: 'teal', displayOrder: 3, isSystem: false },
  { key: 'hired', name: 'Hired', category: 'hired', color: 'green', displayOrder: 4, isSystem: true },
  { key: 'rejected', name: 'Rejected', category: 'rejected', color: 'gray', displayOrder: 5, isSystem: true },
]

/**
 * Stage that scheduling an interview moves a candidate into, when it exists
 * and the candidate is earlier in the pipeline. Deleting the stage simply
 * disables the automation; nothing else depends on this key.
 *
 * A job's own pipeline starts as a copy of the organization's, and copied
 * stages get their key from the original's key with a numeric suffix
 * (`interview` → `interview-2`), so the copy keeps this automation. See
 * {@link findInterviewStage}.
 */
export const INTERVIEW_STAGE_KEY = 'interview'

/** `interview`, or a copy of it in a job's own pipeline (`interview-2`, …). */
export function isInterviewStageKey(key: string): boolean {
  return key === INTERVIEW_STAGE_KEY || new RegExp(`^${INTERVIEW_STAGE_KEY}-\\d+$`).test(key)
}

/**
 * The stage interview scheduling advances candidates into, for the given
 * (effective) stage list. The exact key wins; otherwise the first copy. Null
 * when the pipeline has no such stage, which simply disables the automation.
 */
export function findInterviewStage<T extends Pick<PipelineStage, 'key'>>(stages: readonly T[]): T | null {
  return stages.find(stage => stage.key === INTERVIEW_STAGE_KEY)
    ?? stages.find(stage => isInterviewStageKey(stage.key))
    ?? null
}

// ─── Limits ────────────────────────────────────────────────────────

export const STAGE_NAME_MAX_LENGTH = 40
export const STAGE_KEY_MAX_LENGTH = 48
/** Cap per pipeline: the organization's shared one, and each job's own one. */
export const MAX_STAGES_PER_ORG = 30
/** `^[a-z0-9]` then lowercase letters, digits or hyphens. */
export const STAGE_KEY_PATTERN = /^[a-z0-9][a-z0-9-]{0,47}$/

// ─── Pure helpers ──────────────────────────────────────────────────

/** Sort stages for display: inbox → in progress → hired → rejected, then by displayOrder. */
export function sortStages<T extends Pick<PipelineStage, 'category' | 'displayOrder' | 'key'>>(stages: readonly T[]): T[] {
  return [...stages].sort((a, b) => {
    const rank = CATEGORY_RANK[a.category] - CATEGORY_RANK[b.category]
    if (rank !== 0) return rank
    if (a.displayOrder !== b.displayOrder) return a.displayOrder - b.displayOrder
    return a.key.localeCompare(b.key)
  })
}

export function isActiveStage(stage: Pick<PipelineStage, 'category'>): boolean {
  return ACTIVE_STAGE_CATEGORIES.includes(stage.category)
}

/**
 * The stages a job actually uses, in display order.
 *
 * Without its own pipeline a job uses the organization's stages as they are.
 * With one, it uses the organization's system stages (inbox, hired, rejected —
 * always shared) plus its own stages, and none of the organization's custom
 * ones. `jobStages` may contain stages of other jobs; only `jobId`'s are used.
 */
export function effectivePipelineStages<T extends Pick<PipelineStage, 'category' | 'displayOrder' | 'key' | 'isSystem' | 'jobId'>>(
  orgStages: readonly T[],
  jobStages: readonly T[],
  job: { id: string, hasCustomPipeline: boolean } | null | undefined,
): T[] {
  if (!job?.hasCustomPipeline) return sortStages(orgStages.filter(stage => stage.jobId === null))
  return sortStages([
    ...orgStages.filter(stage => stage.jobId === null && stage.isSystem),
    ...jobStages.filter(stage => stage.jobId === job.id),
  ])
}

/**
 * Build a stage key from a display name: lowercase ASCII slug, diacritics
 * stripped, non-alphanumerics collapsed to single hyphens. Falls back to
 * `stage` when nothing usable is left (e.g. a name written entirely in a
 * non-Latin script) so the caller can still suffix it into uniqueness.
 */
export function slugifyStageKey(name: string): string {
  const slug = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, STAGE_KEY_MAX_LENGTH)
    .replace(/-+$/g, '')
  return slug || 'stage'
}

/**
 * Pick a stage key derived from `name` that no existing stage uses. Appends
 * `-2`, `-3`, … on collision. System keys are always considered taken, so a
 * custom stage called "New" gets `new-2` rather than colliding with the inbox.
 */
export function uniqueStageKey(name: string, existingKeys: Iterable<string>): string {
  const taken = new Set<string>([...SYSTEM_STAGE_KEYS, ...existingKeys])
  const base = slugifyStageKey(name)
  if (!taken.has(base)) return base
  for (let n = 2; n < 1000; n++) {
    const suffix = `-${n}`
    const candidate = `${base.slice(0, STAGE_KEY_MAX_LENGTH - suffix.length).replace(/-+$/g, '')}${suffix}`
    if (!taken.has(candidate)) return candidate
  }
  // 999 stages with the same name is far beyond MAX_STAGES_PER_ORG; unreachable.
  throw new Error('Could not derive a unique stage key')
}

/** Human-readable fallback for a key whose stage no longer exists ("phone-screen" → "Phone screen"). */
export function humanizeStageKey(key: string): string {
  const words = key.replace(/[-_]+/g, ' ').trim()
  if (!words) return key
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/**
 * Resolve a stage for rendering. Unknown keys (a stage deleted after an audit
 * entry referenced it, or a stale client) get a neutral grey placeholder rather
 * than crashing a template.
 */
export function resolveStage(stages: readonly StageLike[], key: string, fallbackName?: string | null): StageLike {
  const found = stages.find(s => s.key === key)
  if (found) return found
  return {
    key,
    name: fallbackName?.trim() || humanizeStageKey(key),
    category: 'in_progress',
    color: 'gray',
  }
}

export function stageClasses(stage: Pick<StageLike, 'color'>): StageColorClasses {
  return STAGE_COLOR_CLASSES[stage.color] ?? STAGE_COLOR_CLASSES.gray
}

/** Solid "move here" button classes, with reject/re-open treated specially. */
export function stageButtonClasses(stage: StageLike): string {
  if (stage.category === 'rejected') return REJECT_BUTTON_CLASSES
  if (stage.category === 'new') return REOPEN_BUTTON_CLASSES
  return stageClasses(stage).button
}

/** Quiet text-button variant of {@link stageButtonClasses}. */
export function stageButtonQuietClasses(stage: StageLike): string {
  if (stage.category === 'rejected') return REJECT_BUTTON_QUIET_CLASSES
  return stageClasses(stage).buttonQuiet
}

/**
 * Label for the "move to" action. The inbox reads "Re-open" because moving a
 * decided candidate back is what that button does; every other stage uses its name.
 */
export function stageActionLabel(stage: StageLike): string {
  return stage.category === 'new' ? 'Re-open' : stage.name
}

/** Sum counts for the stages matching `predicate`; missing keys count as zero. */
export function sumStageCounts(
  counts: Readonly<Record<string, number>> | null | undefined,
  stages: readonly Pick<PipelineStage, 'key' | 'category'>[],
  predicate: (stage: Pick<PipelineStage, 'key' | 'category'>) => boolean = () => true,
): number {
  if (!counts) return 0
  let total = 0
  for (const stage of stages) {
    if (predicate(stage)) total += counts[stage.key] ?? 0
  }
  return total
}

/** A zero-filled counts object with one entry per stage, merged with `counts`. */
export function zeroFilledStageCounts(
  stages: readonly Pick<PipelineStage, 'key'>[],
  counts?: Readonly<Record<string, number>> | null,
): Record<string, number> {
  const result: Record<string, number> = {}
  for (const stage of stages) result[stage.key] = 0
  if (counts) {
    for (const [key, value] of Object.entries(counts)) result[key] = Number(value) || 0
  }
  return result
}

// ─── Invariant checks (shared by server validation and the settings UI) ────

export interface StageInvariantViolation {
  code: 'system_stage_delete' | 'system_stage_category' | 'reserved_category' | 'too_many_stages' | 'duplicate_name'
  message: string
}

/** Why a stage may not be deleted, or null when deletion is allowed. */
export function stageDeletionViolation(stage: Pick<PipelineStage, 'isSystem' | 'name'>): StageInvariantViolation | null {
  if (stage.isSystem) {
    return { code: 'system_stage_delete', message: `"${stage.name}" is a built-in stage and cannot be deleted.` }
  }
  return null
}

/** Why a category change may not be applied, or null when allowed. */
export function stageCategoryViolation(
  stage: Pick<PipelineStage, 'isSystem' | 'category' | 'name'>,
  nextCategory: StageCategory,
): StageInvariantViolation | null {
  if (nextCategory === stage.category) return null
  if (stage.isSystem) {
    return { code: 'system_stage_category', message: `"${stage.name}" is a built-in stage; its type cannot change.` }
  }
  if (nextCategory === 'new') {
    return { code: 'reserved_category', message: 'Only the built-in inbox stage can be of type "Inbox".' }
  }
  return null
}

/** Why another stage may not be added, or null when allowed. */
export function stageCreationViolation(
  existing: readonly Pick<PipelineStage, 'name'>[],
  name: string,
): StageInvariantViolation | null {
  if (existing.length >= MAX_STAGES_PER_ORG) {
    return { code: 'too_many_stages', message: `A pipeline can have at most ${MAX_STAGES_PER_ORG} stages.` }
  }
  const normalized = name.trim().toLowerCase()
  if (existing.some(s => s.name.trim().toLowerCase() === normalized)) {
    return { code: 'duplicate_name', message: `A stage called "${name.trim()}" already exists.` }
  }
  return null
}
