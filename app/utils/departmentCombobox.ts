/**
 * The pure half of DepartmentCombobox: turning the org tree into rows and a
 * typed query into what the list should show, so the behaviour is testable
 * without mounting the component.
 *
 * Matching folds accents and case, so "okonomi" finds "Økonomi". An exact
 * (folded) match on an existing name never offers a create row — the server
 * would refuse the duplicate anyway, and the row a person meant is right there.
 */
import { DEPARTMENT_NAME_MAX_LENGTH } from '~~/shared/access'

export interface DepartmentOption {
  id: string
  name: string
  /** 0 for a top-level department. */
  depth: number
  /** Names of the ancestors, top-level first, for the flat filtered view. */
  ancestors: string[]
}

export interface DepartmentComboboxRows {
  /** Existing departments the query matches, best match first; the whole tree when the query is empty. */
  matches: DepartmentOption[]
  /** The trimmed name the create row offers, or null when no create row should be shown. */
  createName: string | null
  /** Row to highlight first: an index into `matches`, `matches.length` for the create row, -1 for nothing. */
  activeIndex: number
}

/** Letters NFD leaves alone because they are not accented forms of another letter. */
const PLAIN_LETTER: Record<string, string> = { æ: 'ae', ø: 'o', œ: 'oe', ß: 'ss', ð: 'd', þ: 'th', ł: 'l', đ: 'd' }

export function foldDepartmentName(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[æøœßðþłđ]/g, letter => PLAIN_LETTER[letter] ?? letter)
    .trim()
}

/**
 * Flatten the path-ordered list from /api/departments into picker options.
 * The list arrives parents-first, so every ancestor is seen before its
 * children; a row whose parent is missing is treated as top level.
 */
export function toDepartmentOptions(
  departments: ReadonlyArray<{ id: string, name: string, parentId: string | null }>,
): DepartmentOption[] {
  const byId = new Map<string, DepartmentOption>()
  const options: DepartmentOption[] = []
  for (const row of departments) {
    const parent = row.parentId ? byId.get(row.parentId) : undefined
    const option: DepartmentOption = {
      id: row.id,
      name: row.name,
      depth: parent ? parent.depth + 1 : 0,
      ancestors: parent ? [...parent.ancestors, parent.name] : [],
    }
    byId.set(row.id, option)
    options.push(option)
  }
  return options
}

/** Lower is better; -1 does not match. Prefix beats word-start beats substring. */
function matchRank(option: DepartmentOption, folded: string): number {
  const name = foldDepartmentName(option.name)
  if (name.startsWith(folded)) return 0
  if (name.split(/[\s\-/&(,]+/).some(word => word.startsWith(folded))) return 1
  return name.includes(folded) ? 2 : -1
}

export function departmentComboboxRows(input: {
  options: ReadonlyArray<DepartmentOption>
  query: string
  canCreate: boolean
  /** The department currently picked, highlighted first while the query is empty. */
  selectedId?: string | null
}): DepartmentComboboxRows {
  const trimmed = input.query.trim()
  const folded = foldDepartmentName(trimmed)

  if (!folded) {
    const matches = [...input.options]
    const selected = input.selectedId ? matches.findIndex(o => o.id === input.selectedId) : -1
    return {
      matches,
      createName: null,
      activeIndex: selected >= 0 ? selected : (matches.length ? 0 : -1),
    }
  }

  const matches = input.options
    .map((option, order) => ({ option, order, rank: matchRank(option, folded) }))
    .filter(entry => entry.rank >= 0)
    .sort((a, b) => a.rank - b.rank || a.order - b.order)
    .map(entry => entry.option)

  const exact = matches.findIndex(o => foldDepartmentName(o.name) === folded)
  const createName = input.canCreate && exact === -1 && trimmed.length <= DEPARTMENT_NAME_MAX_LENGTH
    ? trimmed
    : null

  let activeIndex = -1
  if (exact >= 0) activeIndex = exact
  else if (matches.length) activeIndex = 0
  else if (createName) activeIndex = 0

  return { matches, createName, activeIndex }
}
