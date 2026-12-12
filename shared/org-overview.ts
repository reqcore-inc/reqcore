/**
 * ─────────────────────────────────────────────
 * Organization overview — what a role may do, in a shape the UI can draw
 * ─────────────────────────────────────────────
 *
 * `shared/permissions.ts` is the source of truth for what each org role may
 * do. This file only reads it back out: which resources to show, in what
 * order, and which actions a member's role(s) allow on each. Nothing here is
 * an access check — the server enforces through requirePermission().
 */

import { isOrgRole, roles, statements, type OrgRole } from './permissions'

/** Better Auth internals that mean nothing to a person reading their access. */
const HIDDEN_RESOURCES = new Set(['team', 'ac'])

export type PermissionResource = Exclude<keyof typeof statements, 'team' | 'ac'>

/** The resources shown in the permission matrix, in declaration order. */
export const PERMISSION_RESOURCES = (Object.keys(statements) as Array<keyof typeof statements>)
  .filter((key): key is PermissionResource => !HIDDEN_RESOURCES.has(key))

/** Every action any resource declares, in a stable display order. */
export const PERMISSION_ACTIONS = ['create', 'read', 'update', 'delete', 'cancel'] as const
export type PermissionAction = (typeof PERMISSION_ACTIONS)[number]

/**
 * Better Auth stores a member's role as a comma-separated string; split it and
 * drop anything that is not a role we define. Unknown strings fall back to
 * `member`, matching how the UI labels an unrecognised role.
 */
export function heldOrgRoles(roleString: string | null | undefined): OrgRole[] {
  const held = (roleString ?? '')
    .split(',')
    .map(r => r.trim())
    .filter(isOrgRole)
  const unique = [...new Set(held)]
  return unique.length ? unique : ['member']
}

/** The widest role held, for a single badge: owner > admin > member > hiringManager > interviewer. */
const ROLE_RANK: Record<OrgRole, number> = { owner: 0, admin: 1, member: 2, hiringManager: 3, interviewer: 4 }

export function primaryOrgRole(roleString: string | null | undefined): OrgRole {
  return heldOrgRoles(roleString).sort((a, b) => ROLE_RANK[a] - ROLE_RANK[b])[0] ?? 'member'
}

function statementsOf(role: OrgRole): Record<string, readonly string[]> {
  return roles[role].statements as Record<string, readonly string[]>
}

/** Actions `role` may take on `resource`; empty when the role never touches it. */
export function roleActions(role: OrgRole, resource: PermissionResource): readonly string[] {
  return statementsOf(role)[resource] ?? []
}

/** Union of the actions of every role held — the additive rule, as on the server. */
export function allowedActions(held: readonly OrgRole[], resource: PermissionResource): Set<string> {
  const out = new Set<string>()
  for (const role of held) {
    for (const action of roleActions(role, resource)) out.add(action)
  }
  return out
}

export interface PermissionMatrixRow {
  resource: PermissionResource
  /** Every action the resource declares, whether or not it is allowed. */
  actions: Array<{ action: string, allowed: boolean }>
  /** True when the role may do at least one thing on the resource. */
  any: boolean
  /** True when the role may do everything the resource declares. */
  all: boolean
}

/** One row per resource for the roles held, in display order. */
export function permissionMatrix(held: readonly OrgRole[]): PermissionMatrixRow[] {
  return PERMISSION_RESOURCES.map((resource) => {
    const allowed = allowedActions(held, resource)
    const declared = statements[resource] as readonly string[]
    const actions = declared.map(action => ({ action, allowed: allowed.has(action) }))
    return {
      resource,
      actions,
      any: actions.some(a => a.allowed),
      all: actions.length > 0 && actions.every(a => a.allowed),
    }
  })
}

/** Whether the roles held satisfy every action requested — same semantics as requirePermission(). */
export function rolesAllow(
  held: readonly OrgRole[],
  request: Partial<Record<PermissionResource, readonly string[]>>,
): boolean {
  for (const [resource, actions] of Object.entries(request) as Array<[PermissionResource, readonly string[]]>) {
    const allowed = allowedActions(held, resource)
    if (!actions.every(action => allowed.has(action))) return false
  }
  return true
}
