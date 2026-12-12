import { describe, expect, it } from 'vitest'
import {
  actionsForRoles,
  canBrowseTalentBank,
  departmentPath,
  isOrgWide,
  isWithinPath,
  orgWideActions,
  JOB_ACTIONS,
  JOB_ROLE_ACTIONS,
} from '../../shared/access'
import { ASSIGNABLE_ORG_ROLES, ORG_ROLES, isAssignableOrgRole, roles } from '../../shared/permissions'

describe('org-wide reach', () => {
  it('owners and admins see everything whatever the setting says', () => {
    expect(isOrgWide('owner', 'assigned')).toBe(true)
    expect(isOrgWide('admin', 'assigned')).toBe(true)
  })

  it('recruiters follow the org setting', () => {
    expect(isOrgWide('member', 'everyone')).toBe(true)
    expect(isOrgWide('member', 'assigned')).toBe(false)
  })

  it('hiring managers and interviewers are always scoped', () => {
    expect(isOrgWide('hiringManager', 'everyone')).toBe(false)
    expect(isOrgWide('interviewer', 'everyone')).toBe(false)
  })

  it('a comma-separated role list takes the widest role', () => {
    expect(isOrgWide('interviewer,admin', 'assigned')).toBe(true)
  })

  it('org-wide admins hold every job action, org-wide recruiters do not approve', () => {
    expect(orgWideActions('admin')).toEqual(new Set(JOB_ACTIONS))
    expect(orgWideActions('member').has('approve')).toBe(false)
    expect(orgWideActions('member').has('manage')).toBe(true)
  })
})

describe('job-level roles', () => {
  it('every role can view', () => {
    for (const actions of Object.values(JOB_ROLE_ACTIONS)) expect(actions).toContain('view')
  })

  it('only heads approve; viewers only view', () => {
    expect(JOB_ROLE_ACTIONS.head).toEqual(['view', 'approve'])
    expect(JOB_ROLE_ACTIONS.viewer).toEqual(['view'])
  })

  it('interviewers evaluate but never decide or schedule', () => {
    const a = actionsForRoles(['interviewer'])
    expect(a.has('evaluate')).toBe(true)
    expect(a.has('decide')).toBe(false)
    expect(a.has('schedule')).toBe(false)
  })

  it('actions are the union of every role held', () => {
    const a = actionsForRoles(['viewer', 'coordinator', 'head'])
    expect([...a].sort()).toEqual(['approve', 'schedule', 'view'])
  })

  it('no roles means no actions', () => {
    expect(actionsForRoles([]).size).toBe(0)
  })
})

describe('talent bank', () => {
  it('org-wide members browse', () => {
    expect(canBrowseTalentBank({ orgWide: true, orgRole: 'member', departmentRoles: [], jobRoles: [] })).toBe(true)
  })

  it('a scoped recruiter with a recruiter grant browses', () => {
    expect(canBrowseTalentBank({ orgWide: false, orgRole: 'member', departmentRoles: ['recruiter'], jobRoles: [] })).toBe(true)
    expect(canBrowseTalentBank({ orgWide: false, orgRole: 'member', departmentRoles: [], jobRoles: ['recruiter'] })).toBe(true)
  })

  it('hiring managers and interviewers never browse, whatever they are granted', () => {
    expect(canBrowseTalentBank({ orgWide: false, orgRole: 'hiringManager', departmentRoles: ['recruiter'], jobRoles: ['recruiter'] })).toBe(false)
    expect(canBrowseTalentBank({ orgWide: false, orgRole: 'interviewer', departmentRoles: [], jobRoles: ['interviewer'] })).toBe(false)
  })

  it('a scoped recruiter with only viewer/hiring-manager grants does not browse', () => {
    expect(canBrowseTalentBank({ orgWide: false, orgRole: 'member', departmentRoles: ['viewer'], jobRoles: ['hiring_manager'] })).toBe(false)
  })
})

describe('department paths', () => {
  it('builds and nests paths by id', () => {
    const root = departmentPath(null, 'a')
    const child = departmentPath(root, 'b')
    expect(root).toBe('/a/')
    expect(child).toBe('/a/b/')
    expect(isWithinPath(child, root)).toBe(true)
    expect(isWithinPath(root, child)).toBe(false)
    expect(isWithinPath(root, root)).toBe(true)
  })

  it('a sibling with a shared id prefix is not an ancestor', () => {
    expect(isWithinPath('/ab/', '/a/')).toBe(false)
  })
})

describe('org roles', () => {
  it('registers five roles and never lets a link hand out owner', () => {
    expect(ORG_ROLES.sort()).toEqual(['admin', 'hiringManager', 'interviewer', 'member', 'owner'])
    expect(ASSIGNABLE_ORG_ROLES).not.toContain('owner')
    expect(isAssignableOrgRole('owner')).toBe(false)
    expect(isAssignableOrgRole('hiringManager')).toBe(true)
  })

  it('scoped roles cannot create jobs or delete anything but their own comments', () => {
    for (const key of ['hiringManager', 'interviewer'] as const) {
      const statements = roles[key].statements as Record<string, readonly string[]>
      expect(statements.job).not.toContain('create')
      for (const [resource, actions] of Object.entries(statements)) {
        // Comment delete is author-scoped in server/api/comments/[id].delete.ts.
        if (resource === 'comment') continue
        expect(actions, `${key} may delete ${resource}`).not.toContain('delete')
      }
    }
  })

  it('every role can read departments', () => {
    for (const key of ORG_ROLES) {
      const statements = roles[key].statements as Record<string, readonly string[]>
      expect(statements.department).toContain('read')
    }
  })

  it('recruiters add departments from the job form but do not reshape the tree', () => {
    const recruiter = roles.member.statements as Record<string, readonly string[]>
    expect(recruiter.department).toContain('create')
    expect(recruiter.department).not.toContain('update')
    expect(recruiter.department).not.toContain('delete')
    for (const key of ['hiringManager', 'interviewer'] as const) {
      const statements = roles[key].statements as Record<string, readonly string[]>
      expect(statements.department, `${key} may create departments`).toEqual(['read'])
    }
  })
})
