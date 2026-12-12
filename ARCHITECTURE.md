# Reqcore — System Architecture

## Overview

Reqcore is a **Nuxt 4** full-stack application following a monolithic architecture with clear separation between client (`app/`) and server (`server/`) code. Reqcore is open-source and self-hostable; Docker Compose is the reference deployment path for running the app with Postgres and S3-compatible object storage.

## Technology Stack

| Layer | Technology | Purpose |
|-------|-----------|---------|
| Framework | Nuxt 4 (Vue 3 + Nitro) | Full-stack SSR application |
| Styling | Tailwind CSS v4 (`@tailwindcss/vite`) | Utility-first CSS framework |
| Icons | `lucide-vue-next` | Tree-shakeable icon library |
| Database | PostgreSQL 16 | Persistent data storage |
| ORM | Drizzle ORM + postgres.js | Type-safe database access |
| Authentication | Better Auth | User management, sessions, OAuth |
| Multi-Tenancy | Better Auth Organization plugin | Org-based data isolation |
| Object Storage | S3-compatible (Railway Buckets / MinIO) | Resume/document storage |
| Validation | Zod v4 | Schema validation (server + client) |
| SEO | `@nuxtjs/seo` (Sitemap, Robots, Schema.org, SEO Utils, Site Config) | Search engine optimization, structured data |
| Content | `@nuxt/content` v3 | Markdown blog engine with typed collections |
| Infrastructure | Docker Compose (local dev) | Local Postgres, MinIO, Adminer |
| Hosting | Docker Compose / Railway-compatible platforms | Self-hosted or managed deployment |
| CDN | Cloudflare (Free) | DNS, DDoS protection, edge caching |

## Directory Structure

```
reqcore/
├── app/                          # Client source (Nuxt 4 srcDir)
│   ├── app.vue                   # Root component
│   ├── assets/
│   │   └── css/main.css           # Tailwind CSS entry point + @theme tokens
│   ├── components/               # Auto-imported Vue components
│   │   ├── AppSidebar.vue        # Main sidebar with dynamic job context nav
│   │   ├── CareerSite*.vue       # Career site renderer + section blocks (public page and builder preview)
│   │   ├── PublicJobPremiumPage.vue # Premium job page design: photo hero + facts + about + embedded form, in the career theme
│   │   └── CareerBuilder*.vue    # Career page builder rails: outline, inspector, design, settings, media
│   ├── composables/              # Auto-imported composables (useXxx)
│   ├── layouts/                  # Layout components
│   │   ├── dashboard.vue         # Sidebar + full-width main (pages set own max-w + mx-auto)
│   │   ├── auth.vue              # Centered card for sign-in/sign-up
│   │   └── public.vue            # Simple header/footer for public pages
│   ├── middleware/                # Client-side route middleware
│   ├── pages/                    # File-based routing
│   │   ├── index.vue             # Public landing page (dark theme)
│   │   ├── roadmap.vue           # Public roadmap (horizontal timeline)
│   │   ├── blog/
│   │   │   ├── index.vue         # Blog listing (dark theme)
│   │   │   └── [...slug].vue     # Blog article detail (dark theme, prose)
│   │   ├── dashboard/
│   │   │   └── jobs/
│   │   │       └── [id]/
│   │   │           ├── index.vue          # Job overview
│   │   │           ├── pipeline.vue       # Kanban board (full width)
│   │   │           ├── candidates.vue     # Data table with detail sidebar
│   │   │           └── application-form.vue # Questions + shareable link
│   ├── plugins/                  # Client-side Nuxt plugins
│   └── utils/                    # Auto-imported utilities
│       └── auth-client.ts        # Better Auth Vue client
├── server/                       # Nitro server (at project root)
│   ├── api/                      # API routes (/api/*)
│   │   ├── auth/[...all].ts      # Better Auth catch-all
│   │   ├── jobs/                 # Authenticated job CRUD + questions
│   │   │   ├── [id].get.ts       # GET /api/jobs/:id
│   │   │   └── [id]/questions/   # Custom question management
│   │   ├── documents/                # Document access endpoints
│   │   │   ├── [id].delete.ts        # DELETE /api/documents/:id
│   │   │   └── [id]/
│   │   │       ├── download.get.ts    # GET /api/documents/:id/download (server-proxied)
│   │   │       └── preview.get.ts     # GET /api/documents/:id/preview (PDF streaming)
│   │   ├── career-page/          # Career page builder (settings, draft, publish, media library)
│   │   ├── public/career-page/   # Public career site payload + image streaming
│   │   └── public/jobs/          # Unauthenticated public job board
│   │       ├── index.get.ts      # GET /api/public/jobs (list open jobs)
│   │       ├── [slug].get.ts     # GET /api/public/jobs/:slug
│   │       └── [slug]/
│   │           └── apply.post.ts # POST /api/public/jobs/:slug/apply
│   ├── database/
│   │   ├── schema/               # Drizzle ORM table definitions
│   │   │   ├── app.ts            # Domain tables (job, candidate, etc.)
│   │   │   ├── auth.ts           # Better Auth tables (DO NOT MODIFY)
│   │   │   └── index.ts          # Re-exports all schemas
│   │   └── migrations/           # Generated SQL migrations
│   ├── middleware/                # Global server middleware
│   ├── plugins/
│   │   ├── migrations.ts         # Auto-apply migrations on startup
│   │   ├── posthog.ts            # PostHog server-side capture + filtered error hook
│   │   └── s3-bucket.ts          # Ensure S3 bucket exists + enforce private policy
│   └── utils/                    # Auto-imported server utilities
│       ├── auth.ts               # Better Auth instance
│       ├── db.ts                 # Drizzle client + connection pool
│       ├── env.ts                # Zod-validated environment variables
│       ├── requireAuth.ts        # Auth guard (throws 401/403)
│       ├── s3.ts                 # S3/MinIO client, upload, delete, bucket policy
│       ├── slugify.ts            # URL slug generation for public job pages
│       ├── rateLimit.ts          # IP-based sliding window rate limiter (in-memory, single-instance)
│       ├── pgDumpEnv.ts          # Allowlist of env vars passed to pg_dump (no secret leak)
│       └── schemas/              # Shared Zod validation schemas
│           ├── document.ts       # MIME types, file limits, sanitizeFilename()
│           ├── job.ts            # Job create/update schemas
│           ├── candidate.ts      # Candidate schemas
│           └── application.ts    # Application schemas
├── content/                      # Markdown content (@nuxt/content v3)
│   └── blog/                     # Blog articles (*.md with YAML frontmatter)
├── ee/                           # Enterprise Edition — separate license (see ee/LICENSE), a Nuxt layer merged in via `extends`
├── public/                       # Static assets
├── docker-compose.yml            # Postgres + MinIO + Adminer
├── drizzle.config.ts             # Drizzle Kit configuration
├── content.config.ts             # Nuxt Content collection definitions
├── nuxt.config.ts                # Nuxt configuration
└── package.json                  # npm dependencies
```

## Architecture Diagram

```
┌─────────────────────────────────────────────────────┐
│                    Browser                           │
│  ┌──────────────────────────────────────────────┐   │
│  │  Nuxt App (Vue 3 + SSR)                      │   │
│  │  • Pages / Components / Composables          │   │
│  │  • Better Auth Vue Client (authClient)       │   │
│  │  • useFetch / $fetch → /api/*                │   │
│  └──────────────────┬───────────────────────────┘   │
└─────────────────────┼───────────────────────────────┘
                      │ HTTPS
┌─────────────────────┼───────────────────────────────┐
│  Cloudflare CDN     │                                │
│  • DNS (CNAME → Railway domain)                     │
│  • DDoS protection, edge caching                    │
│  • AI bot blocking                                  │
└─────────────────────┼───────────────────────────────┘
                      │ HTTPS
┌─────────────────────┼───────────────────────────────┐
│  Railway Project                                     │
│  ┌──────────────────▼───────────────────────────┐   │
│  │  Nuxt Service (auto-built from GitHub)        │   │
│  │  Build: npm run build                         │   │
│  │  Start: node .output/server/index.mjs         │   │
│  │  PORT: $PORT (Railway-provided)               │   │
│  └──────────┬───────────────────┬───────────────┘   │
│             │ private network   │ S3 API             │
│  ┌──────────▼──────┐   ┌───────▼────────────────┐   │
│  │  PostgreSQL     │   │  Storage Bucket        │   │
│  │  (Railway DB)   │   │  (S3-compatible)       │   │
│  │  $DATABASE_URL  │   │  $S3_ENDPOINT          │   │
│  └─────────────────┘   └────────────────────────┘   │
└─────────────────────────────────────────────────────┘
```

## Key Architectural Decisions

### 1. Multi-Tenancy via Organization Plugin

Every domain table (`job`, `candidate`, `application`, `document`) has an `organizationId` foreign key. Tenant isolation is enforced at the **application layer** — every database query MUST include an `organizationId` filter derived from `session.session.activeOrganizationId`.

```
Request → Auth Guard → Extract orgId from session → Scope all queries by orgId
```

**The org ID NEVER comes from user input** (body, query, URL params). This is the #1 security invariant.

### 2. Auto-Imported Server Utilities

Nitro auto-imports everything from `server/utils/`. The core utilities are always available without imports:

| Utility | Purpose |
|---------|---------|
| `db` | Drizzle ORM client with schema |
| `auth` | Better Auth instance |
| `env` | Zod-validated environment variables |
| `generateJobSlug` | URL slug generation for public job pages |
| `createRateLimiter` | IP-based sliding window rate limiter (in-memory; for multi-instance setups, terminate at the reverse proxy / CDN) |
| `uploadToS3`, `deleteFromS3` | S3/MinIO file operations |
| `listPipelineStages`, `listJobPipelineStages`, `requireJobPipelineStage`, `stageKeysInCategories` | Per-organization and per-job pipeline stages (see decision 12) |

### 3. Environment Validation

All environment variables are validated at startup via Zod in `server/utils/env.ts`. If any variable is missing or malformed, the server fails immediately with a clear error. No runtime `process.env` access is allowed outside this file.

### 4. Auto-Applied Migrations

The `server/plugins/migrations.ts` plugin runs Drizzle migrations automatically on server startup. It uses a PostgreSQL advisory lock (`pg_try_advisory_lock`) to prevent race conditions in multi-instance deployments.

### 5. SSR + Cookie Forwarding

During server-side rendering, browser cookies are not automatically forwarded to internal API calls. All authenticated `useFetch` calls must include `headers: useRequestHeaders(['cookie'])` to forward the session cookie.

### 6. File Storage & Document Security

Documents (resumes, cover letters) are stored in an S3-compatible object store (Railway Storage Buckets in production, MinIO for local development). Each document record in Postgres stores a `storageKey` (the S3 object key) while the actual file binary lives in the bucket. This separates metadata from blob storage.

Document access is **always server-proxied** — both download and preview endpoints stream file bytes through the authenticated Nitro server. Presigned S3 URLs are never exposed to clients, preventing URL sharing or leakage of sensitive candidate data.

Key security measures:
- **Private bucket policy**: Railway Buckets are private by default. For MinIO (local dev), any public bucket policy is deleted on every startup (`server/plugins/s3-bucket.ts`)
- **Filename sanitization**: All user-provided filenames are sanitized via `sanitizeFilename()` before storage, preventing path traversal, XSS, and filesystem exploits
- **MIME validation**: Upload endpoints validate file types using magic bytes (`file-type` package), not just the `Content-Type` header
- **Per-candidate document limits**: Max 20 documents per candidate, enforced on public apply endpoint
- **`storageKey` never exposed**: API responses filter out the internal S3 key
- **Preview restricted to PDF**: Only `application/pdf` files can be previewed inline; DOC/DOCX (which can contain macros) must be downloaded
- **Cache headers**: `Cache-Control: private, no-store` on both download and preview
- **X-Frame-Options**: Global `DENY` with `SAMEORIGIN` override for the preview endpoint only
- **S3 path style**: Configurable via `S3_FORCE_PATH_STYLE` env var — `true` for MinIO (path-style URLs), `false` for Railway Buckets / AWS S3 (virtual-hosted-style URLs)

## Data Model

```
organization (Better Auth)
├── job (draft → open → closed → archived)
│   └── application (new → screening → interview → offer → hired/rejected)
│       └── candidate
│           └── document (resume, cover_letter — stored in S3-compatible bucket)
├── member (user ↔ organization with role)
├── department (tree: parent_id + materialised path)
│   └── department_member (user or invited_email ↔ department, role head/recruiter/viewer)
└── job_member (user or invited_email ↔ job, role hiring_manager/recruiter/coordinator/interviewer)
```

All domain tables belong to exactly one organization. Candidates are deduplicated within each org by email (`uniqueIndex(organizationId, email)`).

### 7. Nitro Route Parameter Consistency

When a dynamic segment (e.g., `[id]`) has both leaf files (`[id].get.ts`) and a subdirectory (`[id]/questions/`), both **must** use the same parameter name. Using `[id].get.ts` alongside `[jobId]/questions/` causes Nitro's router to fail with 404 errors because it creates two competing dynamic segments at the same level.

### 8. Nuxt Page Route Nesting

When a page file `pages/[id].vue` and a directory `pages/[id]/` coexist, Nuxt treats the file as a **parent layout** for nested routes in the directory. If you want sibling routes instead, place the "index" page inside the directory as `pages/[id]/index.vue`.

### 9. Public vs Authenticated Routes

Public-facing endpoints live under `server/api/public/` and require no authentication. They only expose data for resources in an `open` state (e.g., jobs). Public pages live under `app/pages/jobs/` and use the `public` layout. The landing page (`app/pages/index.vue`), roadmap page (`app/pages/roadmap.vue`), and blog pages (`app/pages/blog/`) are also public — they use the dark theme with no layout.

### 10. SEO & Structured Data

Reqcore uses `@nuxtjs/seo` for comprehensive search engine optimization:

| Feature | Implementation |
|---------|---------------|
| **Sitemap** | Auto-generated + dynamic source at `server/api/__sitemap__/urls.ts` for open job listings |
| **Robots** | Blocks `/dashboard/`, `/auth/`, `/api/`, `/onboarding/` from crawlers |
| **Schema.org** | JSON-LD structured data on public pages (auto-imported composables) |
| **Meta tags** | Full OG + Twitter Card meta on all public pages via `useSeoMeta()` |
| **Route rules** | ISR for `/jobs/**` (3600s), prerender for `/`, `/roadmap`, `/blog/**` |

Structured data by page type:
- **Landing page**: `Organization` + `WebSite` + `WebPage`
- **Job detail**: `JobPosting` (title, salary, location, remote status, employment type, hiring org)
- **Blog articles**: `Article` (headline, author, datePublished, publisher)

Private pages (dashboard, auth, onboarding) include `robots: 'noindex, nofollow'` via `useSeoMeta()`.

### 11. Blog Content Engine

Blog articles are Markdown files in `content/blog/` powered by `@nuxt/content` v3:
- Collection schema defined in `content.config.ts` with typed frontmatter (title, description, date, author, image, tags)
- Queried via `queryCollection('blog')` composable (auto-imported)
- Rendered with `<ContentRenderer :value="post" />` and `@tailwindcss/typography` prose styling
- Blog pages use the same dark theme as landing/roadmap

### 12. Configurable Pipeline Stages

An organization's hiring stages are rows in `pipeline_stage`, not an enum. `application.status` and `application_rule.action` hold a stage **key** and are tied to the stage table by composite foreign keys `(organization_id, key)`, so the database itself guarantees an application always sits in a stage that exists for its own organization (`ON DELETE RESTRICT`, `ON UPDATE CASCADE`).

- **Fixed keys**: `new`, `hired` and `rejected` exist in every org and cannot be deleted or re-categorised (they can be renamed/recoloured). New applications default to `new`; nothing else in the code may depend on a specific key.
- **Categories carry meaning**: every stage has a `category` (`new` / `in_progress` / `hired` / `rejected`). Counts, "to review" filters, retention and reports branch on category via `stageKeysInCategories()`, never on key, so a custom "Withdrawn" stage of type `rejected` behaves like the built-in one.
- **Keys are immutable**: derived from the name once (`uniqueStageKey`), so renaming never rewrites application rows, URLs, saved views or analytics events. Audit entries snapshot `fromLabel`/`toLabel` so history survives renames and deletions.
- **Deletion is a move**: `DELETE /api/pipeline-stages/:id?moveTo=` re-points applications and rules in one transaction, under a per-org advisory lock, before dropping the row.
- **Free movement**: any stage → any stage. There is no configurable transition graph.
- **Seeding**: defaults are created in `afterCreateOrganization` (server/utils/auth.ts) and backfilled by migration 0075; `listAllPipelineStages()` self-heals an org found with no stages.
- **Per-job pipelines**: a stage row belongs either to the organization (`job_id` NULL — the shared pipeline) or to one job (`job_id` set). `job.has_custom_pipeline` says which a job follows. The stages a job *uses* are `effectivePipelineStages()`: the shared list, or — for a job with its own — the shared **system** stages plus the job's own rows and none of the shared custom ones. Keys stay unique per organization across both kinds, so the composite foreign keys are unchanged; that an application only ever sits in a stage its job shows is enforced by going through `listJobPipelineStages()` / `jobPipelineStagesByKey()` in every endpoint that writes `application.status` or `application_rule.action`. Switching is a transaction in `server/utils/jobPipeline.ts`: *customize* copies the shared custom stages (key derived from the source **key**, so `interview` → `interview-2` and `findInterviewStage()` still finds it) and moves the job's applications and rules onto the copies; *reset* moves them to the shared stage of the same name (else same type, else the system stage) and deletes the copies. Labelling any application's key uses `listAllPipelineStages()` / the client's `allStages`, since the key may belong to either kind.
- **Interview scheduling and self-service booking**: every candidate-facing interview message (proposal, update, cancellation, confirmation, booking link) is an outbound `candidate_message` in the application's conversation, delivered by one path — `deliverConversationMessage()` in `server/utils/conversation-delivery.ts` — which owns opening the conversation, threading, the Free conversation allowance, the outbound cap, provider delivery and failure bookkeeping; `server/utils/interview-conversation.ts` only builds the body and the ICS. A recruiter can either propose one time (an `interview` row, candidate confirms via a signed `/interview/respond` link) or offer availability: an `interview_booking_request` holds the interview outline plus concrete UTC slot starts expanded from date/weekday/time-window rules by `shared/interview-booking.ts` (shared so the sidebar preview and the stored slots agree). Slots are filtered against the team's existing `scheduled` interviews (always) and, on calendar-enabled plans that opt in, the creator's and connected interviewers' Google or Microsoft 365 free/busy (`getCalendarBusyIntervals()` in `server/utils/calendar.ts`, which dispatches on each user's `calendar_integration.provider`), on create, on every public page load, and again under a per-creator advisory lock when the candidate books via the signed `/interview/book` link — so two candidates cannot take one interviewer's slot. Booking creates the `interview` with `booked_by_candidate_at` set and `candidate_response = accepted`, advances the pipeline stage through `advanceApplicationToInterviewStage()` (shared with recruiter scheduling), records the pick as an inbound `interview_booking` message, syncs the creator's connected calendar (recording `interview.calendar_provider`), sends the ICS confirmation as the creator, and enqueues an `interview_response` notification (`booked` / `no_times`). Request state is derived on read (`bookingRequestEffectiveStatus()`): an open row past `expires_at` or out of future slots reads as expired, so no cron flips rows. Signed link tokens carry a `purpose` (`interview_response` vs `interview_booking`) so the two link kinds cannot be swapped.

Shared contract: `shared/pipeline-stages.ts`. Server helpers: `server/utils/pipelineStages.ts`, `server/utils/jobPipeline.ts`. Client: `usePipelineStages(jobId?)`, `PipelineStagesEditor.vue`.

### 13. Interview Scorecards

The human evaluation model, distinct from the AI scoring rubric: `scoring_criterion` / `criterion_score` grade a *written application*, while a scorecard records what a person concluded after *meeting* someone.

- **Rubric, snapshot, scorecard**. A `scorecard_template` (plus its `scorecard_template_criterion` rows) holds the questions and the scale; `job_id` NULL makes it org-wide, set makes it a rubric for one role. Attaching it to an interview **copies** the criteria and scale onto `interview.scorecard_criteria` / `scorecard_scale_max` / `scorecard_scale_labels`, and opens one `interview_scorecard` row per panellist. Editing a template afterwards can never change what a past panel was asked — an evaluation record that can be revised retroactively is not a record. `interview.scorecard_template_id` is `ON DELETE SET NULL` and kept for provenance only.
- **Ratings key off the criterion `key`, not its id**, so renaming a criterion never orphans what people scored. `scorecard_rating.score` is nullable: "I did not assess this" is a real answer and is not a low score — only non-null scores enter an average.
- **The blind is server-side**. While a user's own `interview_scorecard` is `pending`, `loadInterviewScorecards()` (`server/utils/scorecards.ts`) strips every other panellist's ratings, recommendation and summary *and* the aggregate comparison before serialization — an average is the answers in aggregate, so shipping it would defeat the exercise. The blind lifts when the viewer submits, when the last panellist submits (`scorecards_revealed_at`, set under an `IS NULL` guard so concurrent submits cannot race), or when an admin reveals early (audited, for the panellist who never writes theirs). A viewer who holds no scorecard on that interview reads freely — they owe no opinion to bias.
- **Submitting is a one-way door**. The write is claimed by an `UPDATE ... WHERE status = 'pending' ... RETURNING`, never by the read before it, so a second request cannot rewrite a locked scorecard's ratings. Detaching a rubric and removing a panellist are both refused once anything has been submitted.
- **Panel membership** is resolved from `interview.interviewers` (free-text emails) to org members by email, plus the interview's creator. Emails belonging to nobody in the workspace are reported back rather than turned into a scorecard that would sit `pending` forever and block the reveal.

Shared contract: `shared/scorecards.ts` (scale, split threshold, `compareScorecards()`, `scorecardVisibility()`). Server: `server/utils/scorecards.ts`. Client: `useScorecards.ts`, `InterviewScorecard.vue`, `ScorecardComparison.vue`, `ScorecardTemplateEditor.vue`.

### 14. Access Model: Roles, Departments, Hiring Teams

Two independent checks, both deny-by-default; a request must pass both.

- **What a role may ever do** — `shared/permissions.ts`, enforced by `requirePermission()` on every route through Better Auth's access controller. Five fixed org roles, no per-org custom roles: `owner`, `admin`, `member` (labelled *Recruiter*; the key stays because it is Better Auth's invitation default), `hiringManager`, `interviewer`. The last two never see the whole organisation.
- **Which rows a member reaches** — `shared/access.ts` (rules) and `server/utils/access.ts` (resolver). Reach is the additive union of: an org-wide role (`owner`/`admin` always; `member` while `org_settings.job_visibility` is `everyone`, the default every org starts on), a `department_member` row on the job's department or any ancestor, and a `job_member` row on the job's hiring team. A person's actions on one job are the union of the actions of every job-level role they hold there (`JOB_ROLE_ACTIONS`): `hiring_manager`/`recruiter` decide and manage, `coordinator` schedules, `interviewer` evaluates and sees only the applications they sit on a panel for, department `head` views and approves, `viewer` views.
- **Departments are a tree** with a materialised path (`/{ancestorId}/…/{id}/`), so "every job under Engineering" is a prefix match. Moving a department rewrites its subtree's paths in one statement. The legacy free-text `job.department` was promoted to real rows by migration 0099 and is kept as the display string, mirrored from `job.department_id`. The front door is the job form, not the settings tree: its department field (`DepartmentCombobox`) creates a top-level department on type through `POST /api/departments`, which `member` may call (`department: ['create']`); nesting, renaming, moving, deleting and membership need `update`/`delete` and stay under Settings → Departments.
- **Enforcement in one place** — `server/utils/requireJobAccess.ts` exposes `requireJobAccess(event, session, jobId, action)`, `requireApplicationAccess(...)` and `requireCandidateAccess(...)`; list routes compose `jobScopeCondition(ctx)` / `applicationScopeCondition(ctx)` / `candidateScopeCondition(ctx)` into their WHERE (undefined when unrestricted). Out-of-reach rows answer 404, not 403, so ids do not leak. `tests/unit/route-access-guard.test.ts` fails the build when a route that reads a job, application or candidate id skips these.
- **Grants follow the work** — saving an interview panel writes `interviewer` rows on the job's hiring team for every panellist who is an org member; adding someone by email invites them to the org and binds the pending grant (`invited_email`) to their user on acceptance (`bindPendingGrants()` from the `afterAddMember` hook, invite links and join requests).
- **Talent bank** — candidates outside an application are reachable by org-wide members and by any `member` with a recruiter grant; hiring managers and interviewers reach a candidate only through a visible application.
- Small businesses never touch any of this: no departments, `everyone` visibility, and every recruiter sees every job. Departments and `assigned` visibility are Team-tier (`departments` in `shared/billing.ts`); hiring teams work on every plan.

### 15. Career-Site Custom Domains

An organization can serve its career page and application forms from its own hostname. The pieces (see `shared/career-domain.ts` for the URL model and status lifecycle):

- **Data:** one `career_domain` row per org — hostname, provider, the DNS records the org must create with what the last check saw, and a `pending → active → error → active` status.
- **Providers** (`server/utils/careerDomain/`): `railway` registers the hostname on our own Railway service through the public GraphQL API (Railway's edge routes by `Host` and only knows registered domains; it also issues the certificate). `manual` is for self-hosting: the operator's proxy terminates TLS and the app only verifies a CNAME + ownership TXT record. Chosen from the environment; PR environments get none, so an inherited token cannot register a customer's domain on a throwaway service.
- **Verification:** a domain becomes `active` only when the provider/DNS say the records are in place *and* the app reaches `/api/public/career-domain/ping` on the hostname over HTTPS and gets back its own fingerprint. The `career-domain-check` task repeats this every 10 minutes; an active domain that fails three checks in a row drops to `error`, which switches the app-host redirects off until it recovers.
- **Routing** (`server/middleware/career-domain.ts`): on the app host, an org's `/career/:slug` and `/jobs/:slug` pages redirect (302, `no-store`) to an *active* domain. On a connected host, the career page is `/`, team pages `/team/:handle`, job pages unchanged at `/jobs/:slug`; the public API and assets pass; app-host career URLs collapse to `/`; another org's job, the dashboard and sign-in go back to the app host; other API routes 404. `app/router.options.ts` builds the matching client route table from the same context (`useState('career-domain')`), keeping route *names* so `localePath`/`switchLocalePath` keep working.
- **Management** lives in `ee/` (`/api/career-domain`, `CareerDomainSettings.vue`), gated by the `customDomain` plan feature.

## Security Boundaries

| Boundary | Enforcement |
|----------|-------------|
| Authentication | `requireAuth(event)` — throws 401 if no session |
| Organization membership | Better Auth org plugin — users can only access orgs they belong to |
| Tenant data isolation | Every query includes `eq(table.organizationId, orgId)` |
| Input validation | Zod v4 schemas via `readValidatedBody` / `getValidatedQuery` |
| Rate limiting | `createRateLimiter()` on public endpoints (sliding window by IP) |
| Document access | Server-proxied streaming — no presigned URLs exposed to clients |
| Document upload | MIME validation via magic bytes, filename sanitization, per-candidate limits |
| Security headers | Global Nitro route rules: `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `X-XSS-Protection`, `Permissions-Policy` |
| Environment secrets | Validated at startup, never exposed to client |
| Scorecard independence | `loadInterviewScorecards()` withholds other panellists' answers *and* their aggregate from a viewer whose own scorecard is still `pending` — stripped server-side, never hidden in the UI |
## Deployment Architecture

Reqcore can run as a Docker Compose stack or on a managed container platform. The app expects PostgreSQL and S3-compatible object storage.

| Component | Role |
|-----------|------|
| Reverse proxy / CDN | DNS, TLS termination, DDoS protection |
| Nuxt SSR app | Web UI and Nitro API server |
| PostgreSQL | Application database |
| S3-compatible storage | Uploaded resumes and documents |

### Deploy Workflow

```bash
./setup.sh
docker compose -f docker-compose.production.yml up -d
```

Managed platforms such as Railway can also build from source:

```bash
npm run build
node .output/server/index.mjs
```

### Environment Variables

Configure these variables through `.env`, Docker Compose, or your hosting provider's environment-variable UI:

| Variable | Source |
|----------|--------|
| `DATABASE_URL` | PostgreSQL connection string |
| `S3_ENDPOINT` | S3-compatible API endpoint |
| `S3_ACCESS_KEY` | S3 access key |
| `S3_SECRET_KEY` | S3 secret key |
| `S3_BUCKET` | Bucket name |
| `S3_REGION` | Bucket region |
| `S3_FORCE_PATH_STYLE` | `true` for MinIO, `false` for virtual-hosted providers |
| `BETTER_AUTH_SECRET` | Random secret, at least 32 characters |
| `BETTER_AUTH_URL` | Public URL of your deployment |
| `RAILWAY_API_TOKEN` | Optional. Enables career-site custom domains on Railway (registers each domain on this service via Railway's API, using the injected `RAILWAY_PROJECT_ID`/`RAILWAY_ENVIRONMENT_ID`/`RAILWAY_SERVICE_ID`) |
| `CUSTOM_DOMAIN_CNAME_TARGET` | Optional, self-hosting. The hostname orgs CNAME their career domain to when the operator's own proxy terminates TLS |

PR environments need no `BETTER_AUTH_URL` setup. A PR environment inherits the base environment's variables, so its `BETTER_AUTH_URL` points at production; `isStaleInheritedPreviewUrl()` in `server/utils/appUrl.ts` detects this (environment name looks like a preview or `RAILWAY_GIT_PR_NUMBER` is set, and the value's host differs from `RAILWAY_PUBLIC_DOMAIN`) and uses the PR deployment's own domain instead. It sits in `appUrl.ts` rather than in auth because every absolute URL the instance builds has the same problem — email links, interview and calendar links — not just sign-in callbacks. Handlers that redirect within the app should not consult it at all: they redirect to a relative path and stay on whatever host the request arrived on. The only requirement is that the PR service *has* a domain, and Railway handles that by cloning the production service's domains into each new PR environment.

This works only because the production service has a Railway-generated `*.up.railway.app` service domain alongside its custom domains — Railway clones *service* domains, so a service with custom domains only gives it nothing to clone, and PR environments come up unreachable. Note also that `RAILWAY_PUBLIC_DOMAIN` is injected at container start, so a domain added after a deploy needs a redeploy before the app can see it.
## Local Development Services

| Service | URL | Purpose |
|---------|-----|---------|
| Nuxt App | http://localhost:3000 | Application |
| Adminer | http://localhost:8080 | Database GUI |
| MinIO Console | http://localhost:9001 | Storage GUI |
| MinIO S3 API | http://localhost:9000 | S3 endpoint |
| PostgreSQL | localhost:5432 | Database |
