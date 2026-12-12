import { describe, expect, it } from 'vitest'
import { DEPARTMENT_NAME_MAX_LENGTH } from '~~/shared/access'
import { departmentComboboxRows, toDepartmentOptions } from '~/utils/departmentCombobox'

/**
 * The job form's department field creates departments as you type. The rows
 * it shows — and which one Enter picks — decide whether a recruiter ends up
 * with "Sales" or a second "sales" next to it.
 */

const tree = toDepartmentOptions([
  { id: 'eng', name: 'Engineering', parentId: null },
  { id: 'platform', name: 'Platform', parentId: 'eng' },
  { id: 'sales', name: 'Sales', parentId: null },
  { id: 'presales', name: 'Pre-sales', parentId: 'sales' },
  { id: 'okonomi', name: 'Økonomi', parentId: null },
])

describe('toDepartmentOptions', () => {
  it('derives depth and the ancestor trail from the path-ordered list', () => {
    expect(tree.map(o => [o.name, o.depth, o.ancestors])).toEqual([
      ['Engineering', 0, []],
      ['Platform', 1, ['Engineering']],
      ['Sales', 0, []],
      ['Pre-sales', 1, ['Sales']],
      ['Økonomi', 0, []],
    ])
  })

  it('treats a row whose parent is missing as top level', () => {
    const [orphan] = toDepartmentOptions([{ id: 'x', name: 'Orphan', parentId: 'gone' }])
    expect(orphan).toMatchObject({ depth: 0, ancestors: [] })
  })
})

describe('departmentComboboxRows', () => {
  it('shows the whole tree with the picked department highlighted while nothing is typed', () => {
    const rows = departmentComboboxRows({ options: tree, query: '  ', canCreate: true, selectedId: 'sales' })
    expect(rows.matches).toHaveLength(5)
    expect(rows.createName).toBeNull()
    expect(rows.matches[rows.activeIndex]?.id).toBe('sales')
  })

  it('offers to create a name that matches nothing', () => {
    const rows = departmentComboboxRows({ options: tree, query: ' Marketing ', canCreate: true })
    expect(rows.matches).toEqual([])
    expect(rows.createName).toBe('Marketing')
    expect(rows.activeIndex).toBe(0)
  })

  it('never offers to create a name that already exists, whatever the case or accents', () => {
    for (const query of ['sales', 'SALES', 'okonomi', 'Økonomi']) {
      const rows = departmentComboboxRows({ options: tree, query, canCreate: true })
      expect(rows.createName, query).toBeNull()
      expect(rows.matches[rows.activeIndex]?.name.toLowerCase(), query).toBe(query.toLowerCase() === 'sales' ? 'sales' : 'økonomi')
    }
  })

  it('highlights the exact match even when a broader match sorts first', () => {
    // "Pre-sales" and "Sales" both match "sales"; the exact one wins the highlight.
    const rows = departmentComboboxRows({ options: tree, query: 'sales', canCreate: true })
    expect(rows.matches.map(o => o.id)).toEqual(['sales', 'presales'])
    expect(rows.matches[rows.activeIndex]?.id).toBe('sales')
  })

  it('keeps the create row below partial matches and highlights the first match', () => {
    const rows = departmentComboboxRows({ options: tree, query: 'Sal', canCreate: true })
    expect(rows.matches.map(o => o.id)).toEqual(['sales', 'presales'])
    expect(rows.createName).toBe('Sal')
    expect(rows.activeIndex).toBe(0)
  })

  it('ranks prefix matches above substring matches', () => {
    const rows = departmentComboboxRows({ options: tree, query: 'Plat', canCreate: false })
    expect(rows.matches.map(o => o.id)).toEqual(['platform'])
  })

  it('offers nothing to create without the permission or the plan', () => {
    const rows = departmentComboboxRows({ options: tree, query: 'Marketing', canCreate: false })
    expect(rows.createName).toBeNull()
    expect(rows.activeIndex).toBe(-1)
  })

  it('does not offer a name the server would reject as too long', () => {
    const query = 'x'.repeat(DEPARTMENT_NAME_MAX_LENGTH + 1)
    expect(departmentComboboxRows({ options: tree, query, canCreate: true }).createName).toBeNull()
    expect(departmentComboboxRows({ options: tree, query: query.slice(1), canCreate: true }).createName).toHaveLength(DEPARTMENT_NAME_MAX_LENGTH)
  })
})
