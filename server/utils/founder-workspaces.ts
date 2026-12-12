import { and, desc, eq, ilike, inArray, isNull, ne, or, sql, exists } from 'drizzle-orm'
import {
  application,
  invitation,
  job,
  member,
  organization,
  subscription,
  user,
} from '../database/schema'
import type { BillingTier } from '../../shared/billing'
import { activeRoleLimitForTier } from '../../shared/billing'
import {
  entitlementFromSubscriptionRows,
  isExpiredPilotRow,
  PAID_ENTITLEMENT_STATUSES,
} from './billing/plan'

/**
 * Workspace operations behind the founder console (/founder). Callers must have
 * passed requireFounder() — nothing in here checks who is asking.
 */

/** Tiers the console can put a workspace on — the ones still sold. */
export const FOUNDER_PLAN_TIERS = ['free', 'solo', 'team', 'agency'] as const satisfies readonly BillingTier[]
export type FounderPlanTier = typeof FOUNDER_PLAN_TIERS[number]

/** Longest pilot the console will grant in one go; extend it for more. */
export const MAX_PILOT_DAYS = 90

/** The single entitlement row the console owns per workspace. */
export function founderSubscriptionId(orgId: string): string {
  return `founder_${orgId}`
}

export interface FounderWorkspace {
  id: string
  name: string
  slug: string
  createdAt: string
  owners: string[]
  memberCount: number
  /** The signed-in founder's role here, or null when not a member. */
  founderRole: string | null
  tier: BillingTier
  roleLimit: number
  /** Set while (or after) the workspace is on a hand-provisioned pilot. */
  pilotEndsAt: string | null
  pilotExpired: boolean
  /** True when Stripe bills this workspace — the console leaves its plan alone. */
  stripeManaged: boolean
  openRoles: number
  applications: number
  pendingInvitations: { email: string, role: string, expiresAt: string }[]
}

/**
 * Every workspace on the instance, newest first, with what a founder needs to
 * run a demo or a pilot: who owns it, what plan it is on, whether it is used.
 */
export async function listFounderWorkspaces(options: {
  founderUserId: string
  search?: string
  limit?: number
}): Promise<FounderWorkspace[]> {
  const limit = Math.min(Math.max(options.limit ?? 100, 1), 200)
  const search = options.search?.trim()
  const pattern = search ? `%${search.replace(/[\\%_]/g, c => `\\${c}`)}%` : null

  const orgs = await db
    .select({
      id: organization.id,
      name: organization.name,
      slug: organization.slug,
      createdAt: organization.createdAt,
    })
    .from(organization)
    .where(pattern
      ? or(
          ilike(organization.name, pattern),
          ilike(organization.slug, pattern),
          exists(
            db.select({ one: sql`1` })
              .from(member)
              .innerJoin(user, eq(user.id, member.userId))
              .where(and(eq(member.organizationId, organization.id), ilike(user.email, pattern))),
          ),
        )
      : undefined)
    .orderBy(desc(organization.createdAt))
    .limit(limit)

  if (orgs.length === 0) return []
  const orgIds = orgs.map(o => o.id)

  const [members, subs, openRoleRows, applicationRows, invites] = await Promise.all([
    db.select({
      organizationId: member.organizationId,
      userId: member.userId,
      role: member.role,
      email: user.email,
    })
      .from(member)
      .innerJoin(user, eq(user.id, member.userId))
      .where(inArray(member.organizationId, orgIds)),
    db.select({
      referenceId: subscription.referenceId,
      plan: subscription.plan,
      status: subscription.status,
      extraRoleSlots: subscription.extraRoleSlots,
      stripeSubscriptionId: subscription.stripeSubscriptionId,
      trialEnd: subscription.trialEnd,
    })
      .from(subscription)
      .where(inArray(subscription.referenceId, orgIds)),
    db.select({ organizationId: job.organizationId, count: sql<number>`count(*)::int` })
      .from(job)
      .where(and(
        inArray(job.organizationId, orgIds),
        eq(job.status, 'open'),
        eq(job.isTest, false),
        eq(job.kind, 'role'),
      ))
      .groupBy(job.organizationId),
    db.select({ organizationId: application.organizationId, count: sql<number>`count(*)::int` })
      .from(application)
      .where(inArray(application.organizationId, orgIds))
      .groupBy(application.organizationId),
    db.select({
      organizationId: invitation.organizationId,
      email: invitation.email,
      role: invitation.role,
      expiresAt: invitation.expiresAt,
    })
      .from(invitation)
      .where(and(inArray(invitation.organizationId, orgIds), eq(invitation.status, 'pending'))),
  ])

  const now = new Date()
  const openRoles = new Map(openRoleRows.map(r => [r.organizationId, Number(r.count)]))
  const applications = new Map(applicationRows.map(r => [r.organizationId, Number(r.count)]))

  return orgs.map((org) => {
    const orgMembers = members.filter(m => m.organizationId === org.id)
    const orgSubs = subs.filter(s => s.referenceId === org.id)
    const entitlement = entitlementFromSubscriptionRows(orgSubs)
    const pilotRow = orgSubs.find(s => !s.stripeSubscriptionId && s.status === 'trialing' && s.trialEnd)

    return {
      id: org.id,
      name: org.name,
      slug: org.slug,
      createdAt: org.createdAt.toISOString(),
      owners: orgMembers.filter(m => m.role === 'owner').map(m => m.email),
      memberCount: orgMembers.length,
      founderRole: orgMembers.find(m => m.userId === options.founderUserId)?.role ?? null,
      tier: entitlement.tier,
      roleLimit: activeRoleLimitForTier(entitlement.tier, entitlement.extraRoleSlots),
      pilotEndsAt: pilotRow?.trialEnd ? new Date(pilotRow.trialEnd).toISOString() : null,
      pilotExpired: pilotRow ? isExpiredPilotRow(pilotRow, now) : false,
      stripeManaged: orgSubs.some(s => s.stripeSubscriptionId && PAID_ENTITLEMENT_STATUSES.includes(s.status)),
      openRoles: openRoles.get(org.id) ?? 0,
      applications: applications.get(org.id) ?? 0,
      pendingInvitations: invites
        .filter(i => i.organizationId === org.id && i.expiresAt > now)
        .map(i => ({ email: i.email, role: i.role, expiresAt: i.expiresAt.toISOString() })),
    }
  })
}

export class FounderActionError extends Error {
  constructor(message: string, readonly statusCode = 400) {
    super(message)
    this.name = 'FounderActionError'
  }
}

/** Look up one workspace by id, or throw a 404 the route can surface. */
export async function getWorkspaceOrThrow(orgId: string): Promise<{ id: string, name: string, slug: string }> {
  const [org] = await db
    .select({ id: organization.id, name: organization.name, slug: organization.slug })
    .from(organization)
    .where(eq(organization.id, orgId))
    .limit(1)
  if (!org) throw new FounderActionError('Workspace not found', 404)
  return org
}

/**
 * Put a workspace on a tier, optionally as a time-boxed pilot.
 *
 * - `pilotDays` set: a `trialing` row with `trialEnd` — the org falls back to
 *   Free on its own when the date passes (isExpiredPilotRow). `trialing` is
 *   also what lets the customer buy the same plan through Stripe Checkout
 *   later: the Stripe plugin refuses checkout for an `active` row on the same
 *   plan, but takes a `trialing` one over when the payment completes.
 * - `pilotDays` null: an open-ended `active` row, for a customer invoiced by
 *   hand rather than through Stripe.
 * - `free`: no row at all.
 *
 * Every other hand-provisioned row is replaced so the resolved tier never
 * depends on row order — except a `grandfathered` row, which carries a legacy
 * entitlement the console has no business erasing. A workspace Stripe already
 * bills is refused outright: its plan belongs to Stripe.
 */
export async function setFounderWorkspacePlan(
  orgId: string,
  tier: FounderPlanTier,
  pilotDays: number | null,
  now: Date = new Date(),
): Promise<{ tier: FounderPlanTier, pilotEndsAt: Date | null }> {
  if (pilotDays !== null && (!Number.isInteger(pilotDays) || pilotDays < 1 || pilotDays > MAX_PILOT_DAYS)) {
    throw new FounderActionError(`A pilot runs between 1 and ${MAX_PILOT_DAYS} days.`)
  }
  if (tier === 'free' && pilotDays !== null) {
    throw new FounderActionError('Free has no pilot — choose the tier the pilot should unlock.')
  }

  const stripeRows = await db
    .select({ status: subscription.status })
    .from(subscription)
    .where(and(
      eq(subscription.referenceId, orgId),
      sql`${subscription.stripeSubscriptionId} is not null`,
    ))
  if (stripeRows.some(r => PAID_ENTITLEMENT_STATUSES.includes(r.status))) {
    throw new FounderActionError(
      'This workspace has a live Stripe subscription. Change its plan in Stripe instead.',
      409,
    )
  }

  const pilotEndsAt = pilotDays !== null
    ? new Date(now.getTime() + pilotDays * 24 * 60 * 60 * 1000)
    : null

  await db.transaction(async (tx) => {
    await tx
      .delete(subscription)
      .where(and(
        eq(subscription.referenceId, orgId),
        isNull(subscription.stripeSubscriptionId),
        ne(subscription.plan, 'grandfathered'),
      ))

    if (tier === 'free') return

    await tx.insert(subscription).values({
      id: founderSubscriptionId(orgId),
      plan: tier,
      referenceId: orgId,
      status: pilotEndsAt ? 'trialing' : 'active',
      periodStart: now,
      periodEnd: pilotEndsAt,
      trialStart: pilotEndsAt ? now : null,
      trialEnd: pilotEndsAt,
      cancelAtPeriodEnd: false,
      billingInterval: pilotEndsAt ? null : 'year',
    })
  })

  return { tier, pilotEndsAt }
}

/**
 * Make `targetEmail` the owner of a workspace and step the founder down to
 * admin, so the prospect owns their account (and its billing) while the
 * founder can still help them set it up.
 *
 * The prospect must already be a member — they accept the invitation first.
 * Ownership is never handed to an address that has not proven it can sign in.
 */
export async function handoverWorkspace(
  orgId: string,
  targetEmail: string,
  founderUserId: string,
): Promise<{ newOwnerUserId: string, founderStepsDownTo: string | null }> {
  const email = targetEmail.trim().toLowerCase()

  const [target] = await db
    .select({ memberId: member.id, userId: member.userId, role: member.role, emailVerified: user.emailVerified })
    .from(member)
    .innerJoin(user, eq(user.id, member.userId))
    .where(and(eq(member.organizationId, orgId), sql`lower(${user.email}) = ${email}`))
    .limit(1)

  if (!target) {
    throw new FounderActionError(
      `${email} is not a member of this workspace yet. They need to accept the invitation first.`,
      409,
    )
  }
  if (target.userId === founderUserId) {
    throw new FounderActionError('You already own this workspace.')
  }
  if (!target.emailVerified) {
    throw new FounderActionError(`${email} has not verified their email address yet.`, 409)
  }
  if (target.role === 'owner') {
    throw new FounderActionError(`${email} already owns this workspace.`, 409)
  }

  const [founderMember] = await db
    .select({ memberId: member.id, role: member.role })
    .from(member)
    .where(and(eq(member.organizationId, orgId), eq(member.userId, founderUserId)))
    .limit(1)

  const founderStepsDownTo = founderMember?.role === 'owner' ? 'admin' : null

  await db.transaction(async (tx) => {
    await tx.update(member).set({ role: 'owner' }).where(eq(member.id, target.memberId))
    if (founderMember && founderStepsDownTo) {
      await tx.update(member).set({ role: founderStepsDownTo }).where(eq(member.id, founderMember.memberId))
    }
  })

  return { newOwnerUserId: target.userId, founderStepsDownTo }
}

/** Translate a service error into the HTTP error a route should throw. */
export function toFounderHttpError(error: unknown): Error {
  if (error instanceof FounderActionError) {
    return createError({ statusCode: error.statusCode, statusMessage: error.message })
  }
  // Better Auth's APIError carries a user-facing message in `body.message`.
  const apiMessage = (error as { body?: { message?: string } })?.body?.message
  const status = (error as { statusCode?: number })?.statusCode
  if (apiMessage) {
    return createError({ statusCode: status && status >= 400 && status < 500 ? status : 400, statusMessage: apiMessage })
  }
  return error instanceof Error ? error : new Error(String(error))
}
