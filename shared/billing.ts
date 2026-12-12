/**
 * ─────────────────────────────────────────────
 * Billing plans — single source of truth (client + server)
 * ─────────────────────────────────────────────
 *
 * Imported by both the billing UI (app/) and the Stripe plugin wiring
 * (server/utils/auth.ts). This file holds only non-secret metadata and the
 * canonical plan *names*. The actual Stripe price IDs live in server-side env
 * vars (STRIPE_PRICE_*) and are mapped to these plans in server/utils/auth.ts —
 * they never reach the client bundle.
 *
 * Sales-led since 2026-09: there is no self-serve checkout and no public price.
 * Every upgrade goes through a booked demo (see useBookDemo), after which the
 * subscription is provisioned by hand in Stripe. The paid plan ids below are
 * kept because existing subscribers are on them (webhooks, reconciliation and
 * entitlements all key on `subscription.plan`), not because they are sold.
 *
 * IMPORTANT: `id` is the plan name persisted in the `subscription.plan` column.
 * It MUST stay in sync with the plan `name` configured in the Stripe plugin on
 * the server.
 */

/**
 * Whether the app may start a Stripe Checkout / plan switch on its own. Off:
 * upgrades are sold on a demo call and provisioned by us. Existing subscribers
 * keep the Customer Portal (invoices, card, cancel); only `upgrade-subscription`
 * is refused — see isBillingActionAllowed.
 */
export const SELF_SERVE_CHECKOUT_ENABLED = false

/** Paid plan ids that can live in `subscription.plan` (Stripe-managed). */
export type BillingPlanId = 'solo' | 'team' | 'scale'

/**
 * Every billing tier, including the ones with no Stripe checkout:
 *  - `free`          — no subscription row; the default for any org.
 *  - `grandfathered` — internal free Team-equivalent BYOK tier for legacy hosted orgs.
 *  - `agency`        — contact-sales / custom contract.
 */
export type BillingTier = 'free' | 'grandfathered' | BillingPlanId | 'agency'

export interface BillingPlan {
  /** Canonical plan name — stored in subscription.plan. */
  id: BillingPlanId
  /** Human-readable name shown to existing subscribers on the billing page. */
  name: string
  /**
   * Max number of simultaneously *open* roles (jobs) this plan allows,
   * before any role packs. Enforced server-side in server/utils/billing/plan.ts.
   */
  activeRoleLimit: number
  /**
   * No longer quoted on a call. The plan keeps its id, its entitlements and its
   * webhook wiring for the subscribers already on it — retiring a plan is a
   * sales decision, never a downgrade of a paying org.
   */
  retired?: boolean
}

/**
 * Max number of simultaneously open roles per tier — the canonical limit table.
 * Applies to *every* tier, including free/agency which have no Stripe plan row.
 * Enforced in server/utils/billing/plan.ts (assertActiveRoleLimit).
 */
export const ACTIVE_ROLE_LIMITS: Record<BillingTier, number> = {
  free: 1,
  // Legacy tier, and a number of its own since 2026-09: it was set when it meant
  // "equivalent to the old USD Team plan", whose cap was 8. Raising it to today's
  // `team` cap would hand legacy free orgs a Team plan they never bought; lowering
  // it would take roles away from orgs already running them. It stays where it was.
  grandfathered: 8,
  solo: 3,
  team: 12,
  // Retired from sales 2026-09 (see BILLING_PLANS). Existing Scale subscribers
  // keep the cap they pay for until they renew onto Team.
  scale: 24,
  agency: Number.POSITIVE_INFINITY,
}

/**
 * Extra concurrent-role slots bought as a role pack, added on top of the tier's
 * `ACTIVE_ROLE_LIMITS` entry. Persisted per subscription in
 * `subscription.extra_role_slots` and provisioned by hand with the plan.
 *
 * Packs exist because the Start → Team step is 2.8× for a customer who may only
 * need a fourth role: a pack sells the fourth role instead of losing the upsell.
 * They are sold in fixed sizes (+3 on Start, +6 on Team) and capped at two
 * packs per tier, so a customer can never buy their way past the tier above —
 * at 9 roles Team is cheaper, at 18 Enterprise is. Sizes and pack ceilings are
 * a sales rule enforced at provisioning time; the column is a plain slot count,
 * and the runtime only cares that it is a non-negative integer.
 */
export const ROLE_PACK_SIZE: Partial<Record<BillingTier, number>> = {
  solo: 3,
  team: 6,
}

/** Most role packs sellable on a tier — the ceiling behind maxExtraRoleSlots. */
export const MAX_ROLE_PACKS = 2

/**
 * Largest `extraRoleSlots` value that is valid on a tier. Zero for tiers with no
 * pack (Free converts by upgrading, Enterprise is already unlimited); used to
 * validate provisioning and to clamp a stale column after a plan change, so a
 * downgraded org cannot keep Team-sized packs on a Start plan.
 */
export function maxExtraRoleSlots(tier: BillingTier): number {
  return (ROLE_PACK_SIZE[tier] ?? 0) * MAX_ROLE_PACKS
}

/**
 * Tiers that draw on the Free allowances below rather than a paid credit balance.
 *
 * `grandfathered` is here because its original bargain — free forever, but bring
 * your own AI key — turned out to be one almost nobody took: the backfill moved
 * existing free orgs onto the tier whether or not they had a key, and an org
 * without one lost AI entirely. Metering them like a Free org gives the tier its
 * AI back with a bounded cost, and is why the platform-AI check no longer
 * excludes them. They keep their larger active-role allowance (ACTIVE_ROLE_LIMITS)
 * and their BYOK entitlement, neither of which costs the platform anything.
 *
 * Deliberately *not* covered by this predicate, and still keyed on `free` alone:
 * the `freePlanRestrictionsApply` model lockdown in the chatbot endpoints, which
 * pins a workspace to the platform engine and one cheap model. That is a product
 * boundary rather than a cost control, and applying it here would take away the
 * key and model choice `grandfathered` was originally sold on. Same reasoning
 * keeps BYOK assistant turns uncapped in `assertChatbotAllowance`.
 *
 * One allowance this predicate does newly restrict is candidate conversations,
 * which are not platform AI spend. That cap is therefore not retroactive for
 * `grandfathered` — see `GRANDFATHERED_CONVERSATION_CAP_START`.
 */
export function tierUsesFreeAllowances(tier: BillingTier): boolean {
  return tier === 'free' || tier === 'grandfathered'
}

/**
 * How many organizations a single user may *own* without the `multiOrg`
 * entitlement.
 *
 * One workspace is what every tier below Enterprise includes, and without this
 * cap the whole open-role ladder is trivially multiplied: create a second org,
 * get a second org's worth of role slots, repeat. A second workspace is a sales
 * conversation — an Enterprise one, since separating clients or subsidiaries is
 * what that tier is for.
 *
 * Deliberately scoped three ways, so the cap costs a legitimate user nothing:
 *  - It counts orgs the user OWNS, not orgs they belong to. Being invited into
 *    a colleague's workspace never uses up your own allowance, and joining is
 *    not restricted at all — see ownedOrganizationIds.
 *  - It counts orgs on tiers without `multiOrg`, and never the legacy
 *    `grandfathered` tier, which stays exempt from caps introduced after it.
 *  - It bites at create-time only. Nobody's existing workspaces are ever taken
 *    away or merged, including users who already own several from before the
 *    cap — same rule as assertActiveRoleLimit.
 *
 * The absolute ceiling on owned orgs for every tier is still the abuse limit
 * OUTBOUND_LIMITS.maxOrganizationsPerUser. Enforced in
 * server/utils/billing/organization-limit.ts.
 */
export const ORGANIZATION_LIMIT_WITHOUT_MULTI_ORG = 1

/**
 * Lifetime allowance of platform-paid AI analysis runs for a free org — the
 * count-based approximation of pricing-v5's "one free AI shortlist per account".
 * Once an org reaches this, platform AI is gated until they upgrade; ranking and
 * everything else stays available. Override with AI_FREE_PLAN_RUN_LIMIT.
 * Enforced in server/utils/ai/budget.ts.
 */
export const FREE_PLAN_ANALYSIS_LIMIT = 50

/**
 * Number of distinct candidate conversations a Free organization may start.
 * Messaging within a started conversation is unlimited — only opening a new
 * thread (a first outbound message, including an interview request) consumes a
 * slot. Incoming replies never consume the allowance and stay readable after the
 * limit is reached. Paid plans have unlimited candidate messaging.
 */
export const FREE_PLAN_CANDIDATE_CONVERSATION_LIMIT = 5

/**
 * When the conversation cap started applying to `grandfathered` orgs.
 *
 * The tier had unlimited candidate messaging until it was folded into the Free
 * allowances, and the count is all-time — so applying it unchanged would have
 * blocked, on deploy day, exactly the legacy orgs that had been messaging
 * candidates all along. Their conversations opened before this instant do not
 * consume a slot; the cap meters only what they start from here on.
 *
 * Free orgs are unaffected: they have always been metered all-time, so
 * `conversationCapStartFor` returns null for them.
 *
 * Bump this to the actual release date if the rollout slips — a cutoff in the
 * past silently charges legacy orgs for threads they opened before the rule.
 */
export const GRANDFATHERED_CONVERSATION_CAP_START = new Date('2026-08-12T00:00:00Z')

/**
 * The instant from which a tier's started conversations count against the cap,
 * or null when the whole history counts.
 */
export function conversationCapStartFor(tier: BillingTier): Date | null {
  return tier === 'grandfathered' ? GRANDFATHERED_CONVERSATION_CAP_START : null
}

/**
 * Lifetime assistant-prompt allowance for a hosted Free workspace.
 *
 * Every submitted prompt consumes exactly one slot regardless of its token
 * length, tool calls, or answer length. Paid plans keep their monthly credit
 * allowance. Override the hosted Free limit with
 * AI_FREE_PLAN_CHATBOT_TURN_LIMIT.
 */
export const FREE_PLAN_CHATBOT_PROMPT_LIMIT = 20

/**
 * Paid plans an org can be subscribed to. None is sold self-serve; the list
 * exists so the Stripe plugin, webhook reconciliation and the billing page all
 * agree on the plan names already in `subscription.plan`. Free needs no row;
 * Agency is a custom contract.
 */
export const BILLING_PLANS: BillingPlan[] = [
  { id: 'solo', name: 'Start', activeRoleLimit: ACTIVE_ROLE_LIMITS.solo },
  { id: 'team', name: 'Team', activeRoleLimit: ACTIVE_ROLE_LIMITS.team },
  { id: 'scale', name: 'Scale', activeRoleLimit: ACTIVE_ROLE_LIMITS.scale, retired: true },
]

/**
 * Every plan id that can appear in `subscription.plan`, retired ones included.
 * Entitlement resolution and webhook reconciliation read this list, so a plan
 * must stay in it for as long as one org is still on it.
 */
export const BILLING_PLAN_IDS = BILLING_PLANS.map(p => p.id)

/** The plans currently quoted on a call. Retired plans are honoured, not sold. */
export const SELLABLE_BILLING_PLANS = BILLING_PLANS.filter(p => !p.retired)

export function getBillingPlan(id: string): BillingPlan | undefined {
  return BILLING_PLANS.find(p => p.id === id)
}

/**
 * Active-role limit for any tier id (unknown ids fall back to the free cap),
 * plus any role-pack slots the org has bought.
 *
 * `extraRoleSlots` is clamped to the tier's pack ceiling, so a column left over
 * from a larger plan cannot outlive the plan that justified it — a Team org
 * with two +6 packs that moves down to Start gets Start's ceiling (+6), not 12
 * bonus roles. Negative and non-integer values read as zero.
 */
export function activeRoleLimitForTier(tier: string, extraRoleSlots = 0): number {
  const base = ACTIVE_ROLE_LIMITS[tier as BillingTier] ?? ACTIVE_ROLE_LIMITS.free
  if (!Number.isFinite(base)) return base

  const requested = Number.isFinite(extraRoleSlots) ? Math.floor(extraRoleSlots) : 0
  const extra = Math.min(Math.max(requested, 0), maxExtraRoleSlots(tier as BillingTier))
  return base + extra
}

/**
 * ─────────────────────────────────────────────
 * Plan-gated features (entitlements beyond the role/AI-budget caps)
 * ─────────────────────────────────────────────
 *
 * The active-role limit and the AI-spend budget are quantitative caps. These
 * are the *boolean* entitlements — capabilities a plan either has or doesn't,
 * mirroring the per-plan feature bullets on the pricing page. Enforced
 * server-side via assertPlanFeature in server/utils/billing/plan.ts.
 *
 * NOT gated here, by deliberate decision:
 *  - Candidate stage/pipeline movement (the application-status workflow) — core
 *    to every plan; the pricing "pipeline and stages" bullet is forward-looking
 *    marketing, not a gate on the basic workflow.
 *  - The candidate data export endpoint — it doubles as the GDPR data-subject
 *    access export (Art. 15/20) and must stay available on every plan.
 */
export type PlanFeature =
  | 'interviews' // Interview scheduling — Free is limited through candidate conversation usage
  | 'candidateMessaging' // Readable inbox on every plan; Free outbound is count-limited
  | 'careerPage' // Branded per-org career page — available on every plan
  | 'customDomain' // The career site on the org's own domain — Team and above
  | 'calendar' // Calendar (Google) sync on interviews — Team and above
  | 'sourceAnalytics' // Source attribution dashboard — Solo and above
  | 'activityTimeline' // Org-wide activity timeline — Team and above
  | 'aiAnalytics' // AI Analysis dashboard (provider health, scoring volume) — Team and above
  | 'sso' // SSO / SAML / SCIM provider registration — Scale and above
  | 'auditLog' // The org-wide audit log — Scale and above
  | 'byok' // Bring-your-own AI key configuration — Start and above
  | 'chatbot' // The AI assistant (chatbot) — every plan; Free is turn-limited
  | 'departments' // Departments and assigned-only job visibility — Team and above
  | 'anonymousScreening' // Identity masking before shortlist — Team and above
  | 'assistantModelChoice' // Picking the assistant's model — Team and above
  | 'multiOrg' // Owning more than one workspace — Enterprise only
  | 'whiteLabel' // Career and job pages without the "Powered by Reqcore" badge — Team and above
  | 'awards' // Award management: agreements, payment schedule, reports, closeout
  | 'customUploadLimit' // Raising the applicant file-size cap above 10 MB (up to 100 MB) — Start and above

/** Tiers ordered cheapest → most capable. A tier is entitled to a feature when
 *  its rank is ≥ the feature's minimum tier rank. */
const TIER_ORDER: BillingTier[] = ['free', 'solo', 'team', 'grandfathered', 'scale', 'agency']

/**
 * Human-readable plan name per tier, for upgrade-prompt copy.
 *
 * Display names only: the ids in `subscription.plan` stay solo/team/agency
 * forever, because renaming them would orphan every existing subscription row,
 * Stripe price mapping and webhook. Start / Team / Enterprise is what the
 * customer is quoted, sees in the app and reads on the invoice.
 */
const TIER_DISPLAY_NAME: Record<BillingTier, string> = {
  free: 'Free',
  grandfathered: 'Grandfathered',
  solo: 'Start',
  team: 'Team',
  scale: 'Scale',
  agency: 'Enterprise',
}

/**
 * Minimum tier required for each plan-gated feature.
 *
 * `careerPage` is deliberately free: a free org has no applicant flood to import,
 * so the career page is its only route to a first shortlist — the moment the
 * value-gated trial exists to reach. The Reqcore-branded page is also the
 * acquisition surface; Team monetizes *removing* that branding, not having it.
 */
export const FEATURE_MIN_TIER: Record<PlanFeature, BillingTier> = {
  interviews: 'free',
  candidateMessaging: 'free',
  careerPage: 'free',
  // The page itself is free; serving it from the org's own domain is what a
  // paying customer gets. See shared/career-domain.ts.
  customDomain: 'team',
  calendar: 'team',
  sourceAnalytics: 'solo',
  activityTimeline: 'team',
  aiAnalytics: 'team',
  // Enterprise features, expressed as `scale` rather than `agency` on purpose.
  // Scale is retired but its subscribers bought SSO and the audit log; naming
  // `agency` here would switch both off for them on deploy day. Of the tiers
  // still sold, only Enterprise outranks `scale`, so the sold ladder reads
  // exactly as the price list says.
  sso: 'scale',
  auditLog: 'scale',
  // BYOK is a paid capability, not a free escape hatch. A free org that brings
  // its own key would get the uncapped assistant for nothing, which is exactly
  // the upgrade this tier exists to sell. Grandfathered orgs outrank Solo here
  // and keep BYOK — it is the only way they can run AI at all.
  byok: 'solo',
  // Available on every plan. Free is metered by a lifetime prompt count
  // (FREE_PLAN_CHATBOT_PROMPT_LIMIT) rather than token usage.
  chatbot: 'free',
  departments: 'team',
  // The five Team features: they are what a company needs the moment more than
  // one person is in the room for a hire, which is the upsell Team actually
  // sells. The role cap is the value metric, not the reason to move up.
  anonymousScreening: 'team',
  // *Choosing* a model is Team. Running the assistant is not: Start has
  // unlimited prompts on the platform default, and BYOK (a Start entitlement)
  // keeps picking its own model through the org's own config — see
  // server/api/chatbot/chat.post.ts.
  assistantModelChoice: 'team',
  // One workspace on every tier below Enterprise; separating clients or
  // subsidiaries is the Enterprise case. Enforced at create-time in
  // server/utils/billing/organization-limit.ts.
  multiOrg: 'agency',
  // Every Free and Start career and job page carries "Powered by Reqcore" in
  // front of every applicant the org attracts — the acquisition surface that
  // pays for the free tier. Removing it belongs at the same tier as the custom
  // domain: a company that cares about its employer brand has a team.
  whiteLabel: 'team',
  // Every plan for now: the module is switched on per organization in
  // Settings → Awards. Raising this tier is the whole change if it becomes a
  // paid add-on; the server already asserts it on every award write.
  awards: 'free',
  // Free applicants are capped at 10 MB. Raising it (up to 100 MB) is a paid
  // setting: larger files cost storage, and the orgs that need them — design,
  // architecture, grants — are the ones with a budget. See shared/upload-limits.ts.
  customUploadLimit: 'solo',
}

/** Short, user-facing label for each feature, used in upgrade prompts. */
export const FEATURE_LABEL: Record<PlanFeature, string> = {
  interviews: 'Interview scheduling',
  candidateMessaging: 'Candidate messaging',
  careerPage: 'Career page',
  customDomain: 'A custom domain for the career page',
  calendar: 'Calendar integration',
  sourceAnalytics: 'Source analytics',
  activityTimeline: 'The activity timeline',
  aiAnalytics: 'The AI Analysis dashboard',
  sso: 'SSO',
  auditLog: 'The audit log',
  byok: 'Bring your own AI key',
  chatbot: 'The AI assistant',
  departments: 'Departments and assigned-only job visibility',
  anonymousScreening: 'Anonymous screening',
  assistantModelChoice: 'Choosing the assistant’s model',
  multiOrg: 'More than one organization',
  whiteLabel: 'Career pages without Reqcore branding',
  awards: 'Award management (agreements, payments, reports)',
  customUploadLimit: 'A custom applicant file-size limit',
}

function tierRank(tier: BillingTier): number {
  const i = TIER_ORDER.indexOf(tier)
  return i === -1 ? 0 : i
}

/** Human-readable plan name for a tier (e.g. for upgrade prompts in the UI). */
export function tierDisplayName(tier: BillingTier): string {
  return TIER_DISPLAY_NAME[tier] ?? TIER_DISPLAY_NAME.free
}

/** Minimum tier required for a feature, as a display name (e.g. "Scale"). */
export function featureRequiredTierName(feature: PlanFeature): string {
  return tierDisplayName(FEATURE_MIN_TIER[feature])
}

/**
 * Whether an org's public pages (career site, job, apply, confirmation, privacy)
 * carry the "Powered by Reqcore" badge.
 *
 * The inverse of `whiteLabel`, as its own function because three public
 * endpoints answer it and the badge is the free tier's whole acquisition
 * surface: it must be decided in one place, from the tier, server-side.
 *
 * A self-hosted instance has no subscriptions, so every org there reads as
 * `free` and keeps the badge. That is deliberate and unlike the other gates,
 * which unlock when billing is disabled: this one is attribution on a
 * public page rather than a capability, and quietly dropping it from every
 * self-hosted deployment is not a decision the billing switch should make.
 */
export function showsPoweredByBadge(tier: BillingTier): boolean {
  return !tierHasFeature(tier, 'whiteLabel')
}

/** Whether `tier` is entitled to `feature`. Higher tiers inherit lower-tier features. */
export function tierHasFeature(tier: BillingTier, feature: PlanFeature): boolean {
  // Legacy hosted orgs get Team-equivalent access while remaining on
  // a free, non-Stripe tier. They do not inherit Scale features.
  return tierRank(tier) >= tierRank(FEATURE_MIN_TIER[feature])
}

/**
 * Upgrade-prompt message for a feature the current tier can't access. Names no
 * tier and no price: plans are set up on a demo call, and a Solo subscriber
 * reading "available on Team" would be sent looking for a checkout that does
 * not exist.
 */
export function featureUpgradeMessage(feature: PlanFeature): string {
  return `${FEATURE_LABEL[feature]} is not included in your current plan. Book a demo and we'll set it up for your workspace.`
}

/** Billing actions the Stripe plugin authorizes via `authorizeReference`. */
export type BillingAction =
  | 'upgrade-subscription'
  | 'list-subscription'
  | 'cancel-subscription'
  | 'restore-subscription'
  | 'billing-portal'

/**
 * Authorization decision for an org-scoped billing action, given the acting
 * user's role in that organization (or null/undefined if they're not a member).
 *
 * - Non-members can do nothing.
 * - Any member may *read* the plan (`list-subscription`).
 * - `upgrade-subscription` (Stripe Checkout / plan switch) is refused for
 *   everyone while SELF_SERVE_CHECKOUT_ENABLED is off — plans are provisioned
 *   after a demo, never bought in-app. This is the server-side guarantee; the
 *   UI merely has no button.
 * - Only owners/admins may otherwise change billing (cancel/restore/portal).
 *
 * Pure function so it can be unit-tested without a database; the DB lookup of
 * the role lives in server/utils/auth.ts.
 */
export function isBillingActionAllowed(
  role: string | null | undefined,
  action: string,
): boolean {
  if (!role) return false
  if (action === 'list-subscription') return true
  if (action === 'upgrade-subscription' && !SELF_SERVE_CHECKOUT_ENABLED) return false
  return role === 'owner' || role === 'admin'
}
