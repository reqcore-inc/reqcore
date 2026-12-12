# Reqcore — Feature List

A complete, hierarchical inventory of what Reqcore does today, derived from the
codebase (pages, API routes, database schema, shared domain modules) rather than
from marketing copy.

**Legend**

- `EE` — implemented in the commercial `ee/` layer (not AGPLv3 core)
- `PLAN` — gated by a plan entitlement (`PlanFeature` in `shared/billing.ts`)
- `WIP` — on the current branch, not yet merged to `main`

Last compiled: 2026-09-06, against branch `feat/profesional-career-page`.

---

## 1. Jobs and Roles

- **Job lifecycle**
  - Draft → open → closed → archived status flow
  - Job creation wizard, duplication of an existing job (`shared/job-duplicate.ts`)
  - Job deletion, plus a dedicated "test job" marker and one-click cleanup
  - Active-role limit enforced per plan (Free 1, Start 3, Team 12, Enterprise unlimited), plus bought role packs
- **Job attributes**
  - Employment type (full-time, part-time, contract, temporary, internship, volunteer, etc.)
  - Experience level: junior, mid, senior, lead
  - Compensation: min/max, currency, salary unit (year/month/week/day/hour)
  - Position percentage (1–100%) and number of openings (1–10 000)
  - Structured location with country/region search (`server/utils/geo`) and remote-work flags
  - Department assignment, markdown job description with a rich editor
- **Job visibility**
  - `public` (listed and indexed), `unlisted` (link only), `internal` (signed-in members only)
  - Per-job visibility badge across the dashboard
- **Job kinds**
  - Standard roles
  - **Open applications** — a permanent "apply without a role" job kind with its own slug suffix, interest areas, response-time promise, localized copy, and an auto-acknowledgement template
- **Job import**
  - Import a live posting from FINN by URL, including logo import (`server/utils/finnImport.ts`)
  - AI-assisted parsing of the imported ad into structured job fields
- **Job pages**
  - Two designs: `classic` and `premium` (photo hero + facts + about + embedded form)
  - Per-job page builder with hero image positioning and section blocks
  - `JobPosting` structured data, sitemap entries, and an XML job-board feed for syndication
  - Syndication safety: preview/localhost/development hosts are blocked from external boards

## 2. Application Intake

- **Public job board** — `/jobs`, `/jobs/:slug`, apply page, confirmation page, per-job privacy notice
- **Application form builder**
  - Nine question types: short text, long text, single select, multi select, number, date, URL, checkbox, file upload
  - Required/optional flags, drag-to-reorder, live preview
  - Required documents (CV, cover letter, portfolio) with per-job configuration
  - Import a question set from another job or from a template
  - AI-generated screening questions, with a generation-mode chooser and protected-trait warnings
- **Public application submission**
  - Candidate deduplication against the existing pool
  - Secure document upload with MIME/filename validation and size limits
  - Source attribution captured at submit time
  - Rate limiting, disposable-email-domain blocking, and abuse limits
  - Candidate-facing confirmation page and privacy notice versioning
- **Application rules**
  - Ordered rules that route applications automatically from objective screening answers
  - Rich operator set per question type (equality, contains, one-of, includes-any/all/none, numeric comparisons, date before/after/on, boolean, answered/unanswered, provided/missing)
  - Match all / match any, target any pipeline stage or reject
  - Manual re-run over existing applications
  - AI-assisted rule generation with a compliance check that refuses protected attributes
- **Bulk intake**
  - CSV candidate import with column mapping, review step, and commit
  - PDF/DOC/DOCX drag-and-drop candidate creation with AI CV extraction
  - Per-job import view as well as an org-wide one

## 3. Candidates, Applications, and Pipeline

- **Candidate pool**
  - Org-wide candidate list, candidate detail page and drawer
  - Manual candidate creation, editing, deletion
  - Attach a candidate to a job (apply-on-behalf)
- **Application tracking**
  - Application list, detail page, and detail drawer with tabbed sections
  - Kanban pipeline board per job
  - Per-recruiter read receipts, so the dashboard can surface only applications that still need attention
- **Pipeline configuration**
  - Org-level configurable stages (default: new → screening → interview → offer → hired/rejected)
  - Stage categories, reordering, create/rename/delete
  - Per-job pipeline customization and reset to the org default
  - Validated status transitions
- **Views and filtering**
  - Search, filter drawer, configurable columns
  - Saved views per user, shared view menu
  - Sorting and keyboard-friendly navigation
- **Custom properties**
  - Candidate- and application-scoped property definitions (org-wide or job-scoped)
  - Types: text, number (plain/percent/currency), checkbox, date, select, multi-select, file
  - Colored select options, display ordering, filter operators (equals, contains, in, isEmpty, isNotEmpty)
  - Rendered in tables, detail panes, and filters
- **Bulk actions**
  - Bulk stage moves (up to 200), shift-click range select
  - Bulk email to up to 50 recipients with variable substitution
  - Per-item skip reasons and batch-stopping conditions
- **Anonymous screening**
  - Identity masking (alias, masked name, masked document names) for pre-shortlist stages
  - Anonymous badge and screening card in the UI
- **Documents**
  - Private S3-compatible storage with an enforced private bucket policy
  - Server-proxied authenticated preview (PDF streaming) and download
  - PDF/DOC/DOCX resume parsing, re-parsing, parse-all, and visible failure handling

## 4. AI Screening and Scoring

- **Scoring criteria**
  - Recruiter-defined criteria with configurable weights per job
  - AI-generated criteria suggestions from the job description
- **Analysis runs**
  - Manual single-application analysis
  - Bulk "analyze all" for a job
  - Automatic scoring on apply
  - Run history with provider, model, latency, and status metadata
- **Score presentation**
  - Composite score plus per-criterion breakdown
  - Evidence quotes, confidence, strengths, and gaps per criterion
  - Score breakdown component on the application detail view; scores are overridable by the team
- **Providers and keys**
  - Managed platform AI (metered per org)
  - Bring-your-own-key `PLAN` for OpenAI, Anthropic, Google Gemini, OpenRouter, and any OpenAI-compatible/local endpoint
  - Multiple named AI configurations per org, default selection, connection test
  - Endpoint safety checks (SSRF-guarded custom endpoints), encrypted key storage
  - AI spend budgets, credit accounting, usage events, and in-product usage meters
- **Other AI-assisted surfaces**
  - CV extraction into structured candidate fields
  - Career-page content generation
  - Multilingual social share copy for job promotion
  - Screening-question generation
  - Application-rule generation

## 5. AI Assistant (Chatbot)

- **Conversational assistant** scoped to an org or a single job `PLAN` (all plans; Free is turn-limited)
- **Tool access** — the assistant can call: list pipeline stages, list jobs, get job, list applications, search candidates, get candidate, read resume, get application scores, list attachments, read attachment
- **Tenant safety** — every tool call re-checks org and job scope; no bypass of permissions
- **Custom agents** — user-defined assistant agents with their own instructions, managed in a modal picker
- **Conversation management** — folders, rename, delete, conversation list, sources panel showing what the answer was grounded in
- **Model selection** — catalogue across Anthropic, OpenAI, Google, and xAI with cost tiers, intelligence indicator, and credit multipliers; Free is pinned to one low-cost model
- **File upload** into a conversation, plus per-user preferences and retention rules
- **Quota** — lifetime prompt allowance on Free with an upsell card; uncapped on BYOK

## 6. Interviews

- **Scheduling**
  - Types: phone, video, in-person, panel, technical, take-home
  - Statuses: scheduled, completed, cancelled, no-show
  - Schedule sidebar, interview list, interview detail page
  - Interview templates (create, edit, list) for repeatable formats
- **Candidate-facing flow**
  - Interview invitation email with ICS calendar attachment
  - Public confirm / reschedule / decline pages (`/interview/respond`)
  - Self-service booking requests: recruiter offers slots, candidate books at `/interview/book`
  - Booking-request lifecycle: open, booked, declined, cancelled, expired
  - Delivery state and retry visibility on failed sends
- **Scorecards**
  - Reusable scorecard templates with criteria and presets
  - Configurable rating scale (2–10 points) with custom labels
  - Recommendation values: strong no, no, yes, strong yes
  - Blind scoring — panel ratings hidden until reveal
  - Per-interviewer and panel scorecards, side-by-side comparison view
- **Calendar sync** `PLAN`
  - Google Calendar and Microsoft 365 (Outlook) OAuth connect/disconnect
  - Two-way webhooks with automatic renewal

## 7. Candidate Communication

- **Two-way conversations** `EE` `PLAN`
  - Candidate messaging panel on the application view
  - Standalone hosted inbox, plus a per-job inbox
  - Attachments on both directions, with authenticated download
  - Bulk email modal to a filtered set of candidates
  - Read tracking, allowance metering (Free is capped at five started conversations), and an upgrade prompt
  - Inbound/outbound delivery via Resend, with a webhook for bounces and complaints
- **Email templates** — org-level templates, create/edit/delete, variable substitution
- **Email suppression** — bounce and complaint handling with a suppression list
- **Recruiter notifications**
  - Event types: candidate replied, new applicant, interview response
  - Per-event delivery mode: instant, digest, or off
  - Notification outbox with a dispatch worker and delivery-status tracking
- **Lifecycle emails** — verification, password reset, invitations, and org events

## 8. Career Site

- **Per-org career page** `PLAN` (available on every plan)
  - Public route `/career/:slug` plus a public team-member route `/career/:slug/team/:handle`
  - Draft / publish workflow with a discardable draft
- **Page builder rails** — outline, inspector, design panel, settings, media library
  - Section types: hero, about, values, stats, perks, gallery, video, testimonials, jobs, open application, team, CTA
  - Job-page-only sections: description, company, form
  - Template picker to start from a preset layout
  - Media library with upload, edit, delete, and an in-app image editor (crop/position)
- **Theming**
  - Presets: corporate, minimal, bold, warm
  - Light/dark appearance, font family (sans, serif, grotesk), corner radius (sharp, soft, round)
  - Brand accent colour, logo style (mark+name, wordmark, name), logo scale and backdrop styles
  - 32 curated icons for values and perks blocks
- **Team profiles**
  - Member profiles with handle, bio, photo, and social links (LinkedIn, GitHub, X, Instagram, website)
  - Public team section rendered from the members' own profiles
  - Reserved handles and per-field limits
- **Custom domains** `EE` `PLAN`
  - Serve the career site from the org's own domain
  - DNS verification, provider integration, probing, and a manual fallback path
- **AI generation** — draft a career page from the organization's own description

## 9. Sourcing, Promotion, and Referrals

- **Tracking links**
  - Create trackable campaign links per job with a short code
  - Redirect endpoint `/api/public/track/:code` with attribution capture
  - Per-link statistics and an org-wide source-tracking dashboard
- **Source analytics** `EE` `PLAN` — attribution reporting by channel
  - Recognized channels include LinkedIn, Indeed, Glassdoor, ZipRecruiter, Monster, Handshake, AngelList/Wellfound, Dice, Stack Overflow, We Work Remotely, Remote OK, Built In, Hired, Lever, Jooble, Adzuna, Careerjet, Jobsora, Jora, WhatJobs, plus social, email, event, agency, referral, direct, and custom
- **Job promotion** — AI-generated multilingual share copy for social channels
- **Employee referrals**
  - Referrer registry with double opt-in invitations, no seat required
  - Per-employee referral page reached by a signed link (`/refer/:token`)
  - Automatic attribution to the referring employee, configurable attribution window (7–730 days)
  - Referral status tracking with coarse public status shown back to the referrer
  - Bonus eligibility: none, pending, eligible, paid, void, with a configurable reward delay
  - Referral settings, stats dashboard, and daily submission limits
- **Talent bank**
  - Apply-time opt-in consent with a configurable retention window (3–36 months, default 12)
  - Public consent management page at `/talent-bank/:token`
  - Expiry, expiring-soon reminders, and consent extension
  - Keyword-and-recency match scoring to surface banked candidates for a new job
  - Per-job talent-bank panel and browse permissions by role

## 10. Collaboration and Access

- **Organizations**
  - Multi-tenant isolation on every query
  - Org switcher, org settings, org search and discovery
  - Organization profile picture with crop editor, shown in the switcher and used as the career-page logo fallback
  - Free-tier limit of one owned organization
- **Members and roles**
  - Better Auth organization roles: owner, admin, member
  - Fine-grained permission statements across organization, job, candidate, application, document, comment, interview, email template, candidate message, activity log, scoring, AI config, source tracking, pipeline stage, referral, scorecard, and department
- **Joining an organization**
  - Email invitations with an accept page
  - Reusable invite links (`/join/:token`) with revocation
  - Join requests with approve/reject
- **Departments and hiring teams** `PLAN` `WIP`
  - Hierarchical departments (up to 6 levels) with head, recruiter, and viewer roles
  - Per-job hiring team with hiring manager, recruiter, coordinator, and interviewer roles
  - Job actions derived from roles: view, evaluate, schedule, decide, manage, approve
  - Job visibility modes: everyone vs. assigned-only
- **Comments** — threaded team comments on candidates, applications, and jobs
- **Timelines**
  - Per-candidate timeline including system-generated status changes
  - Org-wide activity timeline `PLAN`
  - Org-wide audit log `EE` `PLAN`

## 10a. Awards (post-decision management) `PLAN`

Switched on per organization in Settings → Awards; a recruiting workspace sees it as offers and check-ins, a grants workspace as awards and reports (`shared/awards.ts`).

- **Award record** per application in a "hired" stage: amount (integer minor units), currency, period, purpose, recipient organisation, contact email; draft → active → closed / cancelled
- **Payment schedule** — tracked, never paid out: instalments, split helper, approve / mark paid with the org's own accounting reference, payments that wait for a report's approval. No money moves through Reqcore and no bank details are stored
- **Agreements and amendments** with a built-in electronic signature: drafted from an org template with merge fields, text frozen and SHA-256 hashed on send, recipient signs in their portal (typed name, consent, time, IP, user agent), organization countersigns, void with reason, printable signature record
- **Reports** (interim, final, other) with editable questions, recipient autosave, file uploads (25 MB, type checked from bytes), submit, request changes, approve, waive
- **Recipient portal** at `/award/:token` — no account; signed 60-day links, fresh link on expiry, revocable
- **Reminders** 14 and 3 days before, on the day, and 1 and 2 weeks after a report's due date (daily task, idempotent)
- **Closeout** checklist with blocking checks (unsigned agreements, open reports, open payments) and warnings
- **Awards overview** with paid/outstanding, next report, review queue and CSV export
- Included in candidate erasure, GDPR export and retention (an open award keeps its recipient's data)

## 11. Analytics and Reporting

- **Dashboard** — org stats, queues for applications needing attention, unanswered replies
- **Application analytics** — volume, stage distribution, and conversion views
- **Candidate analytics** — pool composition panel
- **AI analysis dashboard** `EE` `PLAN` — provider health, scoring volume, and cost
- **Source analytics** `EE` `PLAN` — see §9
- **Shared analytics UI kit** — stat tiles, trend cards, breakdown cards, range picker

## 12. Authentication and Security

- **Authentication**
  - Email/password sign-up and sign-in with email verification
  - Forgot-password and reset-password flows
  - Social sign-in providers (configurable)
  - Enterprise OIDC/SAML SSO provider registration `EE` `PLAN`
  - Session controls
- **Authorization**
  - Centralized `requirePermission` / `requireJobAccess` guards on every endpoint
  - Access-control roles defined once in `shared/permissions.ts` and `shared/access.ts`
- **Hardening**
  - Nonce-based CSP and security headers
  - IP-based sliding-window rate limiting on public endpoints
  - Private object storage with server-proxied access only
  - Filename sanitization and MIME allowlists
  - Encrypted AI provider keys
  - Egress hardening on custom AI endpoints
  - `pg_dump` environment allowlist so backups cannot leak secrets

## 13. Privacy and Compliance

- **Candidate rights**
  - Data export per candidate (GDPR Art. 15/20), available on every plan by design
  - Correction, quarantine, and restoration
  - Permanent erasure across both database rows and object storage
- **Retention**
  - Configurable retention windows with active/expiring/expired/exempt states
  - Legal holds that exempt a record from purge
  - Scheduled retention cleanup with an admin review endpoint and a retention audit trail
- **Consent and notices**
  - Cookie consent banner with granular choices
  - Versioned candidate privacy notices attached to each application
  - Versioned legal documents with an acceptance gate at signup and sign-in
  - Sub-processor notice delivery tracking
- **Analytics privacy** — PostHog behind a first-party reverse proxy, consent-aware

## 14. Billing and Plans

- **Tiers** — Free (1 open role), Start (3), Team (12), Enterprise (unlimited), plus the retired Scale (24) and legacy Grandfathered (8) tiers, which are honoured for their existing subscribers but no longer sold. Plan ids in the database stay `solo` / `team` / `agency`; Start / Team / Enterprise are display names
- **Role packs** — extra concurrent-role slots sold on top of a tier's cap (+3 on Start, +6 on Team, two packs max), provisioned per subscription (`subscription.extra_role_slots`, `npm run plan:set -- <org> solo --packs=1`)
- **Sales-led model** — self-serve checkout is disabled server-side; paid plans are provisioned after a booked demo. Existing subscribers keep the Stripe Customer Portal for invoices, card changes, and cancellation
- **Entitlements** (`PlanFeature`) — interviews, candidate messaging, career page, custom domain, calendar, source analytics, activity timeline, AI analytics, SSO, audit log, BYOK, chatbot, departments, anonymous screening, assistant model choice, multiple organizations, white-labelled public pages
- **Free allowances** — 50 lifetime platform-funded analyses, 20 assistant prompts, 5 started candidate conversations, 1 open role
- **One workspace** below Enterprise — a second owned organization is the `multiOrg` entitlement
- **Reqcore branding** — Free and Start career, job, apply, confirmation and privacy pages carry "Powered by Reqcore"; removing it is the `whiteLabel` entitlement (Team and up)
- **Upsell signals** — every plan refusal (role cap, free AI runs, assistant prompts, candidate conversations) emits a `billing upsell_signal` PostHog event with the org group, for same-day follow-up
- **Usage surfaces** — in-product usage meters, feature-lock cards, job-limit and preview upsell modals, book-a-demo CTAs

## 15. Onboarding and In-Product Guidance

- Organization creation and welcome flow (`/onboarding/create-org`, `/onboarding/welcome`)
- Onboarding survey with a dashboard banner
- Sample job and sample-applicant generation for evaluation
- Demo accounts, demo showcase, and a fresh-signup demo path
- Public pricing page (prices intentionally hidden), roadmap page, and a markdown-driven blog
- In-app feedback modal
- Read-only preview mode for shared demo environments
- Recruiting empty states throughout the dashboard

## 16. Internationalization

- Six interface locales: English, Spanish, French, German, Norwegian Bokmål, Vietnamese (some partial)
- Localized routes and a language switcher
- Per-org content language for candidate-facing email and page copy
- Localized open-application copy and share-copy generation
- Country/region data and geo search for job locations
- Weblate integration for translation management

## 17. Platform Operations and Self-Hosting

- **Deployment**
  - Docker Compose reference stack (app + PostgreSQL 16 + S3-compatible storage)
  - Pre-built container image and a version-pinned release bundle
  - Automatic migrations on startup, with a migration ledger
  - `setup.sh` secret generation
  - Single-node topology (rate-limit state and schedulers are in-process)
- **`reqcorectl` CLI** — `status`, `doctor`, `backup`, `restore`, `logs`, `version`, plus install/update/rollback/verify/license paths
- **In-app updates page** — installed vs. latest version check, changelog, one-click backup and update, system status
- **Health endpoints** — `/api/health` and `/api/ready` (ready stays 503 until DB, storage, and migrations all check out)
- **Scheduled jobs** — notification dispatch, retention cleanup, calendar webhook renewal, job-feed fetches
- **Observability** — structured logging, PostHog server-side capture with a filtered error hook, AI observability
- **Testing** — unit tests (Vitest), security tests, and Playwright critical-flow coverage with CI validation

## 18. Licensing Boundary

- **AGPLv3 core** — jobs, candidates, applications, pipeline, documents, public job and application pages, career-page foundation, resume parsing, scoring criteria, AI analysis, matching evidence, the assistant, interviews, privacy tooling, and the underlying activity/source data
- **Commercial `ee/` layer** — candidate-conversation delivery, standalone inbox and attachments, career-page custom domains, org-wide audit log, source and AI analytics endpoints, and SSO provider management
- The intake → scoring → shortlist path never depends on `ee/`; candidate messaging and interview-email delivery do cross the boundary
