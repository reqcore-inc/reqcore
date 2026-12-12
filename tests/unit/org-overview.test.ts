import { describe, expect, it } from 'vitest'
import {
  PERMISSION_RESOURCES,
  allowedActions,
  heldOrgRoles,
  permissionMatrix,
  primaryOrgRole,
  rolesAllow,
} from '../../shared/org-overview'
import { buildOrgChart, findOrgChartNode } from '../../shared/org-chart'
import { ORG_ROLES, roles, statements } from '../../shared/permissions'

describe('heldOrgRoles', () => {
  it('splits the comma-separated role string Better Auth stores', () => {
    expect(heldOrgRoles('admin,interviewer')).toEqual(['admin', 'interviewer'])
  })

  it('drops unknown roles and falls back to member when nothing is left', () => {
    expect(heldOrgRoles('admin, ghost')).toEqual(['admin'])
    expect(heldOrgRoles('ghost')).toEqual(['member'])
    expect(heldOrgRoles(null)).toEqual(['member'])
  })

  it('de-duplicates', () => {
    expect(heldOrgRoles('member,member')).toEqual(['member'])
  })
})

describe('primaryOrgRole', () => {
  it('picks the widest role for the badge', () => {
    expect(primaryOrgRole('interviewer,admin')).toBe('admin')
    expect(primaryOrgRole('hiringManager,member')).toBe('member')
    expect(primaryOrgRole('owner')).toBe('owner')
  })
})

describe('permission matrix', () => {
  it('lists every declared resource except Better Auth internals', () => {
    expect(PERMISSION_RESOURCES).not.toContain('team')
    expect(PERMISSION_RESOURCES).not.toContain('ac')
    for (const resource of Object.keys(statements)) {
      if (resource === 'team' || resource === 'ac') continue
      expect(PERMISSION_RESOURCES).toContain(resource)
    }
  })

  it('mirrors the role registry exactly, for every role', () => {
    for (const role of ORG_ROLES) {
      const declared = roles[role].statements as Record<string, readonly string[]>
      for (const row of permissionMatrix([role])) {
        const expected = new Set(declared[row.resource] ?? [])
        for (const { action, allowed } of row.actions) {
          expect(allowed, `${role} ${row.resource}:${action}`).toBe(expected.has(action))
        }
      }
    }
  })

  it('owners may do everything on every resource', () => {
    expect(permissionMatrix(['owner']).every(row => row.all)).toBe(true)
  })

  it('interviewers never touch billing or the pipeline shape', () => {
    const rows = permissionMatrix(['interviewer'])
    expect(rows.find(r => r.resource === 'invitation')?.any).toBe(false)
    expect(rows.find(r => r.resource === 'pipelineStage')?.actions).toEqual([
      { action: 'create', allowed: false },
      { action: 'read', allowed: true },
      { action: 'update', allowed: false },
      { action: 'delete', allowed: false },
    ])
  })

  it('a member holding two roles gets the union', () => {
    const union = allowedActions(['hiringManager', 'interviewer'], 'job')
    expect([...union].sort()).toEqual(['read', 'update'])
  })
})

describe('rolesAllow', () => {
  it('requires every requested action, like requirePermission()', () => {
    expect(rolesAllow(['admin'], { member: ['create'] })).toBe(true)
    expect(rolesAllow(['member'], { member: ['create'] })).toBe(false)
    expect(rolesAllow(['member'], { candidate: ['create', 'delete'] })).toBe(false)
    expect(rolesAllow(['member'], { candidate: ['create', 'update'] })).toBe(true)
  })

  it('an empty request is always allowed', () => {
    expect(rolesAllow(['interviewer'], {})).toBe(true)
  })
})

describe('buildOrgChart', () => {
  const labels = { member: 'Recruiters', hiringManager: 'Hiring managers', interviewer: 'Interviewers' }
  const members = [
    { userId: 'u-owner', role: 'owner', name: 'Olga Owner', email: 'olga@x.test', image: null, title: 'CEO' },
    { userId: 'u-admin', role: 'admin', name: 'Adam Admin', email: 'adam@x.test', image: null, title: null },
    { userId: 'u-rec', role: 'member', name: 'Rita Recruiter', email: 'rita@x.test', image: null, title: null },
    { userId: 'u-hm', role: 'hiringManager', name: 'Hans Manager', email: 'hans@x.test', image: null, title: 'Head of Eng' },
    { userId: 'u-int', role: 'interviewer', name: 'Ida Interviewer', email: 'ida@x.test', image: null, title: null },
  ]

  it('with no departments, everyone outside leadership is grouped by role under the org', () => {
    const root = buildOrgChart({ org: { id: 'o', name: 'Acme' }, members, departments: [], departmentMembers: [] }, labels)
    expect(root.kind).toBe('org')
    expect(root.people.map(p => p.userId)).toEqual(['u-owner', 'u-admin'])
    expect(root.children.map(c => [c.name, c.people.map(p => p.userId)])).toEqual([
      ['Recruiters', ['u-rec']],
      ['Hiring managers', ['u-hm']],
      ['Interviewers', ['u-int']],
    ])
  })

  it('nests departments and takes placed people out of the role groups', () => {
    const departments = [
      { id: 'eng', name: 'Engineering', parentId: null, path: '/eng/', jobCount: 3, openJobCount: 2 },
      { id: 'web', name: 'Web', parentId: 'eng', path: '/eng/web/', jobCount: 1, openJobCount: 1 },
    ]
    const departmentMembers = [
      { departmentId: 'eng', userId: 'u-hm', role: 'head' as const, name: 'Hans Manager', email: 'hans@x.test', image: null, pending: false },
      { departmentId: 'web', userId: 'u-rec', role: 'recruiter' as const, name: 'Rita Recruiter', email: 'rita@x.test', image: null, pending: false },
      { departmentId: 'web', userId: null, role: 'viewer' as const, name: null, email: 'new@x.test', image: null, pending: true },
    ]
    const root = buildOrgChart({ org: { id: 'o', name: 'Acme' }, members, departments, departmentMembers }, labels)

    const eng = root.children.find(c => c.id === 'eng')!
    expect(eng.depth).toBe(1)
    expect(eng.heads.map(h => h.userId)).toEqual(['u-hm'])
    expect(eng.people[0]?.title).toBe('Head of Eng')
    expect(eng.children.map(c => c.id)).toEqual(['web'])
    expect(eng.children[0]?.depth).toBe(2)

    const web = eng.children[0]!
    expect(web.people.map(p => [p.key, p.pending])).toEqual([['u-rec', false], ['invite:new@x.test', true]])

    // Only the interviewer is still unplaced.
    expect(root.children.filter(c => c.kind === 'group').map(c => c.name)).toEqual(['Interviewers'])
    expect(root.openJobCount).toBe(3)
  })

  it('a department whose parent is missing lands under the root', () => {
    const departments = [{ id: 'lost', name: 'Lost', parentId: 'gone', path: '/gone/lost/', jobCount: 0, openJobCount: 0 }]
    const root = buildOrgChart({ org: { id: 'o', name: 'Acme' }, members: [], departments, departmentMembers: [] }, labels)
    expect(root.children.map(c => c.id)).toEqual(['lost'])
  })

  it('findOrgChartNode walks the whole tree', () => {
    const departments = [
      { id: 'a', name: 'A', parentId: null, path: '/a/', jobCount: 0, openJobCount: 0 },
      { id: 'b', name: 'B', parentId: 'a', path: '/a/b/', jobCount: 0, openJobCount: 0 },
    ]
    const root = buildOrgChart({ org: { id: 'o', name: 'Acme' }, members: [], departments, departmentMembers: [] }, labels)
    expect(findOrgChartNode(root, 'b')?.name).toBe('B')
    expect(findOrgChartNode(root, null)).toBeNull()
  })
})
