/**
 * Org → billing tier resolution and active-role (open-job) limit enforcement.
 *
 * The plan persisted in `subscription.plan` is one of the Stripe-managed plan ids
 * (solo/team/scale). Any org without an active subscription is `free`. Agency is
 * a custom contract with no Stripe plan row at all, but it is part
 * of the limit table so a manually-provisioned agency org gets the right cap.
 */
import { and, eq, ne, sql } from 'drizzle-orm'
import { subscription, job } from '../../database/schema'
import {
  ACTIVE_ROLE_LIMITS,
  BILLING_PLAN_IDS,
  activeRoleLimitForTier,
  tierHasFeature,
  FEATURE_MIN_TIER,
  featureUpgradeMessage,
  type BillingTier,
  type PlanFeature,
} from '../../../shared/billing'
import { STRIPE_BILLING_ENV_KEYS, isStripeBillingConfigured } from '../env'
import { reportUpsellSignal } from './upsell-signal'

/**
 * Subscription statuses that keep paid features enabled.
 *
 * `past_due` is intentionally included as a dunning grace state: Stripe is still
 * trying to collect payment, so we avoid immediately locking teams out of active
 * work. Removing it here changes revenue/access policy and should be paired
 * with a product decision about grace periods or read-only downgrade behavior.
 */
export const PAID_ENTITLEMENT_STATUSES = ['active', 'trialing', 'past_due']

/**
 * A `subscription` row reduced to the columns that decide entitlement.
 *
 * `stripeSubscriptionId` and `trialEnd` are what tell a time-boxed pilot apart
 * from a paid plan (see isExpiredPilotRow). They are optional so pure callers
 * and tests can describe a row by plan and status alone, but every query that
 * feeds this type from the database must select them — a row read without
 * them can never expire.
 */
export interface SubscriptionTierRow {
  plan: string
  status: string
  extraRoleSlots?: number | null
  stripeSubscriptionId?: string | null
  trialEnd?: Date | string | null
}

/**
 * Whether a row is a pilot whose time has run out.
 *
 * A pilot is a hand-provisioned row (no Stripe subscription behind it) in the
 * `trialing` status with a `trialEnd` — what the founder console writes when it
 * gives a prospect a paid tier for N days. Once `trialEnd` passes, the row
 * stops granting anything and the org reads as whatever else it holds, which
 * is normally `free`. Nothing is deleted: the workspace and its data stay, and
 * extending the pilot is just a later `trialEnd`.
 *
 * Stripe-managed trials are excluded on purpose: Stripe owns their lifecycle
 * and moves them out of `trialing` itself, via the webhook. Manual rows in any
 * other status (grandfathered, agency, the dev plan switcher's `active` rows)
 * never expire here, exactly as before.
 */
export function isExpiredPilotRow(
  row: Pick<SubscriptionTierRow, 'status' | 'stripeSubscriptionId' | 'trialEnd'>,
  now: Date = new Date(),
): boolean {
  if (row.stripeSubscriptionId) return false
  if (row.status !== 'trialing' || !row.trialEnd) return false
  return new Date(row.trialEnd).getTime() <= now.getTime()
}

/** An org's tier plus the role-pack slots bought on top of that tier's cap. */
export interface OrgEntitlement {
  tier: BillingTier
  /** Extra concurrent-role slots from role packs; 0 for orgs without one. */
  extraRoleSlots: number
}

/**
 * Reduce an org's subscription rows to the row that decides entitlement — the
 * single definition of "which row wins", shared by resolveOrgPlanId and the
 * per-user org-limit check, which resolves many orgs from one query and so
 * cannot call it.
 */
function winningSubscriptionRow<T extends SubscriptionTierRow>(rows: T[]): T | undefined {
  const now = new Date()
  const entitled = rows.filter(r => PAID_ENTITLEMENT_STATUSES.includes(r.status) && !isExpiredPilotRow(r, now))
  return entitled.find(r => BILLING_PLAN_IDS.includes(r.plan as typeof BILLING_PLAN_IDS[number]))
    ?? entitled.find(r => r.plan === 'agency')
    ?? entitled.find(r => r.plan === 'grandfathered')
}

/** The tier the winning row grants, or `free` when no row is entitled. */
export function tierFromSubscriptionRows(rows: SubscriptionTierRow[]): BillingTier {
  const plan = winningSubscriptionRow(rows)?.plan
  return plan && plan in ACTIVE_ROLE_LIMITS ? (plan as BillingTier) : 'free'
}

/**
 * Tier *and* role-pack slots from the same winning row, so the packs an org is
 * billed for can never be read off a different subscription than the plan they
 * were sold with. A free org has no row and therefore no packs.
 */
export function entitlementFromSubscriptionRows(rows: SubscriptionTierRow[]): OrgEntitlement {
  const row = winningSubscriptionRow(rows)
  const plan = row?.plan
  const tier = plan && plan in ACTIVE_ROLE_LIMITS ? (plan as BillingTier) : 'free'
  return { tier, extraRoleSlots: tier === 'free' ? 0 : (row?.extraRoleSlots ?? 0) }
}

function stripeBillingEnv(): Record<typeof STRIPE_BILLING_ENV_KEYS[number], string | undefined> {
  return Object.fromEntries(
    STRIPE_BILLING_ENV_KEYS.map(key => [key, process.env[key]]),
  ) as Record<typeof STRIPE_BILLING_ENV_KEYS[number], string | undefined>
}

/**
 * Whether billing was intentionally disabled by leaving every Stripe variable
 * unset. This is the normal self-hosted mode and is distinct from a partial
 * Stripe setup, which is configuration drift and must not unlock paid features.
 */
export function isBillingDisabled(): boolean {
  const config = stripeBillingEnv()
  return STRIPE_BILLING_ENV_KEYS.every(key => !config[key])
}

/**
 * Resolve an org's billing tier. Returns the persisted plan id for orgs with an
 * active subscription, otherwise `'free'`. Shared by the budget gate and the
 * active-role limit so both agree on what plan an org is on.
 */
export async function resolveOrgPlanId(orgId: string): Promise<BillingTier> {
  return (await resolveOrgEntitlement(orgId)).tier
}

/**
 * Resolve an org's tier together with its role-pack slots. Prefer this over
 * resolveOrgPlanId wherever the *number of open roles* is at stake — the packs
 * are part of the cap the customer bought, and reading the tier alone would
 * enforce a limit they already paid past.
 */
export async function resolveOrgEntitlement(orgId: string): Promise<OrgEntitlement> {
  const rows = await db
    .select({
      plan: subscription.plan,
      status: subscription.status,
      extraRoleSlots: subscription.extraRoleSlots,
      stripeSubscriptionId: subscription.stripeSubscriptionId,
      trialEnd: subscription.trialEnd,
    })
    .from(subscription)
    .where(eq(subscription.referenceId, orgId))

  return entitlementFromSubscriptionRows(rows)
}

/**
 * An org's currently-open roles — the number the per-tier concurrent cap is
 * measured against.
 *
 * Test roles are excluded: they exist so someone can try the product, and
 * billing them against a cap would make the walkthrough consume a free
 * workspace's only slot.
 *
 * `excludeJobId` leaves one role out of the count. It exists for re-opening:
 * the cap asks "may this org have one *more* open role", and the role being
 * re-opened is not one more — it is the one it already has.
 */
export async function countOpenRoles(
  orgId: string,
  excludeJobId?: string,
): Promise<number> {
  const [row] = await db
    .select({ open: sql<string>`count(*)` })
    .from(job)
    // The open application is excluded for the same shape of reason as a test
    // role, though not the same one: it is a permanent fixture of the career
    // page rather than a vacancy, so billing a role slot for it would charge
    // an org to keep its own front door open.
    .where(and(
      eq(job.organizationId, orgId),
      eq(job.status, 'open'),
      eq(job.isTest, false),
      eq(job.kind, 'role'),
      excludeJobId ? ne(job.id, excludeJobId) : undefined,
    ))
  return Number(row?.open ?? 0)
}

export class ActiveRoleLimitError extends Error {
  constructor(
    public readonly tier: BillingTier,
    public readonly limit: number,
    message: string,
  ) {
    super(message)
    this.name = 'ActiveRoleLimitError'
  }
}

/**
 * Assert the org can have one *more* open role. Call this right before opening a
 * job (creating with status 'open', or transitioning an existing job to 'open').
 * Throws an H3 402 (`ACTIVE_ROLE_LIMIT`) when the org is already at its tier's
 * concurrent cap (ACTIVE_ROLE_LIMITS).
 *
 * The cap is on roles open *at once*, on every tier including Free: a Free org
 * runs one role at a time, and closing the one it has frees the slot for the
 * next — whether that next role is the same one re-opened or a draft going live
 * for the first time. There is no lifetime allowance; "close a role to open
 * another" is therefore true for everyone, which is what the upsell says.
 *
 * Pass `excludeJobId` when re-opening an existing role, so the role in hand is
 * not counted as the role that blocks it.
 *
 * Caps are enforced at open-time ONLY. Downgrades and cancellations never
 * retroactively close existing open roles: an org that opens 2 roles on Solo
 * (cap 2) and cancels to Free (cap 1) keeps both open. This is intentional —
 * auto-closing on downgrade would take a live careers page / application form
 * down on *involuntary* churn (expired card → past_due → canceled), killing an
 * in-progress hire. Over-limit orgs instead simply can't open new roles until
 * they close back under the cap, which is a natural upgrade nudge. Do not "fix"
 * this by auto-closing roles.
 */
export async function assertActiveRoleLimit(orgId: string, excludeJobId?: string): Promise<void> {
  const { tier, extraRoleSlots } = await resolveOrgEntitlement(orgId)
  const limit = activeRoleLimitForTier(tier, extraRoleSlots)
  if (!Number.isFinite(limit)) return // enterprise / unlimited

  const open = await countOpenRoles(orgId, excludeJobId)
  if (open >= limit) {
    // An org in the act of wanting more than it pays for is the warmest lead the
    // product produces, and it is only warm for as long as the person is still
    // sitting in front of the job they could not open.
    reportUpsellSignal({
      signal: 'active_role_limit',
      orgId,
      tier,
      properties: { limit, open, extra_role_slots: extraRoleSlots },
    })
    throw createError({
      statusCode: 402,
      statusMessage:
        `Your plan allows ${limit} open role${limit === 1 ? '' : 's'} at a time. ` +
        `Close a role or book a demo to open more.`,
      data: { code: 'ACTIVE_ROLE_LIMIT', tier, limit },
    })
  }
}

/** The partial unique index that makes the one-test-role-per-org rule airtight. */
const TEST_ROLE_UNIQUE_INDEX = 'job_one_test_per_org_idx'

/**
 * Whether a failed insert was Postgres refusing a second test role.
 *
 * `assertTestRoleLimit` wins the common case, but it is a check-then-insert:
 * concurrent creates both pass it and one hits the index instead. The loser
 * should get the same 409 as everyone else rather than a 500.
 */
export function isDuplicateTestRoleError(error: unknown): boolean {
  const pgError = error as { code?: string, constraint_name?: string } | null
  return pgError?.code === '23505' && pgError.constraint_name === TEST_ROLE_UNIQUE_INDEX
}

/**
 * Assert the org may create a test role — i.e. that it has none already.
 *
 * A test role is exempt from the role cap (see `countOpenRoles`), and it
 * is otherwise a fully working job: public at `/jobs/<slug>`, taking real
 * applications, auto-scoring them. So the exemption itself has to be capped, or
 * `/dashboard/jobs/new?mode=test` is an unlimited supply of free open roles on a
 * product priced per active role.
 *
 * One is all the walkthrough needs, and the entry point is only offered to an
 * org with no jobs at all. Deleting the test role frees the slot, which is the
 * intended way to run the tour again. The `job_one_test_per_org_idx` index backs
 * this up in the database, where a concurrent second create cannot slip past.
 */
export async function assertTestRoleLimit(orgId: string): Promise<void> {
  const [existing] = await db
    .select({ id: job.id })
    .from(job)
    .where(and(eq(job.organizationId, orgId), eq(job.isTest, true)))
    .limit(1)

  if (existing) {
    throw createError({
      statusCode: 409,
      statusMessage: 'You already have a test job. Delete it before creating another.',
      data: { code: 'TEST_ROLE_EXISTS', jobId: existing.id },
    })
  }
}

/**
 * Assert an already-resolved tier is entitled to a plan-gated feature. Throws an
 * H3 402 (`PLAN_FEATURE_REQUIRED`) otherwise. Use this when you already have the
 * tier in hand (e.g. to gate a sub-feature after a primary check) to avoid a
 * second subscription lookup; otherwise prefer assertPlanFeature.
 */
export function assertTierFeature(tier: BillingTier, feature: PlanFeature): void {
  if (tierHasFeature(tier, feature)) return
  throw createError({
    statusCode: 402,
    statusMessage: featureUpgradeMessage(feature),
    data: { code: 'PLAN_FEATURE_REQUIRED', feature, requiredTier: FEATURE_MIN_TIER[feature], tier },
  })
}

/**
 * Resolve the org's tier and assert it's entitled to `feature`, throwing an
 * H3 402 if not. Returns the resolved tier so the caller can reuse it for
 * further per-tier decisions without a second lookup.
 *
 * A completely absent Stripe configuration is the supported self-hosted mode,
 * so plan features are unlocked there even when NODE_ENV is production. A
 * partial Stripe configuration is drift: fail closed against the stored tier
 * and log loudly. The environment schema also rejects partial configuration at
 * startup, but keeping the distinction here makes the authorization boundary
 * safe on its own.
 */
export async function assertPlanFeature(orgId: string, feature: PlanFeature): Promise<BillingTier> {
  const billingEnv = stripeBillingEnv()

  if (STRIPE_BILLING_ENV_KEYS.every(key => !billingEnv[key])) return 'scale'

  if (!isStripeBillingConfigured(billingEnv)) {
    const missing = STRIPE_BILLING_ENV_KEYS.filter(key => !billingEnv[key])
    console.error(
      `[Reqcore] Stripe billing is partially configured (missing ${missing.join(', ')}); ` +
        'enforcing plan features by stored subscription tier instead of unlocking. ' +
        'Restore the missing Stripe variables to resume normal billing.',
    )
  }

  const tier = await resolveOrgPlanId(orgId)
  assertTierFeature(tier, feature)
  return tier
}
