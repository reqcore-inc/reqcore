import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { isKnownCountryCode, normalizeCountryCode } from "../../shared/user-country";
import { organization, genericOAuth } from "better-auth/plugins";
import { sso } from "@better-auth/sso";
import { stripe as stripePlugin } from "@better-auth/stripe";
import Stripe from "stripe";
import { and, eq, sql } from "drizzle-orm";
import { APIError } from "better-auth/api";
import { ac, roles } from "~~/shared/permissions";
import { isBillingActionAllowed } from "~~/shared/billing";
import { CURRENT_LEGAL_VERSION } from "~~/shared/legal";
import { hasValidSignupLegalProof } from "./legal-signup-proof";
import { isIdentityProviderProvisionedSignup } from "./legal-auth-policy";
import { isLegalAcceptanceRequired } from "./legalConfig";
import { BETTER_AUTH_CLIENT_IP_HEADER } from "./rateLimit";
import { samlIdpPostProviderId } from "./sso-origin-scope";
import { discoverOidcEndpointOrigins, SsoIssuerBlockedError } from "./sso-issuer-guard";
import { sendOrgInvitationEmail, sendPasswordResetEmail, sendVerificationEmail } from "./email";
import { deferredEmailVerification } from "./email-verification";
import { isDisposableEmailDomain } from "./disposable-email-domains";
import { ORG_INVITATION_EXPIRES_IN_SECONDS, OUTBOUND_LIMITS } from "~~/shared/abuse-limits";
import { countRecentInvitationSends } from "./invitation-limits";
import { currentInviteContext } from "./invite-context";
import { getMissingStripeBillingVars, isStripeBillingConfigured } from "./env";
// Preview-URL resolution is shared with every other absolute URL this instance
// builds (email links, tracking, calendar invites) — see server/utils/appUrl.ts.
import { isStaleInheritedPreviewUrl } from "./appUrl";
import { buildStripePlans } from "./billing/stripe-plans";
import { getOrganizationLimitStatus } from "./billing/organization-limit";
import { founderAllowlist, isFounderUser } from "./founder-access";
import { isDemoOrgId, isDemoAccountEmail } from "./demoOrg";
import { LIFECYCLE_EVENTS, emitLifecycleEventInBackground } from "./lifecycle/events";
import { seedDefaultPipelineStages } from "./pipelineStages";
import * as schema from "../database/schema";

/**
 * Reads the Endorsely affiliate referral id off the incoming request cookies.
 *
 * The referral is captured on the marketing site (reqcore.com), where the
 * Endorsely tracking script runs, and mirrored into an `endorsely_referral`
 * cookie scoped to the shared `.reqcore.com` domain so it survives the hop to
 * the app subdomain. We forward it into Stripe Checkout session metadata so
 * Endorsely can attribute the sale (it reads the value off the
 * `checkout.session.completed` webhook). Endorsely referral ids are UUIDs; we
 * validate the shape to avoid writing arbitrary cookie content into Stripe.
 */
function readEndorselyReferral(request?: Request): string | undefined {
  const cookieHeader = request?.headers?.get("cookie");
  if (!cookieHeader) return undefined;
  for (const part of cookieHeader.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() !== "endorsely_referral") continue;
    const value = decodeURIComponent(part.slice(eq + 1).trim());
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      value,
    )
      ? value
      : undefined;
  }
  return undefined;
}

/**
 * Authorization guard for org-scoped billing. Subscriptions are referenced by
 * organization id; this verifies the acting user actually belongs to that org
 * (and, for any mutating action, is an owner/admin). Without this, a user could
 * start/cancel checkout for an organization they don't control.
 */
async function authorizeOrgBilling({
  userId,
  referenceId,
  action,
}: {
  userId: string;
  referenceId: string;
  action: string;
}): Promise<boolean> {
  // The public demo must never buy, change, cancel, or open a billing portal
  // for a real subscription. Reading the plan is fine; every mutating billing
  // action is hard-blocked. This runs even for /api/auth/** checkout calls,
  // which the demo-guard middleware intentionally skips.
  //
  // We block on BOTH signals because they have different coverage:
  //   - the demo *org* (isDemoOrgId) — only resolves when DEMO_ORG_SLUG /
  //     a Railway preview is configured, so it can be inactive in dev.
  //   - the demo *account email* (demo@reqcore.com) — always identifies the
  //     public demo user regardless of env config or which org is active.
  if (action !== "list-subscription") {
    const [actingUser] = await db
      .select({ email: schema.user.email })
      .from(schema.user)
      .where(eq(schema.user.id, userId))
      .limit(1);

    if (isDemoAccountEmail(actingUser?.email) || (await isDemoOrgId(referenceId))) {
      return false;
    }
  }

  const [membership] = await db
    .select({ role: schema.member.role })
    .from(schema.member)
    .where(
      and(
        eq(schema.member.userId, userId),
        eq(schema.member.organizationId, referenceId),
      ),
    )
    .limit(1);

  // Decision (member? reading vs. mutating) lives in a pure, unit-tested helper.
  return isBillingActionAllowed(membership?.role, action);
}

/**
 * Everything that has to happen when someone becomes a member of an org.
 *
 * Two things, and both used to be missed on the email-invitation path:
 *
 *  1. Bind the hiring-team and department rows staged against the invited
 *     address before the person had an account (see server/utils/grants.ts).
 *  2. Write the audit entry. A membership is the widest grant in the product —
 *     it opens the candidate database — so "who let this person in, and how"
 *     has to be answerable for every route in. The invite-link and join-request
 *     endpoints record their own equivalent entries directly.
 *
 * Neither may break the join: a failed grant bind is logged, and recordActivity
 * is fire-and-forget by contract.
 */
async function onMemberJoined(input: {
  organizationId: string;
  memberId: string;
  userId: string;
  email: string;
  role: string;
  actorId: string | null;
  metadata: Record<string, unknown>;
}): Promise<void> {
  try {
    await bindPendingGrants({
      organizationId: input.organizationId,
      userId: input.userId,
      email: input.email,
    });
  } catch (error) {
    logError("grants.bind_pending_failed", {
      organization_id: input.organizationId,
      user_id: input.userId,
      error_message: error instanceof Error ? error.message : String(error),
    });
  }

  await recordActivity({
    organizationId: input.organizationId,
    actorId: input.actorId,
    action: "created",
    resourceType: "member",
    resourceId: input.memberId,
    metadata: { ...input.metadata, role: input.role, userId: input.userId },
  });
}

type Auth = ReturnType<typeof betterAuth>;
let _auth: Auth | undefined;

// SSRF protection for SSO issuer URLs lives in ./sso-issuer-guard.ts, shared
// with the POST /api/sso/providers schema so there is a single implementation.

/** Origins injected for an in-flight registration, by how many calls need them. */
const registrationOriginRefCounts = new Map<string, number>();
/** Of those, the ones this mechanism actually pushed and must therefore pop. */
const registrationInjectedOrigins = new Set<string>();

/**
 * Run `register` with an IdP's discovery-document origins temporarily trusted.
 *
 * Why they must be trusted at all: the SSO plugin validates every URL in the
 * discovery document (discovery endpoint, token_endpoint, jwks_uri, …) against
 * the auth context's trusted origins, and IdPs routinely serve those from
 * other domains than the issuer (accounts.google.com vs oauth2.googleapis.com).
 *
 * Why they must not outlive the call: the issuer is chosen by whichever org
 * admin is registering, so a permanent injection would let one tenant leave an
 * origin of their choosing in a list every later request consults. They are
 * removed in `finally`; the refcount keeps two concurrent registrations of the
 * same IdP from unregistering each other's origins.
 */
export async function withOidcEndpointOriginsTrusted<T>(
  issuerUrl: string,
  register: () => Promise<T>,
): Promise<T> {
  // SSRF guard: the issuer (DNS included), the absence of redirects and every
  // endpoint in the discovery document are all checked before anything is
  // trusted. Better Auth skips its own private-host check for trusted origins,
  // so whatever passes here is fetched with that check off.
  let newOrigins: Set<string>;
  try {
    newOrigins = await discoverOidcEndpointOrigins(issuerUrl);
  } catch (err) {
    if (err instanceof SsoIssuerBlockedError) {
      throw createError({ statusCode: 422, statusMessage: err.message });
    }
    throw err;
  }

  // Push directly into better-auth's live trustedOrigins array so
  // isTrustedOrigin() sees them immediately (it reads this.trustedOrigins).
  // `registerSSOProvider` is called as a direct API call, which runs against
  // this shared context rather than a per-request copy.
  const ctx = await (auth as any).$context;
  const trustedOrigins = ctx.trustedOrigins as string[];
  const needed = [...newOrigins];

  for (const origin of needed) {
    registrationOriginRefCounts.set(
      origin,
      (registrationOriginRefCounts.get(origin) ?? 0) + 1,
    );
    if (!trustedOrigins.includes(origin)) {
      trustedOrigins.push(origin);
      registrationInjectedOrigins.add(origin);
    }
  }

  try {
    return await register();
  } finally {
    for (const origin of needed) {
      const remaining = (registrationOriginRefCounts.get(origin) ?? 1) - 1;
      if (remaining > 0) {
        registrationOriginRefCounts.set(origin, remaining);
        continue;
      }
      registrationOriginRefCounts.delete(origin);
      // Only origins this mechanism added come back out; anything the operator
      // configured happens to match stays where it was.
      if (!registrationInjectedOrigins.delete(origin)) continue;
      const at = trustedOrigins.indexOf(origin);
      if (at !== -1) trustedOrigins.splice(at, 1);
    }
  }
}

/**
 * Resolve trusted origins for CSRF checks and callback-URL validation.
 *
 * This list is app-wide and is rebuilt on every auth request, so anything in it
 * is trusted for every user of every tenant. It therefore holds only origins
 * this deployment's operator controls: the base URL, BETTER_AUTH_TRUSTED_ORIGINS
 * and, in development, the local dev servers.
 *
 * Registered SSO issuers are deliberately *not* in it. An org admin on the
 * Scale plan chooses their own issuer URL, so including them would let one
 * tenant add `https://attacker.example` to every other tenant's CSRF and
 * redirect allowlist. The single flow that needs an IdP origin trusted at
 * request time — a SAML assertion POSTed by the IdP's own form — gets exactly
 * that provider's issuer, for exactly that request. See sso-origin-scope.ts.
 *
 * Discovery-document origins are needed only while a provider is being
 * registered; `withOidcEndpointOriginsTrusted()` scopes them to that call.
 */
function resolveTrustedOrigins(baseUrl: string): (request?: Request) => Promise<string[]> {
  const configuredOrigins = env.BETTER_AUTH_TRUSTED_ORIGINS;
  const baseOrigin = new URL(baseUrl);
  const isLocalBase =
    baseOrigin.hostname === "localhost" || baseOrigin.hostname === "127.0.0.1";
  const defaultDevOrigins =
    import.meta.dev || isLocalBase
      ? [
          "http://localhost:3000",
          "http://localhost:3001",
          "http://localhost:3002",
          "http://localhost:3333",
          "http://127.0.0.1:3000",
          "http://127.0.0.1:3001",
          "http://127.0.0.1:3002",
          "http://127.0.0.1:3333",
        ]
      : [];

  const staticOrigins = Array.from(
    new Set([baseOrigin.origin, ...configuredOrigins, ...defaultDevOrigins]),
  );

  return async (request?: Request) => {
    // Everything except a SAML IdP-initiated POST is served by the operator's
    // own origins; no database read, and no tenant-supplied origin.
    const providerId = samlIdpPostProviderId(request?.url);
    if (!providerId) return staticOrigins;

    try {
      const [provider] = await db
        .select({ issuer: schema.ssoProvider.issuer })
        .from(schema.ssoProvider)
        .where(eq(schema.ssoProvider.providerId, providerId))
        .limit(1);

      if (!provider) return staticOrigins;
      return [...staticOrigins, new URL(provider.issuer).origin];
    } catch {
      // Unparseable issuer, or the table does not exist yet (pre-migration).
      return staticOrigins;
    }
  };
}

function resolveBetterAuthUrl(): string {
  const explicitUrl = env.BETTER_AUTH_URL?.trim();
  const railwayDomain = env.RAILWAY_PUBLIC_DOMAIN?.trim();

  // Explicit URL always wins (custom domain, local dev, etc.) — except in a
  // Railway PR environment, which inherits the base environment's variables.
  // There the inherited BETTER_AUTH_URL points at production, so the PR
  // deployment's own domain is the only correct answer.
  if (explicitUrl && !isStaleInheritedPreviewUrl(explicitUrl, railwayDomain)) {
    return explicitUrl;
  }

  // Derive from Railway's auto-injected public domain (works for all environments)
  if (railwayDomain) {
    // Railway sets this as bare domain (e.g. "app.up.railway.app"), never with protocol
    const domain = railwayDomain.replace(/^https?:\/\//, "");
    const url = `https://${domain}`;
    console.info(
      `[Reqcore] Using Railway public-domain BETTER_AUTH_URL: ${url}`,
    );
    return url;
  }

  throw new Error(
    "BETTER_AUTH_URL is required. Either set it explicitly or generate a public domain in Railway.\n" +
      "Railway users: go to Settings → Networking → Generate Domain, then redeploy.",
  );
}

/**
 * Lazily create the Better Auth instance on first access.
 * Prevents build-time prerendering from crashing when auth env vars
 * aren't available (Railway injects env vars only at deploy time).
 */
function getAuth(): Auth {
  if (!_auth) {
    const baseURL = resolveBetterAuthUrl();

    const stripeBillingConfigured = isStripeBillingConfigured(env);
    const missingStripeBillingVars = getMissingStripeBillingVars(env);

    if (missingStripeBillingVars.length > 0) {
      console.warn(
        `[Reqcore] Stripe billing disabled: missing ${missingStripeBillingVars.join(", ")}. ` +
          "Set all Stripe billing variables to enable checkout, or unset the partial Stripe variables.",
      );
    }

    _auth = betterAuth({
      baseURL,
      trustedOrigins: resolveTrustedOrigins(baseURL),
      database: drizzleAdapter(db, {
        provider: "pg",
        schema,
      }),
      secret: env.BETTER_AUTH_SECRET,

      // ── Session Hardening ────────────────────────────────────
      // Explicit session duration for an ATS handling sensitive hiring data.
      // Default Better Auth values (7 days / 1 day) are too permissive.
      session: {
        expiresIn: 60 * 60 * 24, // 24 hours
        updateAge: 60 * 60,      // Refresh session every 1 hour
      },

      emailAndPassword: {
        enabled: true,
        // Signup creates a session immediately. Mailbox ownership is enforced
        // later, at each user-triggered outbound email boundary.
        requireEmailVerification: deferredEmailVerification.requireBeforeSignIn,
        // Server-side password policy — prevents bypass via direct API calls.
        // Client-side validation (sign-up.vue) is UX only; this is the enforcement.
        minPasswordLength: 8,
        maxPasswordLength: 128,
        // Password reset via email.
        async sendResetPassword({ user, url, token }, request) {
          void sendPasswordResetEmail({ user, url, token });
        },
      },

      // ── Email Verification ───────────────────────────────────
      // Delivers the verification link (template lives in email.ts).
      // Better Auth sends this in the background while signup continues into
      // onboarding. The dashboard keeps a resend action available until the
      // mailbox is verified.
      emailVerification: {
        sendOnSignUp: deferredEmailVerification.sendOnSignUp,
        autoSignInAfterVerification: true,
        async sendVerificationEmail({ user, url, token }) {
          void sendVerificationEmail({ user, url, token });
        },
      },

      // ── Signup Abuse Guard ───────────────────────────────────
      // Reject disposable/throwaway email domains before an account is
      // created. Runs for every signup path (email/password, social,
      // OIDC) because they all create a user row. This removes the
      // cheap-identity supply that makes email-relay abuse economical.
      // ── User profile fields ──────────────────────────────────
      // `country` is asked as a required step on the onboarding page (which
      // every path to a new workspace passes through, whatever created the
      // account) and is editable in Account settings. Optional at the API
      // level because no account-creation path supplies it — it arrives later
      // via `updateUser`. Values are validated in the hooks below.
      user: {
        additionalFields: {
          country: {
            type: "string",
            required: false,
            input: true,
          },
        },
      },

      databaseHooks: {
        user: {
          create: {
            before: async (userToCreate, ctx) => {
              // Covers email signup and first-time social callbacks. The
              // proof is issued only after an affirmative clickwrap POST.
              //
              // Skipped where acceptance is not enforced — a self-hosted
              // deployment under a signed MSA. Also skipped where the account
              // is being provisioned by an identity provider (enterprise SSO,
              // operator-configured OIDC): the browser goes IdP → callback
              // without passing through anything we render, so there is no
              // point at which the proof could have been issued. Enforcing it
              // there would not collect an acceptance, it would make the first
              // login of every new enterprise user fail — the exact thing a
              // customer's IT director sees when provisioning staff. Those
              // users are caught by the in-app gate instead: no acceptance row
              // is written below, so `requireCurrentLegalAcceptance` and
              // `legal.global.ts` route them to /legal/accept on the next
              // request, and the record is created from a real click.
              if (
                isLegalAcceptanceRequired()
                && !isIdentityProviderProvisionedSignup(ctx?.path)
                && !hasValidSignupLegalProof(ctx?.headers, env.BETTER_AUTH_SECRET)
              ) {
                throw new APIError("BAD_REQUEST", {
                  code: "LEGAL_ACCEPTANCE_REQUIRED",
                  message: "Accept the Terms, Privacy Policy and DPA before creating an account.",
                });
              }
              if (isDisposableEmailDomain(userToCreate.email)) {
                throw new APIError("BAD_REQUEST", {
                  message:
                    "Please sign up with a permanent email address. Disposable or temporary email domains aren't allowed.",
                });
              }
              return {
                data: {
                  ...userToCreate,
                  country: validateUserCountryInput(
                    (userToCreate as { country?: unknown }).country,
                  ),
                },
              };
            },

            // ── Clickwrap acceptance record ─────────────────────────
            // Written here rather than from the sign-up page so that every
            // account created from our own clickwrap gets a row, whatever path
            // created it — email, Google, GitHub or OIDC. The checkbox on the
            // sign-up form is what makes the acceptance informed; this is what
            // makes it evidenced. Without a record, "you agreed to our terms"
            // is an assertion with nothing behind it.
            //
            // The row is written only when the request carried the signed
            // proof, i.e. when somebody actually ticked the box. An account
            // provisioned straight from an IdP has ticked nothing, and a row
            // claiming otherwise would be evidence of an acceptance that never
            // happened — worse than no row, because it also silences the
            // in-app gate that would have collected the real one.
            //
            // Never throws: an account must not fail to be created because the
            // audit insert failed. A missing row is visible in the data and
            // recoverable; a failed signup is a lost customer.
            after: async (createdUser, ctx) => {
              try {
                const headers = ctx?.headers;
                if (!hasValidSignupLegalProof(headers, env.BETTER_AUTH_SECRET)) return;
                await db.insert(schema.legalAcceptance).values({
                  userId: createdUser.id,
                  version: CURRENT_LEGAL_VERSION,
                  context: "sign_up",
                  ipAddress: headers?.get("cf-connecting-ip")
                    ?? headers?.get("x-forwarded-for")?.split(",")[0]?.trim()
                    ?? null,
                  userAgent: headers?.get("user-agent") ?? null,
                });
              }
              catch (err) {
                logError("legal.acceptance_record_failed", {
                  user_id: createdUser.id,
                  version: CURRENT_LEGAL_VERSION,
                  error_message: err instanceof Error ? err.message : String(err),
                });
              }
            },
          },
          update: {
            // Account settings goes through `authClient.updateUser`, which
            // accepts any additional field. Normalise and validate here so a
            // hand-crafted request cannot store an arbitrary string.
            before: async (userUpdate) => {
              if (!("country" in userUpdate)) return { data: userUpdate };
              return {
                data: {
                  ...userUpdate,
                  country: validateUserCountryInput(
                    (userUpdate as { country?: unknown }).country,
                  ),
                },
              };
            },
          },
        },
      },

      // ── OAuth Token Encryption at Rest ──────────────────────
      // Better Auth's built-in AES encryption for OAuth tokens (access, refresh, id).
      // Handles both encryption on write and automatic decryption on read,
      // using BETTER_AUTH_SECRET as the encryption key.
      account: {
        encryptOAuthTokens: true,
      },

      // ── Rate Limiting (built-in, database-backed) ──────────
      // Uses DB storage so limits persist across restarts and share
      // state across instances (horizontal scaling).
      // Complements the external IP-based rate limiter in api-rate-limit.ts
      // with account-level throttling for auth-sensitive endpoints.
      // Disabled in CI/test (GITHUB_ACTIONS or NODE_ENV !== 'production')
      // to prevent E2E test flakiness.
      // Client IP for rate limiting and session tracking. Resolved once per
      // request by server/utils/rateLimit.ts (honouring TRUSTED_PROXY) and
      // passed in by server/api/auth/[...all].ts — see
      // BETTER_AUTH_CLIENT_IP_HEADER for why X-Forwarded-For can't be used.
      advanced: {
        ipAddress: {
          ipAddressHeaders: [BETTER_AUTH_CLIENT_IP_HEADER],
        },
      },

      rateLimit: {
        enabled: process.env.NODE_ENV === "production"
          && !process.env.CI
          && !process.env.GITHUB_ACTIONS,
        window: 60,
        max: 100,        // 100 requests per minute per IP — stops bots, not humans
        storage: "database",
      },

      socialProviders: {
        // ── Social Sign-In (Google, GitHub, Microsoft) ────────────
        // Each provider is enabled only when its client ID + secret are set.
        ...(env.AUTH_GOOGLE_CLIENT_ID && env.AUTH_GOOGLE_CLIENT_SECRET
          ? {
              google: {
                clientId: env.AUTH_GOOGLE_CLIENT_ID,
                clientSecret: env.AUTH_GOOGLE_CLIENT_SECRET,
                prompt: "select_account",
              },
            }
          : {}),
        ...(env.AUTH_GITHUB_CLIENT_ID && env.AUTH_GITHUB_CLIENT_SECRET
          ? {
              github: {
                clientId: env.AUTH_GITHUB_CLIENT_ID,
                clientSecret: env.AUTH_GITHUB_CLIENT_SECRET,
              },
            }
          : {}),
        ...(env.AUTH_MICROSOFT_CLIENT_ID && env.AUTH_MICROSOFT_CLIENT_SECRET
          ? {
              microsoft: {
                clientId: env.AUTH_MICROSOFT_CLIENT_ID,
                clientSecret: env.AUTH_MICROSOFT_CLIENT_SECRET,
                tenantId: env.AUTH_MICROSOFT_TENANT_ID || "common",
                prompt: "select_account",
              },
            }
          : {}),
      },
      plugins: [
        organization({
          // ── Access Control ──────────────────────────────────────
          // Declarative RBAC — permissions defined once in shared/permissions.ts,
          // enforced on every API route via requirePermission().
          ac,
          roles,

          // ── Invitation Email ────────────────────────────────────
          // Required for Better Auth's built-in invitation flow.
          // Constructs a link the invitee clicks to accept.
          // Uses Resend when RESEND_API_KEY is configured, otherwise logs to console.
          // A contextual invitation (sent from a job, candidate or interview
          // page) names that thing in the email; the context arrives through
          // the async call chain, see server/utils/invite-context.ts.
          async sendInvitationEmail(data) {
            const inviteLink = `${baseURL}/auth/accept-invitation/${data.id}`;
            await sendOrgInvitationEmail(data, inviteLink, currentInviteContext());
          },

          // ── Activation Funnel ───────────────────────────────────
          // Starts the "signed up, never opened a role" clock in Resend
          // Automations. This is the entry point of the funnel: the org row is
          // the first durable thing a signup produces, and every later step
          // (post a role, receive an application, run an analysis) hangs off it.
          //
          // Fires for every organization a user creates, not just their first.
          // A second org is a second workspace that can stall on its own, and
          // the automation keys on the org id in the payload. `isFirstOrg`
          // separates the two cases for the copy: someone opening their third
          // workspace already knows what Reqcore is, and greeting them as a new
          // signup is the kind of detail that makes automated mail obvious.
          organizationHooks: {
            // Fires when a member row is created *outside* the invitation flow:
            // the founder's own row on organization creation, and admin-driven
            // addMember calls. Accepting an invitation does NOT reach this hook
            // — Better Auth calls afterAcceptInvitation there instead — so the
            // two paths are handled separately below.
            afterAddMember: async ({ member: added, user: joined }) => {
              await onMemberJoined({
                organizationId: added.organizationId,
                memberId: added.id,
                userId: joined.id,
                email: joined.email,
                role: added.role,
                // This hook is not handed the acting session, so we cannot name
                // who did the adding. A null actor renders as "System" rather
                // than misattributing the action to the person added.
                actorId: null,
                metadata: { joinMethod: "direct_add" },
              });
            },

            // The email-invitation path — the majority of joins, and until now
            // the only one that left no audit entry and never bound the grants
            // staged for the invited address (accept-invitation creates the
            // member row without firing afterAddMember).
            afterAcceptInvitation: async ({ invitation: accepted, member: added, user: joined }) => {
              await onMemberJoined({
                organizationId: added.organizationId,
                memberId: added.id,
                userId: joined.id,
                email: joined.email,
                role: added.role,
                // The invitee accepted for themselves; the inviter is recorded
                // in metadata so "who let this person in" is answerable.
                actorId: joined.id,
                metadata: {
                  joinMethod: "invitation",
                  invitationId: accepted.id,
                  invitedById: accepted.inviterId,
                  invitedEmail: accepted.email,
                },
              });
            },

            // Removal is the mirror image of the two hooks above: the member row
            // goes, and the row-level grants staged on it have to go with it.
            // Nothing in the schema does this — department_member and job_member
            // cascade on user and organization delete, not on losing membership
            // — so a stale grant would otherwise outlive the membership and be
            // picked straight back up by buildAccessContext() if the same person
            // were re-invited later, under a narrower org role than the grant.
            //
            // Better Auth fires this for /organization/remove-member only;
            // /organization/leave deletes the member row without any hook, so
            // that path is covered at the route (server/api/auth/[...all].ts).
            afterRemoveMember: async ({ member: removed, user: left, organization: org }) => {
              try {
                await revokeOrganizationGrants({
                  organizationId: removed.organizationId,
                  userId: removed.userId,
                  email: left.email,
                });
              } catch (error) {
                // The membership is already gone; failing the request now would
                // only make the caller retry a removal that cannot be repeated.
                logError("grants.revoke_on_remove_failed", {
                  organization_id: org.id,
                  user_id: removed.userId,
                  error_message: error instanceof Error ? error.message : String(error),
                });
              }
            },

            afterCreateOrganization: async ({ organization: org, user }) => {
              // Every organization needs its pipeline stages before it can hold
              // a single application (application.status is a foreign key into
              // them). Seed the defaults here, first, so nothing below can skip
              // it. listPipelineStages() also self-heals a missing set later,
              // but a failure here is still worth knowing about.
              try {
                await seedDefaultPipelineStages(db, org.id);
              } catch (error) {
                logError("pipeline_stages.seed_failed", {
                  organization_id: org.id,
                  error_message: error instanceof Error ? error.message : String(error),
                });
              }

              // The new org's own member row already exists here, so the
              // first-ever workspace counts 1. Counting memberships rather than
              // orgs created means someone invited into a colleague's workspace
              // before starting their own is not treated as brand new either.
              const [membership] = await db
                .select({ count: sql<number>`count(*)::int` })
                .from(schema.member)
                .where(eq(schema.member.userId, user.id));

              emitLifecycleEventInBackground({
                event: LIFECYCLE_EVENTS.orgCreated,
                email: user.email,
                organizationId: org.id,
                payload: {
                  organizationName: org.name,
                  organizationSlug: org.slug,
                  firstName: user.name?.split(" ")[0] ?? null,
                  isFirstOrg: (membership?.count ?? 1) <= 1,
                },
              });
            },

            // ── Whole-organization erasure ──────────────────────────────
            // Deleting an org cascades every row away, and `document.storageKey`
            // is the ONLY handle on the corresponding S3 object — so once the
            // rows are gone the CVs are unreachable but still stored. That is a
            // straightforward Art. 17 failure, so wipe the org's object prefixes
            // here. Server-generated keys are `{orgId}/…` (candidate documents
            // and candidate-message attachments), `career-page/{orgId}/…` and
            // `organization/{orgId}/…` (the org's profile picture).
            //
            // Runs after the delete commits: an S3 failure must not leave a
            // half-deleted org, and prefix deletion is idempotent, so the
            // operator can re-run it from the residue in the logs.
            afterDeleteOrganization: async ({ organization: org }) => {
              for (const prefix of [`${org.id}/`, `career-page/${org.id}/`, `organization/${org.id}/`]) {
                try {
                  const { deleted, failedKeys } = await deleteS3Prefix(prefix);
                  logInfo("organization.s3_prefix_erased", {
                    organization_id: org.id,
                    prefix,
                    objects_deleted: deleted,
                    objects_failed: failedKeys.length,
                  });
                  if (failedKeys.length > 0) {
                    // Keys are logged so an operator can finish the job by hand.
                    logError("organization.s3_prefix_erase_incomplete", {
                      organization_id: org.id,
                      prefix,
                      failed_keys: failedKeys.slice(0, 50).join(","),
                      failed_count: failedKeys.length,
                    });
                  }
                }
                catch (err) {
                  logError("organization.s3_prefix_erase_failed", {
                    organization_id: org.id,
                    prefix,
                    error_message: err instanceof Error ? err.message : String(err),
                  });
                }
              }
            },
          },

          // ── Organization creation cap ───────────────────────────
          // Two limits, resolved together in getOrganizationLimitStatus:
          //   1. Plan — one owned workspace on every tier without `multiOrg`
          //      (ORGANIZATION_LIMIT_WITHOUT_MULTI_ORG). A second org is
          //      otherwise a second set of open-role slots, so this is where
          //      "book a demo" belongs.
          //   2. Abuse ceiling — OUTBOUND_LIMITS.maxOrganizationsPerUser on every
          //      tier, from the invitation-spam incident (throwaway orgs).
          //
          // Both count orgs the user OWNS, not orgs they belong to: this hook
          // replaces Better Auth's numeric form, which counts memberships and
          // would make an invitation into someone else's workspace consume your
          // own allowance. Joining orgs stays unrestricted either way.
          //
          // The contract is inverted from the numeric form: return `true` to mean
          // "limit reached, refuse". Throwing here surfaces our own message in
          // place of Better Auth's generic one, the same way invitationLimit does.
          organizationLimit: async (user) => {
            // The instance operator provisions demo workspaces for prospects
            // through the founder console and then hands ownership over, so
            // the per-user workspace cap would block exactly the work the
            // console exists for. Verified-allowlist only — see founder.ts.
            if (isFounderUser(user, founderAllowlist())) return false;
            const status = await getOrganizationLimitStatus(user.id);
            if (status.canCreate) return false;
            if (status.reason === "plan-limit") {
              throw new APIError("FORBIDDEN", {
                message:
                  "Your plan includes one workspace. Book a demo and we'll set up the next one with you.",
                code: "PLAN_ORGANIZATION_LIMIT",
              });
            }
            return true;
          },

          // Two caps on invitations, enforced when each invite is created:
          //   1. Pending-per-org ceiling (the returned number) — Better
          //      Auth refuses the invite once that many are pending.
          //   2. Per-org hourly rate — we count invitation emails sent in the
          //      last hour and refuse with 429 before returning the cap.
          // Together with send-time email verification and the 48h expiry,
          // this bounds how much mail one org can relay.
          //
          // Better Auth never runs this hook for a `resend: true` invitation —
          // that branch returns early — so the hourly cap is *also* enforced at
          // the HTTP boundary in server/api/auth/[...all].ts. This hook remains
          // the enforcement point for server-side auth.api.createInvitation()
          // calls (server/utils/grants.ts), which never reach that route.
          invitationLimit: async ({ organization }) => {
            const sent = await countRecentInvitationSends(organization.id);
            if (sent >= OUTBOUND_LIMITS.orgInvitesPerHour) {
              throw new APIError("TOO_MANY_REQUESTS", {
                message:
                  "This organization has sent too many invitations in the past hour. Please try again later.",
              });
            }
            return OUTBOUND_LIMITS.pendingInvitesPerOrg;
          },

          // ── Invitations are not an identity claim ───────────────
          // Better Auth defaults this to `false` whenever invitation ids are
          // its own opaque UUIDs, which is our case. With deferred verification
          // (requireBeforeSignIn: false) that combination means anyone who is
          // forwarded an invite link can sign up as the invitee's address
          // without ever proving they own the mailbox, accept in their place,
          // and pick up the hiring-team and department rows bindPendingGrants
          // staged for that address. Requiring verification makes the invited
          // address the thing that must be proven, which is the only claim the
          // invitation ever made.
          requireEmailVerificationOnInvitation: true,

          // Cancel stale invitations when a new one is sent to the same email.
          cancelPendingInvitationsOnReInvite: true,
          // 48 hours — the send-rate cap derives an invitation's last send time
          // from expiresAt minus this value, so the two must stay in sync.
          invitationExpiresIn: ORG_INVITATION_EXPIRES_IN_SECONDS,
        }),

        // ── OIDC SSO (Keycloak, Authentik, Authelia, Okta, Azure AD, etc.) ──
        // Activated only when all three OIDC env vars are set.
        // Uses better-auth's genericOAuth plugin with OIDC discovery.
        ...(env.OIDC_CLIENT_ID &&
        env.OIDC_CLIENT_SECRET &&
        env.OIDC_DISCOVERY_URL
          ? [
              genericOAuth({
                config: [
                  {
                    providerId: "oidc",
                    clientId: env.OIDC_CLIENT_ID,
                    clientSecret: env.OIDC_CLIENT_SECRET,
                    discoveryUrl: env.OIDC_DISCOVERY_URL,
                    scopes: ["openid", "email", "profile"],
                    pkce: true,
                    // Renamed from requireIssuerValidation in better-auth 1.7: refuse to
                    // register the provider unless discovery yields issuer + JWKS, so ID
                    // tokens are always signature- and issuer-verified.
                    requireIdTokenVerification: true,
                    // better-auth 1.7 moved the generic OAuth callback to the
                    // core /callback/:id route. Keep advertising the old URI so
                    // operators don't have to reconfigure their IdP;
                    // server/api/auth/oauth2/callback/[providerId].get.ts
                    // forwards it to the new route.
                    redirectURI: `${baseURL}/api/auth/oauth2/callback/oidc`,
                    async mapProfileToUser(profile) {
                      if (!profile.email) {
                        throw new Error(
                          "Email is required but was not provided by the identity provider. Ensure the 'email' scope is granted and the user has a verified email.",
                        );
                      }
                      return {
                        name: String(
                          profile.name ||
                          [profile.given_name, profile.family_name]
                            .filter(Boolean)
                            .join(" ") ||
                          profile.preferred_username ||
                          profile.email,
                        ),
                        email: profile.email,
                        image:
                          typeof profile.picture === "string"
                            ? profile.picture
                            : undefined,
                      };
                    },
                  },
                ],
              }),
            ]
          : []),

        // ── Enterprise SSO (per-organization OIDC, cloud-hosted) ─────────
        // Each organization can register their own Identity Provider (Okta,
        // Azure AD, Google Workspace, etc.). Users are auto-provisioned into
        // the linked organization on first SSO login.
        sso({
          // Auto-provision SSO users into the linked organization
          organizationProvisioning: {
            disabled: false,
            defaultRole: "member",
          },
          // Run provisioning on every login to keep profile data in sync
          provisionUserOnEveryLogin: true,
          provisionUser: async ({ user, userInfo }) => {
            // Sync name/image from IdP on each login
            if (userInfo.name || userInfo.image) {
              await db
                .update(schema.user)
                .set({
                  ...(userInfo.name ? { name: userInfo.name } : {}),
                  ...(userInfo.image ? { image: userInfo.image } : {}),
                  updatedAt: new Date(),
                })
                .where(eq(schema.user.id, user.id));
            }
          },
        }),

        // ── Stripe Billing (org-scoped subscriptions) ───────────────────
        // Enabled only when all Stripe billing env vars are set. Provides
        // Stripe-hosted Checkout, the Customer Portal, and signature-verified
        // webhooks at /api/auth/stripe/webhook (handled by the auth catch-all).
        ...(stripeBillingConfigured
          ? [
              stripePlugin({
                stripeClient: new Stripe(env.STRIPE_SECRET_KEY!),
                stripeWebhookSecret: env.STRIPE_WEBHOOK_SECRET!,
                // Customer is created lazily at first checkout, not on sign-up.
                createCustomerOnSignUp: false,
                // Bill the organization, not the individual member, so billing
                // survives membership changes.
                organization: { enabled: true },
                subscription: {
                  enabled: true,
                  plans: buildStripePlans(env),
                  // Let customers redeem Dashboard-managed promotion codes in
                  // Checkout, and forward the Endorsely affiliate referral (when
                  // present) so the sale is attributed to the referring affiliate.
                  getCheckoutSessionParams: (_data, request) => {
                    const endorselyReferral = readEndorselyReferral(request);
                    return {
                      params: {
                        allow_promotion_codes: true,
                        ...(endorselyReferral
                          ? { metadata: { endorsely_referral: endorselyReferral } }
                          : {}),
                      },
                    };
                  },
                  // Subscriptions are referenced by organization id; only
                  // members (owner/admin for mutations) of that org may act.
                  authorizeReference: async ({ user, referenceId, action }) =>
                    authorizeOrgBilling({
                      userId: user.id,
                      referenceId,
                      action,
                    }),
                },
              }),
            ]
          : []),
      ],
    }) as unknown as Auth;
  }
  return _auth!;
}

/**
 * Lazily-initialized Better Auth instance.
 * The auth configuration is created on first property access — not at import time.
 * This prevents build-time prerendering from failing when BETTER_AUTH_SECRET
 * and BETTER_AUTH_URL aren't available.
 */
/**
 * Normalise a country value coming from sign-up or `updateUser`. Empty values
 * clear the field (null); anything else must be a known ISO alpha-2 code.
 */
function validateUserCountryInput(value: unknown): string | null {
  const code = normalizeCountryCode(value);
  if (code === null) return null;
  if (!isKnownCountryCode(code)) {
    throw new APIError("BAD_REQUEST", {
      code: "INVALID_COUNTRY",
      message: "Please choose a country from the list.",
    });
  }
  return code;
}

export const auth: Auth = new Proxy({} as Auth, {
  get(_, prop) {
    const instance = getAuth();
    const value = (instance as Record<string | symbol, unknown>)[prop];
    return typeof value === "function"
      ? (value as Function).bind(instance)
      : value;
  },
});
