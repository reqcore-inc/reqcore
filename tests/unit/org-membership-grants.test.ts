import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { inThisEdition } from '../edition'

const ROOT = resolve(__dirname, '../..')
const read = (rel: string) => readFileSync(resolve(ROOT, rel), 'utf8')

/**
 * Losing a membership has to take the row-level grants with it.
 *
 * `department_member` and `job_member` cascade on `user` and `organization`
 * delete but not on member removal, and buildAccessContext() reads them by
 * (user_id, organization_id) alone — so a surviving row silently restores a
 * removed person's old read access the moment they are re-invited, under
 * whatever narrower org role they are re-added with.
 */
describe('grants are revoked when a membership ends', () => {
  const authUtil = read('server/utils/auth.ts')
  const authRoute = read('server/api/auth/[...all].ts')
  const grants = read('server/utils/grants.ts')

  it('clears both grant tables for the person leaving the org', () => {
    expect(grants).toContain('export async function revokeOrganizationGrants')
    const body = grants.slice(grants.indexOf('export async function revokeOrganizationGrants'))
    expect(body).toContain('tx.delete(jobMember)')
    expect(body).toContain('tx.delete(departmentMember)')
  })

  it('runs on admin removal through the Better Auth hook', () => {
    expect(authUtil).toContain('afterRemoveMember')
    const hook = authUtil.slice(authUtil.indexOf('afterRemoveMember'))
    expect(hook).toContain('revokeOrganizationGrants')
  })

  it('runs on self-service leave, which fires no Better Auth hook', () => {
    expect(authRoute).toContain("authPath !== '/organization/leave'")
    expect(authRoute).toContain('revokeOrganizationGrants')
    expect(authRoute).toContain('await revokeGrantsAfterLeave(response, authPath, event.method, session)')
  })

  it('ships a one-off cleanup for rows orphaned before the hook existed', () => {
    const migration = read('server/database/migrations/0103_orphan_grant_cleanup.sql')
    expect(migration).toContain('DELETE FROM "department_member"')
    expect(migration).toContain('DELETE FROM "job_member"')
    // Pending invitation rows are not orphans — they have no membership yet.
    expect(migration).toContain('"user_id" IS NOT NULL')

    const journal = read('server/database/migrations/meta/_journal.json')
    expect(journal).toContain('0103_orphan_grant_cleanup')
  })
})

/**
 * The grant routes create the org invitation server-side, so they never pass
 * through `/organization/invite-member` where the email-verification gate is
 * applied. resolveGrantee() takes an `inviter` to close that gap.
 */
describe('server-side invitations still require a verified inviter', () => {
  it('passes the inviter from both grant routes', () => {
    for (const route of inThisEdition(['ee/server/api/departments/[id]/members.post.ts', 'server/api/jobs/[id]/members.post.ts'])) {
      expect(read(route), route).toContain('inviter: session.user')
    }
  })

  it('gates the invitation on it inside resolveGrantee', () => {
    const grants = read('server/utils/grants.ts')
    const gate = grants.indexOf('if (input.inviter) assertEmailVerified(input.inviter)')
    expect(gate).toBeGreaterThan(-1)
    expect(gate).toBeLessThan(grants.indexOf('createInvitation'))
  })
})
