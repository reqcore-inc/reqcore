import {
  pgTable,
  text,
  timestamp,
  boolean,
  integer,
  bigint,
  index,
  uniqueIndex,
} from 'drizzle-orm/pg-core'
import { relations } from 'drizzle-orm'

// ─────────────────────────────────────────────
// Better Auth Core Tables
// ─────────────────────────────────────────────

export const user = pgTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').notNull().default(false),
  image: text('image'),
  // Stripe plugin: links the user to their Stripe customer (nullable until first checkout)
  stripeCustomerId: text('stripe_customer_id'),
  // ISO 3166-1 alpha-2 country the user said they are based in. Asked at
  // account creation and editable in account settings. Nullable because
  // social/OIDC signups and pre-existing accounts have not answered yet;
  // feature gating treats an unknown country as "no country-specific rule".
  // See shared/user-country.ts.
  country: text('country'),
  /**
   * Whether this account must finish the "Tailor Reqcore" onboarding before it
   * can use a workspace it created. True for every account created since the
   * column was added (the database default); the migration set it to false
   * for accounts that existed before, so current users are not interrupted.
   * Only applies to the owner of the active workspace — see
   * server/api/onboarding-survey/index.get.ts.
   */
  onboardingRequired: boolean('onboarding_required').notNull().default(true),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
})

export const session = pgTable('session', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  token: text('token').notNull().unique(),
  expiresAt: timestamp('expires_at').notNull(),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
  // Organization plugin: tracks the active tenant for this session
  activeOrganizationId: text('active_organization_id'),
}, (t) => ([
  index('session_user_id_idx').on(t.userId),
]))

export const account = pgTable('account', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  accountId: text('account_id').notNull(),
  providerId: text('provider_id').notNull(),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  idToken: text('id_token'),
  accessTokenExpiresAt: timestamp('access_token_expires_at'),
  refreshTokenExpiresAt: timestamp('refresh_token_expires_at'),
  scope: text('scope'),
  password: text('password'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, (t) => ([
  index('account_user_id_idx').on(t.userId),
]))

export const verification = pgTable('verification', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: timestamp('expires_at').notNull(),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, (t) => ([
  index('verification_identifier_idx').on(t.identifier),
]))

// ─────────────────────────────────────────────
// Organization Plugin Tables (Multi-tenancy)
// ─────────────────────────────────────────────

export const organization = pgTable('organization', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  /** Public URL of the org's profile picture — see shared/organization-logo.ts. */
  logo: text('logo'),
  /**
   * S3 key behind `logo`, so replacing or removing the picture can delete the
   * object it replaced. NULL when the org has no picture, or when `logo` was
   * set to an external URL through Better Auth's own organization update.
   */
  logoStorageKey: text('logo_storage_key'),
  metadata: text('metadata'),
  // Stripe plugin (organization customers): the org's Stripe customer id.
  // Subscriptions are billed to the organization, not an individual member.
  stripeCustomerId: text('stripe_customer_id'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
})

// ─────────────────────────────────────────────
// Stripe Plugin Table (org-scoped subscriptions)
// ─────────────────────────────────────────────
// Mirrors the schema declared by @better-auth/stripe. `referenceId` is the
// organization id (subscriptions are org-scoped, flat org-wide pricing — no
// per-seat billing). Managed entirely by the plugin via Stripe webhooks; the
// app only reads from it. Field (property) names must match the plugin's
// camelCase field names so the Drizzle adapter can map them.

export const subscription = pgTable('subscription', {
  id: text('id').primaryKey(),
  plan: text('plan').notNull(),
  referenceId: text('reference_id').notNull(),
  stripeCustomerId: text('stripe_customer_id'),
  stripeSubscriptionId: text('stripe_subscription_id'),
  status: text('status').notNull().default('incomplete'),
  periodStart: timestamp('period_start'),
  periodEnd: timestamp('period_end'),
  trialStart: timestamp('trial_start'),
  trialEnd: timestamp('trial_end'),
  cancelAtPeriodEnd: boolean('cancel_at_period_end').default(false),
  cancelAt: timestamp('cancel_at'),
  canceledAt: timestamp('canceled_at'),
  endedAt: timestamp('ended_at'),
  seats: integer('seats'),
  billingInterval: text('billing_interval'),
  stripeScheduleId: text('stripe_schedule_id'),
  // Role-pack slots added on top of the plan's ACTIVE_ROLE_LIMITS entry. Sold in
  // fixed sizes (+3 on Start, +6 on Team, two packs max) and provisioned by
  // hand with the plan, so this is a plain slot count rather than a pack count —
  // see shared/billing.ts (ROLE_PACK_SIZE, activeRoleLimitForTier).
  extraRoleSlots: integer('extra_role_slots').notNull().default(0),
}, (t) => ([
  index('subscription_reference_id_idx').on(t.referenceId),
  index('subscription_stripe_customer_id_idx').on(t.stripeCustomerId),
]))

export const member = pgTable('member', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  role: text('role').notNull().default('member'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
}, (t) => ([
  index('member_user_id_idx').on(t.userId),
  index('member_organization_id_idx').on(t.organizationId),
  uniqueIndex('member_user_org_unique_idx').on(t.userId, t.organizationId),
]))

export const invitation = pgTable('invitation', {
  id: text('id').primaryKey(),
  email: text('email').notNull(),
  inviterId: text('inviter_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  role: text('role').notNull(),
  status: text('status').notNull().default('pending'),
  expiresAt: timestamp('expires_at').notNull(),
  createdAt: timestamp('created_at').notNull().defaultNow(),
}, (t) => ([
  index('invitation_organization_id_idx').on(t.organizationId),
  index('invitation_email_idx').on(t.email),
]))

// ─────────────────────────────────────────────
// Better Auth Rate Limit Table (database-backed)
// ─────────────────────────────────────────────
// Required when rateLimit.storage is set to "database" in the Better Auth config.
// Stores per-IP request counts with sliding window timestamps.

export const rateLimit = pgTable('rate_limit', {
  id: text('id').primaryKey(),
  key: text('key').notNull(),
  count: integer('count').notNull(),
  lastRequest: bigint('last_request', { mode: 'bigint' }).notNull(),
}, (t) => ([
  index('rate_limit_key_idx').on(t.key),
]))

// ─────────────────────────────────────────────
// Relations (enables Drizzle relational queries)
// ─────────────────────────────────────────────

export const userRelations = relations(user, ({ many }) => ({
  sessions: many(session),
  accounts: many(account),
  members: many(member),
}))

export const sessionRelations = relations(session, ({ one }) => ({
  user: one(user, { fields: [session.userId], references: [user.id] }),
}))

export const accountRelations = relations(account, ({ one }) => ({
  user: one(user, { fields: [account.userId], references: [user.id] }),
}))

export const organizationRelations = relations(organization, ({ many }) => ({
  members: many(member),
  invitations: many(invitation),
}))

export const memberRelations = relations(member, ({ one }) => ({
  user: one(user, { fields: [member.userId], references: [user.id] }),
  organization: one(organization, { fields: [member.organizationId], references: [organization.id] }),
}))

export const invitationRelations = relations(invitation, ({ one }) => ({
  inviter: one(user, { fields: [invitation.inviterId], references: [user.id] }),
  organization: one(organization, { fields: [invitation.organizationId], references: [organization.id] }),
}))

// ─────────────────────────────────────────────
// Legal acceptance (clickwrap)
// ─────────────────────────────────────────────

/**
 * Evidence that a user accepted the terms, privacy policy and DPA, and which
 * versions they saw.
 *
 * Why a table and not a boolean on `user`: the value of a clickwrap record is
 * being able to say *what* was accepted and *when*. A boolean proves neither,
 * and re-acceptance after a material change needs a second row, not an
 * overwrite. Rows are append-only — never update one.
 *
 * `ipAddress` and `userAgent` are the customary corroborating detail for
 * contract formation, kept under legitimate interest (Art. 6(1)(f)) for the
 * limitation period. They are the only place we deliberately retain an IP
 * address; everywhere else it is dropped or hashed.
 */
export const legalAcceptance = pgTable('legal_acceptance', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  /** Combined version string, e.g. `tos@1.0,privacy@1.0,dpa@1.0`. See shared/legal.ts. */
  version: text('version').notNull(),
  /** Where the acceptance happened, e.g. `sign_up`. Distinguishes a first
   *  acceptance from a later re-acceptance prompt. */
  context: text('context').notNull().default('sign_up'),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  acceptedAt: timestamp('accepted_at').notNull().defaultNow(),
}, t => ([
  index('legal_acceptance_user_id_idx').on(t.userId),
  // "Has this user accepted the current version?" — the only hot read.
  index('legal_acceptance_user_version_idx').on(t.userId, t.version),
]))

export const legalAcceptanceRelations = relations(legalAcceptance, ({ one }) => ({
  user: one(user, { fields: [legalAcceptance.userId], references: [user.id] }),
}))

/** Immutable proof that the contractual 30-day sub-processor notice was sent
 * to a Customer contact. One row per organisation/recipient/change. */
export const subprocessorNoticeDelivery = pgTable('subprocessor_notice_delivery', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  provider: text('provider').notNull(),
  legalVersion: text('legal_version').notNull(),
  recipientEmail: text('recipient_email').notNull(),
  effectiveAt: timestamp('effective_at').notNull(),
  status: text('status').$type<'sent' | 'failed'>().notNull(),
  providerMessageId: text('provider_message_id'),
  errorMessage: text('error_message'),
  sentAt: timestamp('sent_at').notNull().defaultNow(),
}, t => ([
  uniqueIndex('subprocessor_notice_delivery_unique_idx').on(
    t.organizationId, t.provider, t.effectiveAt, t.recipientEmail,
  ),
  index('subprocessor_notice_delivery_org_idx').on(t.organizationId, t.sentAt),
]))
