# Changelog

All notable changes to Reqcore are documented here, organized by date.

Format follows [Keep a Changelog](https://keepachangelog.com). Categories: **Added**, **Changed**, **Fixed**, **Removed**.

---

## Unreleased

### Added

* **organization:** a profile picture for the workspace. Settings → General now opens with the org's picture: upload a PNG, JPEG or WebP (up to 8 MB), frame it in the crop editor — free, square or wide, because a workspace picture is as often a wordmark as a monogram — and it appears beside the org name in the account menu's workspace switcher and on the Organization page. The picture is stored as a WebP fitted inside 512×512 with its aspect ratio intact (`object-contain` everywhere it is drawn, so a wordmark is never cut in half) and served from `/api/public/organizations/:id/logo`, keyed by id rather than slug so it survives the rename that the same form offers. `organization.logo` — the Better Auth column the public pages have always read — had no way of being filled until now: an org with no career-page logo of its own showed candidates its name as plain text on every job ad, and the workspace switcher listed identical grey rows. That fallback now lights up, while a career-page logo still overrides it. Available on every plan; needs `organization: update`, so recruiters and interviewers see the picture and not the buttons. New `organization.logo_storage_key` holds the S3 key so replacing or removing the picture deletes the object it replaced, and the whole `organization/{orgId}/` prefix is erased with the org.

* **invitations:** invite people from the thing you want them to look at, not from a settings page. The job page has an **Invite colleague** button, the candidate page a **Second opinion** button, and the interview page an **Invite to join** button. Each opens the same picker: an existing member gets access on the spot; an unknown email gets an organization invitation whose subject and first line name the role, the candidate (or their blind-screening alias) or the interview and time, plus a personal note. The invitee is put on that job's hiring team in the same step (and on the interview's panel, which is what lets an `interviewer` reach that application), and the invitation remembers what it was about (`invitation_context`), so accepting lands them on that page instead of the dashboard. Sending goes through the same verified-email gate as the members page — a gate the server-side hiring-team invite had been slipping past.

### Security

* **invitations & logging:** five fixes to how people get into a workspace, and what leaks on the way.
  - Invite-link tokens no longer reach PostHog. `/api/invite-links/info/<token>` carries a 64-hex bearer credential as a path segment, valid for up to 30 days and able to carry the `admin` role, and the API tracking middleware shipped the whole path to PostHog Logs on every `/join/<token>` page load — so anyone with project read access could lift a live token and walk into a customer workspace. Every log site that records a request path now runs it through `redactRequestPath()`, which blanks credential segments and any long unbroken hex segment while keeping the route shape searchable. (The token is still a path segment, so it remains in reverse-proxy access logs; taking it out of the URL entirely is a separate change.)
  - The **Resend** button on Settings → Members no longer bypasses the anti-spam caps. Better Auth returns from its resend branch *before* it evaluates `invitationLimit`, so neither the hourly nor the pending-per-org cap applied to a resend — only the per-IP limiter. The hourly cap is now enforced at the auth route, which both the create and the resend branch pass through, and it counts invitation *emails sent* rather than invitation rows created (a resend writes no row; it only bumps `expiresAt`, which is where the send time is now recovered from).
  - Accepting an invitation now requires a verified email (`requireEmailVerificationOnInvitation`). Better Auth defaults this off for opaque invitation ids, and with verification otherwise deferred, anyone forwarded an invite link could sign up as the invitee unverified, accept in their place, and pick up the hiring-team and department rows staged for that address. The accept page shows a resend-verification step instead of a dead error.
  - Joining an organization by email invitation now writes an audit entry. The invite-link and join-request paths already recorded one; Better Auth's invite/accept — the majority of joins — recorded nothing, so "who let this person into the candidate database" was unanswerable for the main path. The same fix closes a related gap: accept-invitation fires `afterAcceptInvitation`, not `afterAddMember`, so the hiring-team and department grants staged against an invited address were never bound when that person accepted.
  - `/api/org-search` no longer enumerates the customer list. Any authenticated free signup could do two-character partial matching across every `organization` row; the five-result cap is not a mitigation when the attacker picks the query. It is now an exact slug lookup, which is all the join flow ever needed.

### Changed

* **billing:** enforce the September 2026 price list (see [PRICING.md](PRICING.md)). Free / **Start** / **Team** / **Enterprise**, with the value metric unchanged — concurrent open roles — but the caps moved to 1 / 3 / 12 / unlimited. Display names only: plan ids in the database stay `solo` / `team` / `agency`, so no subscription row, Stripe price mapping or webhook changes.
  - **Role packs.** A new `subscription.extra_role_slots` adds bought slots on top of the tier cap (+3 on Start, +6 on Team, two packs maximum, clamped to the tier's ceiling so a downgrade cannot keep a larger plan's packs). It bridges the 2.8× step from Start to Team for a customer who needs a fourth open role but not the tier above. Provisioned with the plan: `npm run plan:set -- <org> solo --packs=1`. Existing subscriptions default to 0, so nobody's cap moves.
  - **Four new gates.** Anonymous screening, choosing the assistant's model and career pages without the "Powered by Reqcore" badge are Team and up; owning more than one workspace is Enterprise. Anonymous screening is gated on *switching it on*, so an org that already masks candidates keeps masking them. Model choice below Team is a pin, not a downgrade — Start gets the platform default model and its own key still names its own model — and Free is unchanged on the cheap model its prompt allowance is priced around.
  - **The one-workspace cap now covers every tier below Enterprise**, not just Free: a second workspace was previously a second set of role slots for the price of a click. Create-time only, as before, and legacy grandfathered orgs stay exempt. The refusal reason is `plan-limit` (was `free-plan`) and the copy no longer says "Free".
  - **Scale is retired from sales.** Its subscribers keep the tier, its 24-role cap and its SSO and audit log — those two entitlements are deliberately still expressed as `scale` rather than `agency`, so retiring the plan does not switch them off for the people paying for them.
  - **The badge is now an entitlement.** Free and Start career, job, apply, confirmation and privacy pages carry "Powered by Reqcore", resolved server-side from the org's tier; Team and up do not. Self-hosted instances keep the badge — that is attribution on a public page, not a capability the billing switch should silently remove.
  - **Every plan refusal is now a sales signal.** The role-cap 402 and the three Free allowances (AI runs, assistant prompts, candidate conversations) emit `billing upsell_signal` to PostHog with the organization group, so an org using more than it pays for can be called the same day.

* **career page:** a career page is no longer live the moment an organization exists. `career_page.enabled` defaulted to true, and every read treated "no row yet" as live, so a brand-new org had a public `/career/:slug` page — its name, its logo and any role it opened — before anyone had opened the builder. The page is now off until it is published: **Publish** in the builder is what puts it online (only the first one, so an org that deliberately took its page down stays down while it edits and republishes), and the Settings tab's live switch remains the manual override in both directions. Saving a web address, uploading a logo or autosaving a draft creates the row without publishing anything. While the page is off, the builder header says *Not live* instead of *Live*, job pages stop linking candidates back to it, and it is left out of the sitemap and the promote panel. Existing organizations are unaffected: the migration writes an explicit `enabled = true` for every org that had no row, so no page that is up today goes dark.
* **dashboard:** the "To Review" tile now counts applicants you haven't opened, matching the read receipts already used by the jobs list, instead of the size of the `new` stage — a stage that stayed high long after every application in it had been read. Clicking it opens the candidates list filtered to the same set (`?viewed=unviewed`), so the number and the rows behind it can no longer disagree. The applications list gained a matching **Viewed** filter (any / not viewed by me / viewed by me), which is saveable as part of a view.
* **billing:** make bring-your-own-AI-key (BYOK) a Solo-and-above capability instead of a free-plan feature — a free org that brought its own key got the uncapped assistant and uncapped shortlists for nothing, which is what the entry plan sells. Only *creating* a config is gated: free orgs that configured a key before this change keep editing and using it, and grandfathered orgs are unaffected (BYOK is their only route to AI at all).
* **licensing:** re-open Reqcore as open-core — AGPLv3 for the core app, with a new [`ee/`](ee) directory (Nuxt layer) for paid, cloud-only features under a separate commercial license. Self-hosting is supported again, best-effort and unsupported (see [SELF-HOSTING.md](SELF-HOSTING.md)). Moved the already plan-gated SSO (`ee/server/api/sso/`), org-wide audit log (`ee/server/api/activity-log/index.get.ts`), source-analytics (`ee/server/api/source-tracking/stats.get.ts`), and AI-analysis dashboard (`ee/server/api/ai-analysis/stats.get.ts`) endpoints out of the AGPL tree and into `ee/` so the license split matches what's actually gated; the underlying tables and the ungated candidate timeline/activity feed/tracking-link CRUD stay in core.

### Added

* **organization:** an **Organization** page (`/dashboard/organization`, a link in the top bar) that puts everything about the workspace a member is in on one screen, read from one new endpoint (`GET /api/organization/overview`). *Overview* shows the org, its plan, headline counts (members, pending invitations, departments, open roles) and everyone grouped by role. *Your access* shows the member's own role(s), their reach (org-wide, or which departments and hiring teams they are assigned to), and a permission matrix — every resource and action their role allows, read straight from the role registry in `shared/permissions.ts` so it cannot drift from what the server enforces — with a toggle to compare all five roles side by side. *Org chart* draws the department tree as a top-down chart (the organization at the root with its owners and admins, a box per department with its heads, members and open-role count, and people outside any department grouped by role so an org with no departments still gets a chart), zoomable and collapsible, with a detail panel for the selected box. *Settings & views* lists every settings page and every app area, each marked with what the member's role and the org's plan let them do there: edit, view only, theirs to edit, or locked behind a higher plan. The settings sidebar and the top bar now draw their lists from the same two composables the page uses (`useSettingsNav`, `useDashboardNav`), so a page added to one appears in all three. The page describes access; it grants nothing.

* **jobs:** the department field on the job form now creates departments. The only way to get a first department was Settings → Departments, a tree builder — the feature's most intimidating surface as its sole entry point. The field is now a combobox on every plan that includes departments, shown even before the first one exists: type a name that matches nothing and the last row offers to create it, which posts the department and selects it in one step, so the role being written lands in it. Typing never commits anything — only picking a row does — and a name that already exists (compared without regard to case or accents) is offered for picking, never duplicated. Recruiters (`member`) may create a department this way; nesting, renaming, moving, deleting and membership still need `update` and stay under Settings → Departments, which becomes maintenance for the organisations that want hierarchy. Plans without departments keep the free-text field; an org that already has a tree (backfilled, or left from a downgrade) can pick from it but not extend it. The same field replaces the plain `<select>` on job settings.
* **career page:** a **Departments** block, and a roles list that can be organized by department. The block is a directory of the teams that are hiring — one card per department, with its open-role count — and each card drops the reader into that part of the roles list. Under the Open roles section, *Group roles* now offers **By department** alongside the flat list: the roles are then printed under a heading per department, busiest team first, with roles that belong to no department in a trailing "Other roles" group rather than disappearing. Long lists also gained a department filter next to the existing search, location and type filters. Neither block is edited by hand: the departments are folded out of the open roles on the page (`groupRolesByDepartment`), so a team with nothing open is never advertised, the counts cannot drift from the list below them, and a rename in Settings → Departments reaches the live page without a republish — the public payload reads the name from the department row rather than the mirrored `job.department` text, which a rename leaves stale. Roles given a department before the org tree existed still group, by their text. The block renders nothing when no open role names a department, so it is safe in a template and safe for an org that never set departments up; it ships in the Corporate template, above the roles list. Pages published before this keep the flat list they had (`groupBy` backfills to `none`).

* **career page:** custom domains. An organization can now serve its career page and application forms from its own hostname — `jobs.example.com` instead of `/career/example` on the app host. Under the builder's Settings tab the org enters the hostname and gets the DNS records to create (a CNAME and an ownership TXT record); the app checks them in the background every ten minutes and on demand, and the domain goes **live** only once it works end to end: DNS in place, certificate issued, and the app reached *by itself* on the new hostname. From then on the org's career page, team pages and job ads on the app host redirect to the domain, the sitemap stops listing them, and every career-page link on the site points at `/` there — job paths (`/jobs/:slug`, `/apply`) are unchanged so existing links and feed entries keep working. A domain that later fails several checks in a row (DNS removed, certificate expired) is marked *needs attention* and the redirects stop until it recovers, so links from Reqcore never lead to a dead host; the settings panel says what is wrong in plain words (record not found, certificate still issuing, Cloudflare SSL mode…) and re-checks on its own while it is open. On the domain, only the career site exists: the dashboard, sign-in and other orgs' pages are sent back to the app host, the site is forced to light mode, and the consent cookie no longer tries to set itself on `.reqcore.com`. Two providers: Railway's edge on the hosted product (`RAILWAY_API_TOKEN` — the app registers the domain on its own service through Railway's API, which routes it and issues the certificate) and the operator's own proxy when self-hosting (`CUSTOM_DOMAIN_CNAME_TARGET`; Caddy on-demand TLS documented in SELF-HOSTING.md). Gated as the `customDomain` plan feature (Team and above). New `career_domain` table, `/api/career-domain` endpoints in `ee/`, `career-domain-check` scheduled task.

* **career page:** the open-application block now gets onto the page by itself. Setting an open application up (or switching a paused one back on) inserts the "Open application" section under the roles list on the published page and on any unpublished draft; orgs that never published from the builder get the same block on their derived hero + roles page while the open application is live; and all three builder templates now carry the section, where it renders nothing until an open application is taking applications. A block the recruiter hid or deleted stays gone on ordinary settings saves. The Open applications settings page gained a "Where people find it" card linking to the builder and the live page, plus a copyable direct link to the form for signatures, newsletters and posts.
* **applications:** bulk actions on the applications table. Rows can be ticked (shift-click selects a run) and acted on together: **Move to** any stage the job's pipeline offers, a one-click **Reject**, and **Email** — one message written once and delivered to each candidate in their own thread, so replies come back to the inbox as usual and nobody learns who else was written to. The message takes `{{candidateFirstName}}`, `{{candidateName}}`, `{{jobTitle}}` and `{{organizationName}}` placeholders, rendered per recipient on the server, with a preview of what the first candidate will actually receive. Both actions are deliberately partial: a selection made on the cross-job list can span jobs running different pipelines, and a send can run into the free conversation cap or the hourly outbound cap — so the server applies what it can and reports the rest per application. The recruiter gets a count of what happened plus a warning naming what didn't and why, and the skipped rows stay selected. New `POST /api/applications/bulk-status` (audit entries and referral status follow every move, as they do for a single one) and `POST /api/candidate-messages/bulk-send`, which puts each send through the same path as a single message so no cap is bypassed. Batches are capped at 200 stage moves and 50 emails (`shared/bulk-actions.ts`).

* **interviews:** self-service booking. The scheduling form gained a second mode, **Let the candidate choose**: the recruiter describes availability (date range, weekdays, daily time windows, slot spacing, minimum notice) in their own timezone, previews the resulting times and removes any they don't want, and sends a booking link through the candidate conversation. Times the team is already interviewing are always hidden; on plans with calendar sync the recruiter can also skip times their connected Google Calendar marks busy, and interviewers who connected a calendar are checked as well. The candidate opens the link (`/interview/book`), sees the remaining times in their own timezone and books one — the interview is created on the spot as confirmed, the candidate moves into the interview stage, the recruiter's Google Calendar gets the event, a confirmation with an ICS invitation goes out through the same thread, and the recruiter is alerted. The candidate can instead say none of the times work, with a note, which lands in the conversation and marks the request as needing new times. Slots are re-checked on load and under a lock on booking, so two candidates cannot take the same interviewer's time. Open links appear on the application and on the interviews page with copy, resend and withdraw actions; withdrawing says whether the candidate will be emailed before it happens. New `interview_booking_request` table, `interview.booked_by_candidate_at`, and `candidate_message.booking_request_id`; interview lifecycle messages now share one delivery path (`server/utils/conversation-delivery.ts`).

* **career page:** a proper place to add the company logo, and a choice of how it is shown. The builder's **Design** tab now opens with a *Logo* block — upload, replace or remove the image, and pick how it appears: **Logo + name** (a square mark next to the company name, for icon-style logos), **Logo only** (the image at its natural width, for logos that already contain the name) or **Name only**. Clicking the logo in the live preview jumps straight to these controls. The choice is stored in `career_page.logo_style`, saves immediately (it is brand identity, not draft content) and is applied by one shared `CareerSiteBrand` lockup everywhere the company is named: the career page's top bar and hero, the premium job page, the classic job page and apply form, and the application-form preview in the dashboard — which previously showed the company as a plain text chip with no logo at all. Previously the upload was tucked away under the Settings tab and the logo was always squeezed into a small square, which cut off wide wordmarks. The block also carries a **Size** slider (50–200% of each slot's default, `career_page.logo_scale`) — logos fill their canvas very differently, so one fixed size never suited them all — and a **Backdrop** toggle (`career_page.logo_backdrop`) that switches off the light plate the logo used to be drawn on. The plate keeps dark artwork readable over a photo hero, but it boxed in logos meant to sit straight on the page; with it off, logos over photography get a soft drop shadow instead. Both save immediately and apply everywhere the shared lockup is drawn.

* **job page:** a second, premium design for the public job page. Under a job's Application form tab, *Page design* switches between **Classic** — the existing card layout with its separate apply page — and **Premium**: one full-page layout with a full-bleed photo hero and an *Apply for this job* button, the description, an at-a-glance facts card (department, role, location, workplace, experience, salary, deadline), the "About us" story from the org's career page, and the application form at the end of the page on a deep accent background. Apply never leaves the page: the hero button, an inline button and a sticky bar that follows the candidate all scroll to the form, and `/jobs/:slug/apply` redirects into that section so every existing apply link keeps working. The page is rendered in the career page's theme (preset, accent, fonts, radius, logo), so it reads as part of the same site a candidate arrived from; the hero photo is picked from the career page's media library (`job.hero_asset_id`, with a focal-point slider in `job.hero_position`) and falls back to the career page banner, then to the accent colour. Stored per job in `job.page_design` (default `classic`, so nothing changes for existing roles); the public payload carries the design, the hero image and the site theme, and the hero photo doubles as the share image. The form logic behind both designs moved into one composable (`usePublicApplicationForm`) so they cannot drift.

* **pipeline:** per-job pipelines. A job can now have its own stages instead of the organization's shared ones: from the job's pipeline page (or its actions menu), *Give this job its own pipeline* copies the shared stages into job-owned `pipeline_stage` rows (`job_id` set, `job.has_custom_pipeline` on) and carries the job's applications and automation rules over in the same transaction, so nothing changes for candidates the moment after — but from then on the shared pipeline page no longer touches the job, and its stages are added, renamed, reordered and deleted from the job. Inbox, Hired and Rejected stay shared with every job. *Use shared pipeline* reverses it, moving each candidate to the shared stage with the same name (else the first shared stage of the same type, else the inbox) and recording every move on the timeline. Everything that offers or validates a stage — the pipeline tabs, "move to" buttons, rule targets, the AI rule drafter, interview-scheduling's advance into the interview stage, the dashboard and jobs-list tiles — now follows the stages the job actually uses; the assistant's `list_pipeline_stages` reports which job a stage belongs to. Adding a stage to the shared pipeline now asks for confirmation first and says how many jobs the change reaches, since it lands on all of them at once.
* **pipeline:** configurable pipeline stages. Each organization now defines its own hiring stages under Settings → Pipeline: rename, recolour, reorder, add and delete stages, with a type per stage (in progress / hired / rejected) that carries the meaning the rest of the app needs. Three built-in stages (`new`, `hired`, `rejected`) exist everywhere and cannot be deleted, so new applications, hire reports and "to review" counts keep working. `application.status` and `application_rule.action` stop being Postgres enums and become keys into a per-organization `pipeline_stage` table, tied together by composite foreign keys so an application can never sit in a stage that does not exist for its organization; the migration seeds the previous six statuses for every existing org first, so pipelines look identical after upgrading. Deleting a stage moves its applications to a stage of your choosing in the same transaction (each move lands on the candidate's timeline, and rules that targeted the stage are re-pointed). Applications can move between any two stages — the fixed transition graph is gone — and stage moves snapshot the stage labels into the audit trail so history survives renames. Automation rules and the AI rule drafter route to any of the org's stages; the assistant gained a `list_pipeline_stages` tool. Runs entirely on Postgres — no new dependency for self-hosted installs.

* **career page builder:** replace the single-form career page settings with a section-based builder. Pages are composed from typed blocks — hero (cover, split or centered), about (markdown + photo), values, numbers, benefits, gallery, team quotes, open roles and a closing call to action — reordered by drag and drop and edited in a live preview that switches between desktop, tablet and phone widths. A design tab sets style preset (corporate, minimal, bold, warm), light or dark appearance, accent colour, typography and corner radius; three templates give a complete page in one click. Edits autosave to a draft (`career_page.draft`) and go live only on **Publish**, which also re-derives the old headline/description/accent columns so the job page header, SEO meta and feeds keep matching. Section images live in a new per-org media library (`career_page_asset`, normalised to WebP and streamed through `/api/public/career-page/:slug/assets/:id`). Orgs that never open the builder keep their current hero + roles page, rendered by the same `CareerSiteRenderer` the builder previews.
* **applications:** track which applicants each recruiter has actually opened. Opening an application's detail — from the pipeline, the candidates table drawer, or the full page — writes a per-user read receipt (`application_view`), and unopened applicants are marked with a dot in the pipeline sidebar and the candidates table. The jobs list now says "N applicants you haven't viewed" instead of counting the `new` stage, which stayed high long after every application had been read; the same count drives the "needs your attention" grouping and card highlight. Applications that existed before this change are backfilled as viewed for current members, so the badge starts from a clean slate.

* **assistant:** ship the AI assistant on every plan with no rollout flag. It runs on the platform OpenRouter key by default — so an org gets a working assistant without configuring anything — or on the org's own key (BYOK), which is never budget-capped. Free orgs get a lifetime allowance of 20 assistant messages (`AI_FREE_PLAN_CHATBOT_TURN_LIMIT`), metered separately from the free AI-shortlist allowance and surfaced as a meter on the billing page; paid orgs are metered by the monthly AI budget instead. Platform-paid turns are recorded in a new `ai_usage_event` ledger and count against the org's monthly AI budget and the global daily kill-switch alongside analysis runs. Grandfathered orgs stay BYOK-only.
* **lifecycle emails:** emit activation-funnel events (`org.created`, `job.posted`) to Resend Automations, which owns the waiting, branching, and copy for the "signed up, never opened a role" nudge. Distinct from the recruiter notification outbox: that engine reports workspace activity, this one chases an absence, and an absence has no moment to enqueue at. Off by default (`LIFECYCLE_EMAILS_ENABLED`) — enabling it sends user email addresses to the Resend account behind `RESEND_API_KEY`, so self-hosters keep it unset. Emits are fire-and-forget and skip demo workspaces and reserved (`@example.com`) addresses.
* **GDPR retention:** add a shared candidate-retention runner with a daily Nitro task, external cron endpoint, instance-wide emergency switch, quarantine restoration on renewed public engagement, localized administration UI, and computed expiry visibility.
* **GDPR erasure:** remove application-linked comments, custom properties, and activity records in addition to the candidate database graph and S3 objects.
* **blog:** add Cluster 8 career page articles — pillar (career-page-that-converts) and two supporting articles (career-page-seo, google-for-jobs-structured-data)
* **blog:** add incoming links to career page content from how-applicant-tracking-systems-work, open-source-applicant-tracking-system, and self-hosted-vs-cloud-ats

---

## [1.7.0](https://github.com/reqcore-inc/reqcore-priv/compare/v1.6.0...v1.7.0) (2026-11-07)


### ✨ Features

* Add ApplicationDetail and ApplicationsList components ([54311af](https://github.com/reqcore-inc/reqcore-priv/commit/54311af2695229786f04196b46c4401dfe0323ee))
* Add bulk candidate import and email forwarding infrastructure ([e8fe51a](https://github.com/reqcore-inc/reqcore-priv/commit/e8fe51aa193432742d2ca0b995c1279748cc066a))
* Add recruiter notification engine ([cb20514](https://github.com/reqcore-inc/reqcore-priv/commit/cb20514be8c01fc96c51569eed9354602364da21))
* application auto rules ([73a5516](https://github.com/reqcore-inc/reqcore-priv/commit/73a551682980c35ac4e0059c54e2b72539c8af59))
* **applications:** compact "Updated by candidate" strip for recruiters ([c924e62](https://github.com/reqcore-inc/reqcore-priv/commit/c924e624d2b1b1cd45cb81cc519ea109e95224a1))
* **applications:** living application — applicants update their application after applying ([b6cbcfc](https://github.com/reqcore-inc/reqcore-priv/commit/b6cbcfc8862b39d97d3d175304456abe67bdc40d))
* **applications:** living application — applicants update their application after applying ([1be706e](https://github.com/reqcore-inc/reqcore-priv/commit/1be706e9e48e8d3892fc0cddf556c99da4106f8f))
* **applications:** living application — applicants update their application after applying ([#342](https://github.com/reqcore-inc/reqcore-priv/issues/342)) ([b6cbcfc](https://github.com/reqcore-inc/reqcore-priv/commit/b6cbcfc8862b39d97d3d175304456abe67bdc40d))
* **applications:** setting to turn living applications on or off ([6effdfa](https://github.com/reqcore-inc/reqcore-priv/commit/6effdfa50cbc7e71721edadaa77e8875f503d894))
* **auth:** prefill Norwegian demo login and show sample-data notice ([89e2057](https://github.com/reqcore-inc/reqcore-priv/commit/89e2057a2a71ba812e26abd1898d42815506735f))
* **auth:** prefill Norwegian demo login and show sample-data notice ([2199d57](https://github.com/reqcore-inc/reqcore-priv/commit/2199d57e937c33c6be3b6e2d49c2673de2f4145b))
* **career:** launch professional career page builder ([e03f86d](https://github.com/reqcore-inc/reqcore-priv/commit/e03f86d308b6b9dc733e0e5f16fddf7ce4ba9bff))
* Create a candidate by dropping in their CV ([cb5352a](https://github.com/reqcore-inc/reqcore-priv/commit/cb5352ad1940d78cb3efd0580fd104f22419e449))
* dashboard needs-attention counts and lifecycle activation emails ([006d9fb](https://github.com/reqcore-inc/reqcore-priv/commit/006d9fbbc8900960fdd0ad646ddba43caa9991bd))
* **dashboard:** surface what actually needs attention ([17f6068](https://github.com/reqcore-inc/reqcore-priv/commit/17f6068dd876a56f11a4e7eb1542ec2d93fa91eb))
* **founder:** add founder console for demo workspaces and pilots ([4ef90b5](https://github.com/reqcore-inc/reqcore-priv/commit/4ef90b5fb1b7f8345b4b0b44ba18416f966deabf))
* Implement AI screening question and rule generation ([1f3a0fb](https://github.com/reqcore-inc/reqcore-priv/commit/1f3a0fb41cd42963593e84d380a1236ddb2f2bb4))
* Implement Chatbot and Model Selection ([0b111b2](https://github.com/reqcore-inc/reqcore-priv/commit/0b111b2cd9213ef19e5f48f0864b7eaa40a1faff))
* Improve UI navigation and interaction ([63a2968](https://github.com/reqcore-inc/reqcore-priv/commit/63a2968ac3c7cb014d65d448effa9d32c59521a7))
* job distribution ([8539161](https://github.com/reqcore-inc/reqcore-priv/commit/853916154ca36bb777cce07594a6b3bac64fa11f))
* **legal:** clickwrap acceptance at sign-up with a versioned record (C1) ([6fee3b4](https://github.com/reqcore-inc/reqcore-priv/commit/6fee3b43b9e37852f7f72141f62d014458b6404e))
* **lifecycle:** emit activation-funnel events to Resend Automations ([2c35b1b](https://github.com/reqcore-inc/reqcore-priv/commit/2c35b1b2de0e4165e594218673c74e13f4cdef3c))
* **notes:** clearer private notes UI with real profile pictures ([b02193d](https://github.com/reqcore-inc/reqcore-priv/commit/b02193d6d6a2bec3cf5e97a3d6cc1928cf6231b7))
* **notes:** modern note editor that never wraps into its button ([47c0586](https://github.com/reqcore-inc/reqcore-priv/commit/47c0586339c58795ef03b962ac7f5b95cba16aca))
* **notes:** private notes visible only to their author ([011bbeb](https://github.com/reqcore-inc/reqcore-priv/commit/011bbeb0a990deadd0daa9d598e8933219266328))
* **notes:** private notes, editable PR demo and quieter sign-up hint ([f57fe24](https://github.com/reqcore-inc/reqcore-priv/commit/f57fe247f742d7621a20fba9c65e78ed2f826305))
* **notes:** private notes, editable PR demo and quieter sign-up hint ([#339](https://github.com/reqcore-inc/reqcore-priv/issues/339)) ([f57fe24](https://github.com/reqcore-inc/reqcore-priv/commit/f57fe247f742d7621a20fba9c65e78ed2f826305))
* Prevent full-page loading state during background refetch ([a648803](https://github.com/reqcore-inc/reqcore-priv/commit/a648803fad686d7020127c3c0dcc52d6c9074bcf))
* **preview:** demo is editable in Railway PR environments only, automatically ([b385bdc](https://github.com/reqcore-inc/reqcore-priv/commit/b385bdc071c6710773469b8bf175873537100919))
* **preview:** opt-in editable demo in Railway PR environments ([42e19c0](https://github.com/reqcore-inc/reqcore-priv/commit/42e19c0431068d30b00bb7c865ab3a60f3b4ad5d))
* profesional career page ([ea6f305](https://github.com/reqcore-inc/reqcore-priv/commit/ea6f3057408d8218210f5481f5b1eedabe8c09cb))
* Refactor email verification and onboarding survey UI ([594fb80](https://github.com/reqcore-inc/reqcore-priv/commit/594fb8038cb562fd6d1db2dfd5fab026e40147a0))
* Track application read receipts per user ([0122023](https://github.com/reqcore-inc/reqcore-priv/commit/0122023e05e3591dab02509931a2753a8927238b))


### 🐛 Bug Fixes

* Accept candidate replies from prior conversation addresses and Railway PR deployment ([b43caaf](https://github.com/reqcore-inc/reqcore-priv/commit/b43caafb96877d5fce141ce91e03e630660b659d))
* Allow skipping interview scheduling in sidebar ([2c2b894](https://github.com/reqcore-inc/reqcore-priv/commit/2c2b89479287fe4cc86af7385507ddd2030c74c2))
* **build:** raise Node heap limit for nuxt build ([aaf3c96](https://github.com/reqcore-inc/reqcore-priv/commit/aaf3c969834b700360677fa4e7cee725d7c98ec2))
* **calendar:** import only the googleapis calendar and oauth2 modules ([225b6d4](https://github.com/reqcore-inc/reqcore-priv/commit/225b6d4a78a5ebcf3dfeaf55f0902a0e8cf5a9df))
* **calendar:** resolve the googleapis deep imports to index.js ([ea4a1ea](https://github.com/reqcore-inc/reqcore-priv/commit/ea4a1ea187dabc00f3b9da7016d4e0c519ae3701))
* **career-builder:** merge duplicate class attribute on the video URL input ([299369b](https://github.com/reqcore-inc/reqcore-priv/commit/299369b51035ed38877b579ef7a2750f084d324a))
* **career-builder:** work around vue-tsc 3.3.12 template codegen bugs ([b5584bd](https://github.com/reqcore-inc/reqcore-priv/commit/b5584bd73005e944076a3037319a09bc0f4cb8a3))
* **career-builder:** work around vue-tsc 3.3.12 template codegen bugs ([73d95da](https://github.com/reqcore-inc/reqcore-priv/commit/73d95dacd1b4ec73f94c96753f54cf660f9a3697))
* **deps:** bump html-to-text to pull in patched deepmerge-ts ([c9b9880](https://github.com/reqcore-inc/reqcore-priv/commit/c9b9880fc16a12d90a84a43323323d163895daf2))
* **deps:** pin brace-expansion and postcss to patched versions ([d510662](https://github.com/reqcore-inc/reqcore-priv/commit/d510662e5358a186ce2857a9e4840f4e0f17af30))
* **drill:** attach a document per candidate, not just the first ([fc02466](https://github.com/reqcore-inc/reqcore-priv/commit/fc024660cf490b5860011be524d004066cac3735))
* **drill:** compare every restored document, not just the first ([740b16b](https://github.com/reqcore-inc/reqcore-priv/commit/740b16b2f3870edee57ca7ac13a17450c2d16cb5))
* **gdpr:** close the four erasure leaks (C4) ([9f9c10c](https://github.com/reqcore-inc/reqcore-priv/commit/9f9c10cafa13da309d74ab54dae5c8ff90b9a167))
* **gdpr:** make AI screening opt-in and disclosed to candidates (C3) ([fe10557](https://github.com/reqcore-inc/reqcore-priv/commit/fe1055730b1f7cf43eb8ddc214812789d2a01957))
* **gdpr:** make tracking code match the privacy policy (C2) ([5aee137](https://github.com/reqcore-inc/reqcore-priv/commit/5aee1377c06359358f51a37908c587672265c345))
* **gdpr:** ungate retention controls from the Scale plan (C5) ([d25df26](https://github.com/reqcore-inc/reqcore-priv/commit/d25df26389769e1bf2a896cbdebf2ac51e21621b))
* **gdpr:** ungate retention controls from the Scale plan (C5) ([7f69896](https://github.com/reqcore-inc/reqcore-priv/commit/7f69896cc234914cf7e9fb7c0831d12a4d54e9d1))
* **i18n,e2e:** add 30 missing locale keys and fix country-step race ([d68f57b](https://github.com/reqcore-inc/reqcore-priv/commit/d68f57b29afaefb7a8e44d8116106acc96f1ef3a))
* Improve application submission and stability ([b42d243](https://github.com/reqcore-inc/reqcore-priv/commit/b42d2431c2ba472369d552d55f49bdcdc0f7407b))
* **interviews:** stop sending empty applicationId from the pipeline page ([377d26d](https://github.com/reqcore-inc/reqcore-priv/commit/377d26d5fafb9d1808fb35f2bd505cbbc5ac05e9))
* **interviews:** stop sending empty applicationId from the pipeline page ([aed094b](https://github.com/reqcore-inc/reqcore-priv/commit/aed094b7dcaa15721c1145674a0568b9bdf0ae3b))
* keep application read receipts out of the demo org ([5b73a85](https://github.com/reqcore-inc/reqcore-priv/commit/5b73a85243eb540224c4c978de78b930955869f7))
* name the markdown description field and retarget wizard preview tests ([c4d4e12](https://github.com/reqcore-inc/reqcore-priv/commit/c4d4e12e5f9260a9895cd35c9817eab5a6fd2f8a))
* **privacy:** stop naming Reqcore as processor on self-hosted notices ([84ce9d0](https://github.com/reqcore-inc/reqcore-priv/commit/84ce9d0c2fb27d4d7372790e5c634aaa568b4327))
* **privacy:** stop naming Reqcore as processor on self-hosted notices ([d1828be](https://github.com/reqcore-inc/reqcore-priv/commit/d1828bee3d17c9896baff4168c2a0a740f4ecdde))
* resolve typecheck errors in sample job form and share copy ([a8ba401](https://github.com/reqcore-inc/reqcore-priv/commit/a8ba4013342c4ef512f36bdf16dbcbeb8f48e355))
* return 400 for malformed applicationId instead of raw ZodError ([48055f0](https://github.com/reqcore-inc/reqcore-priv/commit/48055f07f6284fe8a5090f86994e0cec93baa996))
* return 400 for malformed applicationId query instead of raw ZodError ([7080391](https://github.com/reqcore-inc/reqcore-priv/commit/7080391b165ab08fbab2edcc0ba00ccb8fcf531f))
* **security:** keep manage links out of logs and analytics, harden the save path ([b67ecb3](https://github.com/reqcore-inc/reqcore-priv/commit/b67ecb3c8b48698a7432ae107d5fa2d4e7fe6e40))
* **security:** upgrade better-auth to 1.7.14 and nuxt to 4.6.3, clear audit findings ([27e15d6](https://github.com/reqcore-inc/reqcore-priv/commit/27e15d66004aee8ff7b8bfc415e45326234f5c7d))
* **security:** upgrade better-auth to 1.7.14 and nuxt to 4.6.3, clear audit findings ([94bce15](https://github.com/reqcore-inc/reqcore-priv/commit/94bce156d08decb0ec508e0ca5fcc241e01b4a74))
* **selfhost:** replace the removed minio/minio image with pgsty/minio ([83bfd73](https://github.com/reqcore-inc/reqcore-priv/commit/83bfd73f9b554205c7f66b8649e606a148b47076))
* **selfhost:** restore installs, clear advisories, put dependencies on autopilot ([7833de8](https://github.com/reqcore-inc/reqcore-priv/commit/7833de808990fb1c3f8c22aa642ef4f239461ba4))
* ship the pdfjs worker so PDF CVs can be read in production ([2d970e4](https://github.com/reqcore-inc/reqcore-priv/commit/2d970e468b0a90156e1f802232c11272b59082b7))
* ship the pdfjs worker so PDF CVs can be read in production ([430a844](https://github.com/reqcore-inc/reqcore-priv/commit/430a8449b471d7ac1ff3ceee7fbdb933a51e6cf3))
* **sign-up:** replace the terms banner with one quiet hint line ([9c8044d](https://github.com/reqcore-inc/reqcore-priv/commit/9c8044d0dd4e43b3c73ad1a108c16fa1b24b9423))


### 📝 Documentation

* **claude:** note the required Conventional Commit PR title format ([09f38c9](https://github.com/reqcore-inc/reqcore-priv/commit/09f38c9fa39d78358ab0bdaa67b96bb65ee6d189))


### ♻️ Refactoring

* **ui:** shared button, input and card classes across the app ([efa43cb](https://github.com/reqcore-inc/reqcore-priv/commit/efa43cb235e647e95b5c87d6f8722a2ac79363c8))
* **ui:** shared button, input and card classes across the app ([7846318](https://github.com/reqcore-inc/reqcore-priv/commit/784631833584d039adef83a27f3f982a6624e3b9))


### 🧪 Testing

* **e2e:** expect the self-hosted privacy notice in CI ([6e27ee3](https://github.com/reqcore-inc/reqcore-priv/commit/6e27ee3f2d46f4c761af441428cf0e22f5c05ec2))
* **interview-booking:** sign the token test with a future expiry ([b4e851d](https://github.com/reqcore-inc/reqcore-priv/commit/b4e851df4cb394f1ced8564c83f19d40ad14afa1))
* **interview-booking:** sign the token test with a future expiry ([b4b0e1d](https://github.com/reqcore-inc/reqcore-priv/commit/b4b0e1d4e31e3ac4ead4fe94e939095ce938d988))


### 🏗️ Build & CI

* build Docker images on native arm64 runners ([b6ed2ab](https://github.com/reqcore-inc/reqcore-priv/commit/b6ed2ab04811d965410b7f0e1450258e8499afe6))
* copy .npmrc into the Docker build stage ([185025f](https://github.com/reqcore-inc/reqcore-priv/commit/185025f1b0eb9ef71048f08edc60cf7b55fd9497))
* **deps:** put dependency updates on autopilot ([1bf72f0](https://github.com/reqcore-inc/reqcore-priv/commit/1bf72f06e8594d074028619d6263ac837f1af9bb))
* **docker:** build each platform on a native runner ([1ebf16e](https://github.com/reqcore-inc/reqcore-priv/commit/1ebf16e760530350aac40246a4180de89b10ab1b))
* **drill:** attach documents to seeded data before the restore drill ([e9ef3f6](https://github.com/reqcore-inc/reqcore-priv/commit/e9ef3f6802be35013fd3c59f80d3598a38a7686a))
* keep at most one Railway PR environment alive ([589337e](https://github.com/reqcore-inc/reqcore-priv/commit/589337e466138c7b940389148686d7a3ee19eefd))
* keep at most one Railway PR environment alive ([12078fd](https://github.com/reqcore-inc/reqcore-priv/commit/12078fd758598ec06f43485a298ee1bd2fdb6f4b))
* pin peer-dependency resolution mode in the repo npmrc ([525944d](https://github.com/reqcore-inc/reqcore-priv/commit/525944da40ff5ca4eaec0b25e083d306328f9ac4))

## [1.6.0](https://github.com/reqcore-inc/reqcore/compare/v1.5.0...v1.6.0) (2026-07-18)


### ✨ Features

* add ApplicationBuilderPreview and ApplicationFormBody components for candidate application preview and submission ([5118b6e](https://github.com/reqcore-inc/reqcore/commit/5118b6edb875296e5884f2eeed07a15c705b0857))
* add branded career pages, ai config, and models ([7e9bcf6](https://github.com/reqcore-inc/reqcore/commit/7e9bcf627cd1ab66e972bfb431204611c2043847))
* add end-to-end tests for privacy retention and GDPR compliance flows ([a0e2b58](https://github.com/reqcore-inc/reqcore/commit/a0e2b584cef92342fe46fe79daefb75ddc3c9272))
* add public pricing section component and onboarding survey ([38e32a9](https://github.com/reqcore-inc/reqcore/commit/38e32a9e7b7a4cb23652cddebd9da32dda0cb197))
* **ai:** implement budget management and observability for AI analysis runs ([f7a18f6](https://github.com/reqcore-inc/reqcore/commit/f7a18f6d70442931cb08749586f52bda34cb1abb))
* **billing:** add billing plans and authorization logic ([86dd691](https://github.com/reqcore-inc/reqcore/commit/86dd6917befc8c2383872b6313ef0b6f95b3cbaa))
* **billing:** add Stripe billing ([48a961c](https://github.com/reqcore-inc/reqcore/commit/48a961c8fe8c6a625cfc2dc423c25b1b3d96394a))
* **billing:** enable Stripe promotion codes ([357c9b1](https://github.com/reqcore-inc/reqcore/commit/357c9b1ed61060570030670a50fe4ced54c8a9a8))
* enable GDPR cleanup sweep in E2E tests and validate cleanup response ([dd16794](https://github.com/reqcore-inc/reqcore/commit/dd16794c4a8d720bc8ae196b650d178394212b5a))
* enforce demo account isolation and organization access restrictions ([f47296e](https://github.com/reqcore-inc/reqcore/commit/f47296e91bcc3dad116d25152d8791a7d999c054))
* enforce demo account isolation and organization access restrictions ([72433b9](https://github.com/reqcore-inc/reqcore/commit/72433b9c23bc0a9aaa28c03db36c97e86f01e0cf))
* enhance GDPR retention and erasure processes with improved confirmation and settings ([6e110c3](https://github.com/reqcore-inc/reqcore/commit/6e110c36fe007b131080025a2bb4c3b147091370))
* enhance job creation wizard with validation and schema updates; limit questions and criteria ([b128764](https://github.com/reqcore-inc/reqcore/commit/b12876452e1a35c4b9a7e578c6115379aebba03b))
* enhance job question validation and update schemas; add question state validation and tests ([18bdd9f](https://github.com/reqcore-inc/reqcore/commit/18bdd9f7952bd69384f63223012b99c2fe4af10b))
* handle organization update and delete errors with proper error handling ([989cca3](https://github.com/reqcore-inc/reqcore/commit/989cca3c21359e2dc788c96d91fa8596a9b17de5))
* implement candidate erasure service and GDPR retention logic ([8692040](https://github.com/reqcore-inc/reqcore/commit/869204063470a88b060b03a33f353250545291ac))
* implement candidate erasure service and GDPR retention logic ([b2910f8](https://github.com/reqcore-inc/reqcore/commit/b2910f8592b8a92936076c494f6710c5c11f7a79))
* implement candidate retention and erasure processes ([7ee6ee3](https://github.com/reqcore-inc/reqcore/commit/7ee6ee315a1c9293e1777f8f1992b486fbda1085))
* implement onboarding survey database storage ([ec6c3a0](https://github.com/reqcore-inc/reqcore/commit/ec6c3a0ee3d241e52e7f5bd4983530aa7f417904))
* **jobs:** polish job creation wizard ([1926a8a](https://github.com/reqcore-inc/reqcore/commit/1926a8a3ff3d0a2fee39b4608e303dd48d899f0b))
* Redesign application confirmation page ([0ae894f](https://github.com/reqcore-inc/reqcore/commit/0ae894fe1f84a2644def8d372ce576d55c72609f))
* Refactor interview scheduling and add messaging ([88bdece](https://github.com/reqcore-inc/reqcore/commit/88bdece8b1b77e76954baafae3f9f1905b1f14fa))
* transition to open-core model ([e0944b0](https://github.com/reqcore-inc/reqcore/commit/e0944b01461f80cdd0f899db7e54a839c5b85031))
* update demo showcase to redirect to sign-in with prefilled demo credentials ([5625a56](https://github.com/reqcore-inc/reqcore/commit/5625a56aa57ac08a22fdeb943fe099b9f4e60934))
* update dialog type for candidate erasure confirmation and refine legal hold handling in delete API ([bd2d156](https://github.com/reqcore-inc/reqcore/commit/bd2d156948545fd1b9e8367f35b2eec510aab7a1))


### 🐛 Bug Fixes

* align self-hosted billing copy ([b023b71](https://github.com/reqcore-inc/reqcore/commit/b023b71fd11036994d193ca7f642c97a06bd7d9d))
* **e2e:** handle onboarding survey redirect after org creation ([3ed0630](https://github.com/reqcore-inc/reqcore/commit/3ed06307880b7d0cfb5bf5eff7b89d52bd5de450))
* improve log handling in migration and S3 bucket readiness checks ([29fa699](https://github.com/reqcore-inc/reqcore/commit/29fa699bd64d8facb4828b668ddf1c4362ac9035))
* refine rate limiting logic for production environment ([0d9c219](https://github.com/reqcore-inc/reqcore/commit/0d9c21917b10981788017940bc15eddb3a5b1eae))
* sync npm lockfile ([e6d884e](https://github.com/reqcore-inc/reqcore/commit/e6d884e366a339edf1961976f1285d015d737306))
* tolerate partial stripe billing env ([c9d702f](https://github.com/reqcore-inc/reqcore/commit/c9d702f20d2608d70918ac823d124c842d5040d6))


### ♻️ Refactoring

* remove JobQuestions component to streamline job wizard UI ([69ace61](https://github.com/reqcore-inc/reqcore/commit/69ace611d11ac8c557803b94e33d906cdbf16e11))
* remove unused aiScoringChosen state and update form storage logic; add debug sign-in page script ([9b20abd](https://github.com/reqcore-inc/reqcore/commit/9b20abd91c3150596b1f882e80fc9cb1cfb7cae0))
* update comments to clarify indexing rules for public marketing pages ([c919014](https://github.com/reqcore-inc/reqcore/commit/c919014db4ed60763802ab1577339893d341b396))


### 🧪 Testing

* enhance organization delete error handling in auth client tests ([d533052](https://github.com/reqcore-inc/reqcore/commit/d533052ec7d423310240d75bf7a4a7e54b4b5947))


### 🏗️ Build & CI

* wait for migration startup log ([24f5136](https://github.com/reqcore-inc/reqcore/commit/24f513685f9825040b60f9d3516689c80376523e))

## [1.5.0](https://github.com/reqcore-inc/reqcore/compare/v1.4.0...v1.5.0) (2026-05-17)


### ✨ Features

* add pgDumpEnv utility to secure environment variable handling ([6fe4900](https://github.com/reqcore-inc/reqcore/commit/6fe490000487779ad008277ee650ded375bdbcf9))
* enhance color mode functionality and improve UI responsiveness ([8068e4e](https://github.com/reqcore-inc/reqcore/commit/8068e4ec7eecb6c087d6ae45e6ce2a3e6c60374e))
* implement nonce-based CSP middleware for enhanced security ([bfb4483](https://github.com/reqcore-inc/reqcore/commit/bfb44830d3205dc9e8c5392fdabdb8da4ed37a5e))
* implement nonce-based CSP middleware for enhanced security ([6fe4900](https://github.com/reqcore-inc/reqcore/commit/6fe490000487779ad008277ee650ded375bdbcf9))


### 🐛 Bug Fixes

* enhance rate limiting logic and add tests ([6fe4900](https://github.com/reqcore-inc/reqcore/commit/6fe490000487779ad008277ee650ded375bdbcf9))
* update comments for clarity and enhance rate limiting logic in production ([921ea39](https://github.com/reqcore-inc/reqcore/commit/921ea399bc35fbb006274d98faf7433fedf88aa5))
* update overrides to resolve high-severity CVEs blocking dep PRs ([a1edd32](https://github.com/reqcore-inc/reqcore/commit/a1edd32486b91edc60dec80e95d74b8c6d24b877))


### 🧪 Testing

* add security tests for recent fixes ([6fe4900](https://github.com/reqcore-inc/reqcore/commit/6fe490000487779ad008277ee650ded375bdbcf9))
* add unit tests for pgDumpEnv utility ([6fe4900](https://github.com/reqcore-inc/reqcore/commit/6fe490000487779ad008277ee650ded375bdbcf9))

## [1.4.0](https://github.com/reqcore-inc/reqcore/compare/v1.3.0...v1.4.0) (2026-04-30)


### ✨ Features

* add AI chatbot feature with configuration, access control, and attachment management ([e139b72](https://github.com/reqcore-inc/reqcore/commit/e139b7296c1f3b0275ade32f5f44bac373559bf3))
* add AI chatbot feature with configuration, access control, and attachment management ([912d55d](https://github.com/reqcore-inc/reqcore/commit/912d55d864efee44bf6f17c18c4dff77dfd0a86a))
* add ApplicationDetailDrawer and CandidateDetailDrawer components ([1371e7d](https://github.com/reqcore-inc/reqcore/commit/1371e7ddfdefb09d152b3945951c5abbce068602))
* add column visibility management to Applications and Candidates views ([a5237a5](https://github.com/reqcore-inc/reqcore/commit/a5237a54448cc5f6de88e2509d44ee3701e96975))
* add docker entrypoint script to derive NUXT_PUBLIC_* flags from environment variables ([39e098e](https://github.com/reqcore-inc/reqcore/commit/39e098ece0e8823513be402a8d68636bd3ebea3d))
* add Docker support with pre-built image instructions and CI workflow ([753b37e](https://github.com/reqcore-inc/reqcore/commit/753b37ea15eeb3c8ccbe6249d634d736574da13a))
* add Docker support with pre-built image instructions and CI workflow ([6f9223d](https://github.com/reqcore-inc/reqcore/commit/6f9223d520baa5dada4379cd175c78738837d290))
* add document re-parsing functionality and improve error handling in candidate analysis ([8842c6f](https://github.com/reqcore-inc/reqcore/commit/8842c6fb69b78b3f07326bba98c14032ff7a02e6))
* add experience level and quick notes fields to job and candidate schemas ([d36b5a0](https://github.com/reqcore-inc/reqcore/commit/d36b5a07ae2aecb0ffc3faa52eabf5219f8da468))
* add new migration entries for candidate demographics organization settings and salary negotiable ([36e3e81](https://github.com/reqcore-inc/reqcore/commit/36e3e8171fc367c89afe17c38522e0ea447e0911))
* add Nitro plugin to recompute public auth-provider flags at server startup ([6b7b699](https://github.com/reqcore-inc/reqcore/commit/6b7b6999a6c12f21009f8bd9b474412fdf86c9fc))
* add OIDC SSO environment validation and unit tests ([1b23af3](https://github.com/reqcore-inc/reqcore/commit/1b23af31b04d150e277701401e29424a07f9b8a8))
* add organization localization settings and candidate demographics ([f828877](https://github.com/reqcore-inc/reqcore/commit/f828877ff1090cc9001ede9e5be3cfdfa26cec7f))
* add property management utilities and schemas ([a62eea1](https://github.com/reqcore-inc/reqcore/commit/a62eea1f5644ba0cd4cd892cea14a376746994ce))
* add property management utilities and schemas ([4dc5aad](https://github.com/reqcore-inc/reqcore/commit/4dc5aad0252a67306633b9f63e56d9d5737bce7d))
* add raw tag support for Docker image publishing ([29775cb](https://github.com/reqcore-inc/reqcore/commit/29775cb1b17d560f76bfe2e73e5d5dc2c5d99a9c))
* add salary input change handlers and update permissions for organization ([6c238c2](https://github.com/reqcore-inc/reqcore/commit/6c238c2fae2341639bde2f961ba1bbd36708044f))
* add site origin computation for dynamic redirect URI in SSO setup ([9e5aa68](https://github.com/reqcore-inc/reqcore/commit/9e5aa688006e9254bc44f4c93c180c300ed9ad12))
* add SSO provider schema and relations for better authentication integration ([62fdf39](https://github.com/reqcore-inc/reqcore/commit/62fdf399d79132e30889ded51b312642454de2f9))
* **ai-config:** add connection test functionality and update AI settings UI ([c9f4afd](https://github.com/reqcore-inc/reqcore/commit/c9f4afd15b8787ce4c9414db2bde7a21ed3ffc10))
* enhance authentication security with stricter password policy, email verification, and session management ([aaae17f](https://github.com/reqcore-inc/reqcore/commit/aaae17f66c6ee3f669843526c38d9f38983aa662))
* enhance forgot password functionality and improve SSRF protection ([8e0abd6](https://github.com/reqcore-inc/reqcore/commit/8e0abd6efcc1b1ad8bceacd32491d46909fea46c))
* enhance OIDC endpoint origin fetching to directly inject discovered origins into trusted-origins list ([ee34d86](https://github.com/reqcore-inc/reqcore/commit/ee34d86125e3de07b2ca0e200c52f94c4d8f87a2))
* Enhance PostHog proxy handling with explicit header management and error handling ([8b9ea20](https://github.com/reqcore-inc/reqcore/commit/8b9ea205c32b86e43268d2ffb26cc6972a9855cb))
* enhance property management with new color variables and update component interactions ([349ec6a](https://github.com/reqcore-inc/reqcore/commit/349ec6a76f2bec70a0b1410e1c8fdd990fa28600))
* enhance PropertyFilterBar and PropertySchemaEditor with improved element references and state management ([cd7524e](https://github.com/reqcore-inc/reqcore/commit/cd7524e4b7d716dc4c732ee88ca60d4c66c91c7e))
* enhance SSO sign-in and sign-up error handling, and enforce email requirement in profile mapping ([76c54b4](https://github.com/reqcore-inc/reqcore/commit/76c54b4026eb3de9e5aa6de57eaf682393f24a27))
* enhance trusted origins resolution for CSRF checks and OIDC discovery ([3c24417](https://github.com/reqcore-inc/reqcore/commit/3c244175cd07e428624217a6d609bd5d3ae155a5))
* enhance trusted origins resolution for SSO provider registration ([b5832b6](https://github.com/reqcore-inc/reqcore/commit/b5832b64c975c9dab88ba2a3b84208758bb1fbc9))
* enhance workflows and documentation for release process, including PR title linting and release verification ([4785db5](https://github.com/reqcore-inc/reqcore/commit/4785db56bd7d282ce28f63a18f3687c976c525e0))
* implement forgot password and reset password functionality ([aa00e89](https://github.com/reqcore-inc/reqcore/commit/aa00e8947d5c0b37410971624d3e036504ca8ceb))
* implement forgot password and reset password functionality ([ad864ef](https://github.com/reqcore-inc/reqcore/commit/ad864efff2456ad08aa7038d7f1e9a312263d9a9))
* implement OIDC endpoint origin prefetching for trusted origins resolution ([9c355ab](https://github.com/reqcore-inc/reqcore/commit/9c355abc6720fe129255107462472fada48ba76e))
* implement social sign-in for Google, GitHub, and Microsoft with configuration support ([d4ceaf8](https://github.com/reqcore-inc/reqcore/commit/d4ceaf811134d881af5fe74d70db78d85717f802))
* implement social sign-in for Google, GitHub, and Microsoft with configuration support ([0e4d4bd](https://github.com/reqcore-inc/reqcore/commit/0e4d4bd686c9c7014a149289f2e87b2c359c395d))
* Implement two-tier consent model for PostHog analytics ([0d51cd5](https://github.com/reqcore-inc/reqcore/commit/0d51cd53dbae1c20267a04220f2b6bd42e3ae2c9))
* Implement two-tier consent model for PostHog analytics ([ef7fee5](https://github.com/reqcore-inc/reqcore/commit/ef7fee50cfa5cf0fa079f264453cdba873fa97df))
* implement unique default chatbot agent constraint and enhance related logic for attachment management ([f11a78f](https://github.com/reqcore-inc/reqcore/commit/f11a78fced7dcc82e1a98bce28b94f2010bfe705))
* improve edit element reference handling in PropertyFilterBar ([486d0e1](https://github.com/reqcore-inc/reqcore/commit/486d0e148b7a10ba36d59931c776a26ea6b1ee77))
* refactor authentication handling to use runtime-config for providers and remove entrypoint script ([ad91cc9](https://github.com/reqcore-inc/reqcore/commit/ad91cc9ae61ee7d30c95fed4bc52cf09596ada1e))
* streamline authentication configuration by removing deprecated social sign-in options and enhancing OAuth token encryption ([b94ffd9](https://github.com/reqcore-inc/reqcore/commit/b94ffd925fc250c59aa397924a0e4b303406c342))
* update button styles for social sign-in and sign-up to improve user interaction ([d8d0e6e](https://github.com/reqcore-inc/reqcore/commit/d8d0e6ebbcb6456797051f6baeb6bddaec43f033))
* update color classes for property options to enhance visual consistency ([c827d56](https://github.com/reqcore-inc/reqcore/commit/c827d56f358dc18f0864444dc9ae051629f38d99))
* Update PostHog consent model to use sessionStorage for cookieless tracking ([1368dbb](https://github.com/reqcore-inc/reqcore/commit/1368dbb4da7efa58ed18eb041fff605565d7da7d))


### 🐛 Bug Fixes

* address CodeRabbit review comments on PR [#166](https://github.com/reqcore-inc/reqcore/issues/166) ([3b9e52b](https://github.com/reqcore-inc/reqcore/commit/3b9e52bd33c597346b6defeb0ab1d4c068b03feb))
* correct syntax error in prefetchOidcEndpointOrigins function ([3f6a56b](https://github.com/reqcore-inc/reqcore/commit/3f6a56bb21f3ca5648f1f8874c1579b07748bc7a))
* register migrations 0023 and 0024 in drizzle journal ([93ed4b1](https://github.com/reqcore-inc/reqcore/commit/93ed4b1cd341e3f8cb7d541fd7dd595241dd618b))
* remove orphaned code after &lt;/template&gt; in candidates/new.vue ([a976d8d](https://github.com/reqcore-inc/reqcore/commit/a976d8d45292e051d9a51a48fd348024ef56c9ca))
* resolve esbuild and typecheck errors in PR validation ([e3d9994](https://github.com/reqcore-inc/reqcore/commit/e3d9994ecc05cc03d4086443e97497e76156bc50))
* Rewrite Host headers in proxyRequest to prevent Cloudflare errors ([fee0be6](https://github.com/reqcore-inc/reqcore/commit/fee0be64df209fee9cddc1844863a395460b3c31))
* update token reference in release-please workflow to prioritize RELEASE_PLEASE_TOKEN ([7a57891](https://github.com/reqcore-inc/reqcore/commit/7a57891bcfae98080e9268a2d38bce5dec29c71d))
* update token reference in release-please workflow to use GITHUB_TOKEN ([b2733f8](https://github.com/reqcore-inc/reqcore/commit/b2733f89c69f3dfff1005368f8a15d6e49081ecd))

## [1.3.0](https://github.com/reqcore-inc/reqcore/compare/v1.2.0...v1.3.0) (2026-04-03)


### ✨ Features

* add AI configuration seeding and demo data reset script ([927cf1e](https://github.com/reqcore-inc/reqcore/commit/927cf1ed6fea90325e0dadf362b4ab2000c767f3))
* add db:reseed script and implement demo organization deletion script ([f0f8b2e](https://github.com/reqcore-inc/reqcore/commit/f0f8b2e41ec3fa0c315b5cf9167e89e371da9d3f))
* add Deploy on Railway badge to README, enhance ScoreBreakdown component with caching, and introduce DemoUpsellBanner component ([c372668](https://github.com/reqcore-inc/reqcore/commit/c372668570a16723870868c605382c0876cca3ab))
* add document parsing functionality ([e6279d0](https://github.com/reqcore-inc/reqcore/commit/e6279d004612cc1544f1f1c9f957cef55bb4440e))
* add robots.txt for SEO optimization and allow indexing of job board pages ([0c387ba](https://github.com/reqcore-inc/reqcore/commit/0c387ba70d0c46b26253f0fe62c26be72f7af2ca))
* add Settings page for job management and update job tabs in AppTopBar ([7dba4da](https://github.com/reqcore-inc/reqcore/commit/7dba4dac492d31a75b2d5faab176cbe4a693960f))
* add Source Tracking page with initial layout and SEO metadata ([750dc0b](https://github.com/reqcore-inc/reqcore/commit/750dc0bed5eb0daa790453ac7013485b525a7fa4))
* add tracking link schemas for creation, update, and querying ([9d60aaf](https://github.com/reqcore-inc/reqcore/commit/9d60aaf694787a6e65f527fed313535a312aa808))
* add tracking link schemas for creation, update, and querying ([558e054](https://github.com/reqcore-inc/reqcore/commit/558e054d71a8f8fc496d02f6876220ebf3f3bf83))
* add WordExtractor type declarations and update document permissions ([6f66efd](https://github.com/reqcore-inc/reqcore/commit/6f66efdbf34dbf38f1c6867dd9995f8001047dc3))
* **ai-analysis:** add AI analysis dashboard and stats endpoint with tests ([c09ea21](https://github.com/reqcore-inc/reqcore/commit/c09ea21741f63bf7b3c175418ff6ab552489c2d3))
* **ai:** enhance AI scoring and configuration with rate limiting and error handling improvements ([71f0185](https://github.com/reqcore-inc/reqcore/commit/71f0185d55c029cd8e20525828b4d196a426bd73))
* **analytics:** enhance PostHog consent management and user identification for GDPR compliance ([0632620](https://github.com/reqcore-inc/reqcore/commit/063262098bc4172c8ddecf6fa5a5740e45a9b338))
* **api:** add candidate timeline endpoint and tracking link stats endpoint ([46e1e15](https://github.com/reqcore-inc/reqcore/commit/46e1e154b5346f90b9bad0cd46ba7665f300aa04))
* **delete-demo-org:** invalidate sessions for demo organization before deletion ([b8ee811](https://github.com/reqcore-inc/reqcore/commit/b8ee81198f8f558ab921684ef1b27495fab0ab67))
* enhance analytics consent management with cross-domain linking and event buffering ([7a9dd82](https://github.com/reqcore-inc/reqcore/commit/7a9dd82ede3ae275c97f66ebbcd8efba0d0b6353))
* enhance analytics event handling by flushing pending events on consent and organization creation ([2212af8](https://github.com/reqcore-inc/reqcore/commit/2212af82b1d7ebb949bd3a50014fb40dd55ce8a9))
* enhance event tracking by persisting pending events in sessionStorage ([95c48ce](https://github.com/reqcore-inc/reqcore/commit/95c48cee281e4a35b0f237bcb88668812ed13011))
* enhance LanguageSwitcher component with drop-up option and impr… ([5aea684](https://github.com/reqcore-inc/reqcore/commit/5aea684d31412734786fd96b7816fc9322865936))
* enhance LanguageSwitcher component with drop-up option and improve layout for candidate and job detail pages ([ccc829e](https://github.com/reqcore-inc/reqcore/commit/ccc829ea2f757a9beb1f8be9c317fb435ca0106a))
* enhance mobile responsiveness and scrollbar visibility across components ([ab939bb](https://github.com/reqcore-inc/reqcore/commit/ab939bbd644264608e6788cfe48d04f71bb279d0))
* enhance mobile responsiveness and scrollbar visibility across components ([5ecc098](https://github.com/reqcore-inc/reqcore/commit/5ecc098d777b2141c696d4687f3baa54c96de4b3))
* enhance resume parser with PDF polyfills and dynamic import for pdf-parse ([2d6dea5](https://github.com/reqcore-inc/reqcore/commit/2d6dea5bb7a2d92150cca330cbd334526cd619e4))
* enhance timeline functionality with collapsible sections and candidate grouping ([b8c6ab9](https://github.com/reqcore-inc/reqcore/commit/b8c6ab91f9b8d5dcb8e71186b4c10198ea394a10))
* Implement AI scoring system with provider integration and criteria management ([6ba3159](https://github.com/reqcore-inc/reqcore/commit/6ba31596f7fe239611901b99c2c60f430166e84a))
* Implement AI scoring system with provider integration and criteria management ([8158718](https://github.com/reqcore-inc/reqcore/commit/8158718f8421903c5df639bb5731f6361d39685f))
* implement autoScoreApplication for AI-driven application scoring ([5222980](https://github.com/reqcore-inc/reqcore/commit/5222980ea02aa92fa44b048157717bc23c3e370a))
* implement combined demo-check and sign-out endpoint for fresh sign-up flow ([a5632bd](https://github.com/reqcore-inc/reqcore/commit/a5632bd865610f6f1a4fb9196df9b95d06d9db93))
* implement demo-aware signup redirect with server-side session check ([092d324](https://github.com/reqcore-inc/reqcore/commit/092d3241a96ff78b7ddc9068c1c0f8bfac6e00ba))
* implement internationalization for navigation and hero sections across multiple languages ([7720fc8](https://github.com/reqcore-inc/reqcore/commit/7720fc85fb3dba24fda9f87dc595522e235504ef))
* implement server-side demo organization check for fresh sign-up flow ([3075a17](https://github.com/reqcore-inc/reqcore/commit/3075a17cb9d87c64a81d947bd51efb5e99f34583))
* implement Timeline page with activity log and infinite scroll functionality ([5b1c694](https://github.com/reqcore-inc/reqcore/commit/5b1c6941af4b4f203cc9ad0a784bce01b7e25017))
* implement Timeline page with activity log and infinite scroll functionality ([abda1a3](https://github.com/reqcore-inc/reqcore/commit/abda1a3e325feb919d51e6887d0bf69c7c76bb0e))
* implement tracking for various user actions and API events in the application ([674993c](https://github.com/reqcore-inc/reqcore/commit/674993c330ee1c3200015e8a51d243cfa662d40c))
* improve demo organization check by ensuring demo slug is validated before redirecting ([b60b9bc](https://github.com/reqcore-inc/reqcore/commit/b60b9bc9a102c4086fb30cc32b0d90d057aaecea))
* **jobs:** add remote status and experience level fields to job creation form ([405ee5b](https://github.com/reqcore-inc/reqcore/commit/405ee5bb9c2f7b7123ef6067855403b05410e869))
* **jobs:** enhance job application form with AI integration warnings and improved field descriptions ([2bcae86](https://github.com/reqcore-inc/reqcore/commit/2bcae86ee89f51364f11a406ec2b26ff6ffcd936))
* **logging:** integrate OpenTelemetry for structured logging to PostHog ([3f62f29](https://github.com/reqcore-inc/reqcore/commit/3f62f29793dffe3eea610c6c738cedd2f95104ed))
* **logging:** refine log attributes type for improved type safety in PostHog API tracking ([38f46b3](https://github.com/reqcore-inc/reqcore/commit/38f46b3711e1fe3a200c86067a2ce2fe685c8ad6))
* **logging:** replace console.error with structured logging for error handling across multiple modules and add Vitest setup for logging stubs ([ded88f8](https://github.com/reqcore-inc/reqcore/commit/ded88f8f683ee3f3038ca1ae4b95ba7d63ae63ad))
* **logging:** replace console.error with structured logging for error handling across various modules ([4451b95](https://github.com/reqcore-inc/reqcore/commit/4451b954f7329ed9dc6bedb76225503551bbafec))
* migrate analytics consent management from localStorage to cross-domain cookies ([59e5e33](https://github.com/reqcore-inc/reqcore/commit/59e5e33026451c640acea1ef9b977d617aec6fdd))
* propagate source tracking parameters through job application flow ([60bdc55](https://github.com/reqcore-inc/reqcore/commit/60bdc55ef55390744aaa8555506cdd741352a323))
* refactor demo session checks to use user email for demo account detection ([c747d24](https://github.com/reqcore-inc/reqcore/commit/c747d24f346f6169444abfee2d163ab221fe6cd2))
* refactor demo sign-up flow by removing demo-fresh-signup endpoint and handling session checks in fresh-signup component ([58be8e0](https://github.com/reqcore-inc/reqcore/commit/58be8e0096005c8ffad56937134cc3abbc7126c8))
* refactor demo sign-up flow by replacing POST endpoint with GET for better cookie handling ([e4268eb](https://github.com/reqcore-inc/reqcore/commit/e4268eb346df996379bae987705dada182fe78df))
* refactor timeline component to simplify candidate grouping and remove unused action groups ([8d226c8](https://github.com/reqcore-inc/reqcore/commit/8d226c86819743f46a6b80d615d81c4be6f2c8ea))
* **session-management:** implement session expiration handling and UI feedback for demo accounts ([3a6c1f4](https://github.com/reqcore-inc/reqcore/commit/3a6c1f40922df16520f679d58789e02aaa34e3ab))
* **source-tracking:** add tracking links management and attribution ([8d25601](https://github.com/reqcore-inc/reqcore/commit/8d256017c9bed1a279cebaeda93fa5c34be27a29))
* **source-tracking:** enhance tracking links management with dynamic URL generation and sorting functionality ([877d03c](https://github.com/reqcore-inc/reqcore/commit/877d03c1b515864f9204f3b9eeff6a7da53636f2))
* **timeline:** enhance timeline action styles and status badges ([475e643](https://github.com/reqcore-inc/reqcore/commit/475e6433d665afb2bf364bd418319419685cc62b))
* **timeline:** implement TimelineDateLink component for date navigation and update date displays across applications ([be4a438](https://github.com/reqcore-inc/reqcore/commit/be4a438047c830bf0f2d5ad59973398e231fc818))
* **tracking-links:** implement collision handling for unique tracking code generation and enhance validation for tracking codes ([88489e6](https://github.com/reqcore-inc/reqcore/commit/88489e604485fb35b343ac8f795517eed1e1377e))
* update button labels for clarity and consistency in job creation flow ([850383c](https://github.com/reqcore-inc/reqcore/commit/850383c81066470f665bc3fb323619f8a0c134d4))
* update Open Graph image and disable exception autocapture in server config ([ad98fae](https://github.com/reqcore-inc/reqcore/commit/ad98faee2ee4678e8fbfc852add91e26c5184c15))
* update scoring criteria steps in candidate application, job creation, and resume upload tests ([30d87f0](https://github.com/reqcore-inc/reqcore/commit/30d87f07583d4eba9dbf3db35a0e604425ebcfb9))


### ♻️ Refactoring

* update layout and styling for settings pages ([2cb9723](https://github.com/reqcore-inc/reqcore/commit/2cb97235c7f4a0282268edddbc2983d134f020a9))
* update status and transition classes for improved UI consistency ([597f069](https://github.com/reqcore-inc/reqcore/commit/597f069962e0b0677d04f555dd9a6c74bdeaa6ce))

## [1.2.0](https://github.com/reqcore-inc/reqcore/compare/v1.1.0...v1.2.0) (2026-03-16)


### ✨ Features

* add email template management system ([616ada5](https://github.com/reqcore-inc/reqcore/commit/616ada516992a2fd7c33b941b7b12f7a6b5467c0))
* add email template validation schemas and pre-made templates ([7879e38](https://github.com/reqcore-inc/reqcore/commit/7879e38e2e54f7f3ac07d84faec3e36103ea0ded))
* add fullscreen toggle functionality to job detail view ([a94e4b6](https://github.com/reqcore-inc/reqcore/commit/a94e4b628922e41154abbeafd351be67e33e5685))
* add functionality to move applications directly to interview stage without scheduling ([22e6a0a](https://github.com/reqcore-inc/reqcore/commit/22e6a0ac2a80c41d5e38ca2164f7cf70fd3c4832))
* add Greenhouse vs Open Source ATS comparison article and enhance existing content with links ([8c2e225](https://github.com/reqcore-inc/reqcore/commit/8c2e2259b71cdf52405378c514594b3feed8b1c1))
* add iCalendar generation for interview invitations ([57e692a](https://github.com/reqcore-inc/reqcore/commit/57e692a253befb4675487e58ef2d5475b284a218))
* add interview scheduling functionality with sidebar integration ([0eb29b0](https://github.com/reqcore-inc/reqcore/commit/0eb29b068d38f04f7289589051e9d53d4c5a2f57))
* add interview validation schemas for creation, updating, and querying ([a93da4e](https://github.com/reqcore-inc/reqcore/commit/a93da4ec16862dacd43ebb9efbb339a84492f502))
* add interview validation schemas for creation, updating, and querying ([be8f623](https://github.com/reqcore-inc/reqcore/commit/be8f62375cb7a5798f9133dcf454eea7f835617b))
* add interviews dashboard page with filtering, editing, and deleting functionalities ([59bdb36](https://github.com/reqcore-inc/reqcore/commit/59bdb36d5ba33a280f20c39ceb9b9eb53fa2eeec))
* add middleware for 301 redirect from legacy domain to canonical domain ([5525cf6](https://github.com/reqcore-inc/reqcore/commit/5525cf6efa0c7e94220f58d2af2e7cf5e145affd))
* add realistic interview data and scheduling logic to seed script ([e3b1881](https://github.com/reqcore-inc/reqcore/commit/e3b188148eaf7bb484bff148b8cbe45a8eda1cb8))
* add realistic interview data and scheduling logic to seed script ([467cc56](https://github.com/reqcore-inc/reqcore/commit/467cc56a98504d53445e0538526a63f572a60602))
* add script to backfill google_calendar_event_link for existing interviews ([c46d13d](https://github.com/reqcore-inc/reqcore/commit/c46d13da86b1bd5937b354647e98bf7e3561fe61))
* add teleport target prop to modals for improved flexibility in rendering ([78a3ae8](https://github.com/reqcore-inc/reqcore/commit/78a3ae8729fff28622104a7e8cdbca4d66c27dd7))
* add use case guide for open source ATS adoption by company size and industry ([f9770e5](https://github.com/reqcore-inc/reqcore/commit/f9770e56d947f6b1ca9e387febcb2cebc6115e68))
* **AppTopBar:** remove unused transition classes for user menu ([49976c3](https://github.com/reqcore-inc/reqcore/commit/49976c38d587ee05c09b59dd2226632529cadb33))
* **auth:** add fresh signup page with redirect functionality ([f0ae97f](https://github.com/reqcore-inc/reqcore/commit/f0ae97f93ced497b3544615d7cebaaef8fc5cb57))
* **auth:** enhance error handling for sign-in and sign-up processes, including BETTER_AUTH_URL mismatch detection ([dd29c49](https://github.com/reqcore-inc/reqcore/commit/dd29c4949feb422d54a75097dfb3517bbae1bf2e))
* **auth:** improve BETTER_AUTH_URL handling for Railway environments and enhance validation ([e368cc8](https://github.com/reqcore-inc/reqcore/commit/e368cc8834bd07f0fe5674e9f25960d5b43224a1))
* **auth:** improve BETTER_AUTH_URL handling for Railway environments… ([ef155aa](https://github.com/reqcore-inc/reqcore/commit/ef155aa8f35666f5ec129f2bb288365581a43138))
* **calendar:** add Google Calendar integration with OAuth2 flow ([08f778a](https://github.com/reqcore-inc/reqcore/commit/08f778a49feacfd41f3b78853b66251998bd499f))
* **calendar:** add Google Calendar sync status indicators in interview components ([bb5244a](https://github.com/reqcore-inc/reqcore/commit/bb5244adc2ce0e61e1ecd9b7f8a725de675ede66))
* **calendar:** update webhook renewal to require specific permissions and enhance error handling in sync process ([140d6ac](https://github.com/reqcore-inc/reqcore/commit/140d6ac690b0752d6205035df0d069f61ec2e418))
* centralize system email templates in shared module for improved maintainability ([e05b877](https://github.com/reqcore-inc/reqcore/commit/e05b8778defb25981658bdf197ff311d43f0cb71))
* create HMAC-signed tokens for candidate interview responses ([57e692a](https://github.com/reqcore-inc/reqcore/commit/57e692a253befb4675487e58ef2d5475b284a218))
* **dark mode:** enhance checkbox and radio styles for dark mode rendering ([728feb2](https://github.com/reqcore-inc/reqcore/commit/728feb2443087d893feacc7e0afa3db12c9ed5b0))
* **dashboard:** enhance job management and pipeline tracking ([a60f489](https://github.com/reqcore-inc/reqcore/commit/a60f4893a633768525adfdea7eaf1ed5b5a17f50))
* **dashboard:** update job pipeline display logic to use application count ([b75b0e5](https://github.com/reqcore-inc/reqcore/commit/b75b0e51442fa7d96b2d5bd07ea77baa5debd3eb))
* **demo:** add 'Get Started' options for demo mode in AppTopBar and enhance PreviewUpsellModal ([8c530cf](https://github.com/reqcore-inc/reqcore/commit/8c530cf58f90932d915e8ffd5bec2f07b83d6997))
* **demo:** add 'Get Started' options for demo mode in AppTopBar and enhance PreviewUpsellModal ([e607520](https://github.com/reqcore-inc/reqcore/commit/e607520af5e118a32c7e0bf496d90642fe471831))
* **docker:** add CHANGELOG.md to Docker image for runtime access ([b7af4ce](https://github.com/reqcore-inc/reqcore/commit/b7af4ce41414bcca89ee3b51f9fbe62ff944463d))
* enhance interview management with inline editing and rescheduling features ([ef5cdbb](https://github.com/reqcore-inc/reqcore/commit/ef5cdbb68a2421c6c00c080edece1e93406417ff))
* enhance webhook handling with cron secret validation and improve interview ID validation ([457af10](https://github.com/reqcore-inc/reqcore/commit/457af10fe8f160c066e7ae4611e8c0e5a5e3b8a0))
* **google-calendar:** update integration instructions and add environment variable details ([be9ccbd](https://github.com/reqcore-inc/reqcore/commit/be9ccbd669c19f5eb9d60241abe3f70080246eac))
* implement advanced filtering and sorting options for job applications ([27f179e](https://github.com/reqcore-inc/reqcore/commit/27f179ec274545fb485cfc9aad56b986415a2ad7))
* implement sortable candidate and application tables with improved UI ([9188d3b](https://github.com/reqcore-inc/reqcore/commit/9188d3b5bb6dcdb4f105ae35a2c009721317a9f9))
* improve date formatting helper to return local timezone date string ([ddda624](https://github.com/reqcore-inc/reqcore/commit/ddda62492e58a38a79eb5f67a46311f32a0d6c58))
* integrate email template selection for interview invitations ([771917f](https://github.com/reqcore-inc/reqcore/commit/771917fd9b180b4babcfb6eb0c0192c4b5e44ebb))
* **interview:** add Google Calendar notification preferences and customization options ([6c942d0](https://github.com/reqcore-inc/reqcore/commit/6c942d0b6015f0a74d60c74612d8392e1ea6c4b4))
* **interview:** enhance interview scheduling with Google Calendar integration and email validation ([58810b1](https://github.com/reqcore-inc/reqcore/commit/58810b17e10064336d80a8de508a043070e7963d))
* make candidate email addresses clickable for improved user interaction ([2c01f77](https://github.com/reqcore-inc/reqcore/commit/2c01f77eacf98dc94a196d067cc5395532e0eb98))
* refactor interview management with enhanced status transitions and email template integration ([6033d06](https://github.com/reqcore-inc/reqcore/commit/6033d065e7bb1985af78dc12ee2091b96a52ca18))
* **tracking:** implement privacy-respecting event tracking across various pages and actions ([ebb22c9](https://github.com/reqcore-inc/reqcore/commit/ebb22c91a1d60f86f75a089e25b529ae851a5da8))
* **updates:** add API endpoints for update management, backup, chang… ([e8432e5](https://github.com/reqcore-inc/reqcore/commit/e8432e52cde8c035a704d26b2b7bd79523b3ce2e))
* **updates:** add API endpoints for update management, backup, changelog, system info, and version check ([3a5d96e](https://github.com/reqcore-inc/reqcore/commit/3a5d96e8e5c453974a3d17a5b470b924f656aaf5))
* **updates:** enhance backup functionality and improve update checks with error handling ([1921be8](https://github.com/reqcore-inc/reqcore/commit/1921be8c883085b4590497cda2157f39959b31e6))


### 🐛 Bug Fixes

* cast return type of getAuth function to Auth ([665e059](https://github.com/reqcore-inc/reqcore/commit/665e05932061f83c1c3b73aa729a54a3ef571ffb))
* correct promise chaining for Google Calendar event creation ([a935615](https://github.com/reqcore-inc/reqcore/commit/a935615e2eae720111672fa34d135163f31f4121))
* **issue-template:** enable blank issues in configuration ([b634752](https://github.com/reqcore-inc/reqcore/commit/b6347524088d46401b7ff48776666d839c0ee509))
* update G2 ranking link for Greenhouse in ATS comparison article ([c46549e](https://github.com/reqcore-inc/reqcore/commit/c46549ec9e258a85d8e9c3bd63cbea549f0ec630))


### ♻️ Refactoring

* simplify refreshNuxtData calls in useInterview composable and remove unused migration placeholder ([b9533fe](https://github.com/reqcore-inc/reqcore/commit/b9533fece569f9c2d4f1ae75960f28f17a115f29))

## [1.1.0](https://github.com/reqcore-inc/reqcore/compare/v1.0.0...v1.1.0) (2026-03-10)


### ✨ Features

* add new article on best free ATS software for startups and update related content ([021f8db](https://github.com/reqcore-inc/reqcore/commit/021f8db2351260cd5e2ac738aa571da85e91f4dc))
* add new article on the differences between open source and free ATS, including a comprehensive guide and internal links ([da31e77](https://github.com/reqcore-inc/reqcore/commit/da31e77ba6187f7c8faa6ddb1d626c1fdfe57d82))
* add release automation configuration and update versioning ([a37c1cc](https://github.com/reqcore-inc/reqcore/commit/a37c1cc8f032816ab10a184ad3b487d65b5997a7))
* **analytics:** integrate PostHog for user analytics and consent management ([8bd4bd5](https://github.com/reqcore-inc/reqcore/commit/8bd4bd50cb62254e9d39f8c92214c2af24b8671c))
* **analytics:** integrate PostHog for user analytics and consent management ([619f239](https://github.com/reqcore-inc/reqcore/commit/619f239c06a865a2d1a091a1d5f85a941548b5a7))
* **consent:** implement consent banner for analytics tracking and update privacy policy ([24a9201](https://github.com/reqcore-inc/reqcore/commit/24a920163ecf9a3a9a65d4476f115dd34357a34b))
* **consent:** simplify consent message for clarity in analytics tracking ([c28356a](https://github.com/reqcore-inc/reqcore/commit/c28356a27eea15715e686cd83686ac7cdb6bd29b))
* **consent:** update wording in consent banner for improved clarity ([91c6550](https://github.com/reqcore-inc/reqcore/commit/91c655032d8e3cf515b065b9fe13e216f460c90d))
* **database:** enhance database URL resolution with fallback handling for environment variables ([0302102](https://github.com/reqcore-inc/reqcore/commit/0302102c984b04642cd2e4de2bbb4cdcdf88b185))
* **dependencies:** update PostHog CLI and related packages for improved functionality ([f532a3e](https://github.com/reqcore-inc/reqcore/commit/f532a3e3c53d522b1d11c93314cf91252400a6f3))
* **interviews:** add Interview interface for managing interview data structure ([da4e78d](https://github.com/reqcore-inc/reqcore/commit/da4e78dc6552b14201432429229a10363eaf5748))
* **navbar:** replace static navbar with reusable PublicNavBar component across blog, catalog, docs, and roadmap pages ([a0d17db](https://github.com/reqcore-inc/reqcore/commit/a0d17dbcfe3613d2f5817f54ee9b46758a350ad5))
* **nuxt:** conditionally load PostHog module based on API key availability to prevent crashes ([ddb1f59](https://github.com/reqcore-inc/reqcore/commit/ddb1f599ea56b4d938cb8c50b754fac4561070fd))
* **posthog:** add PostHog configuration for server-side event capture ([9958fe5](https://github.com/reqcore-inc/reqcore/commit/9958fe5d37ea75366216bcbd5a2187346c62c938))
* **posthog:** enhance analytics consent management and data minimization in PostHog integration ([92588d9](https://github.com/reqcore-inc/reqcore/commit/92588d9a3a3801eea7e63bae46d773a9e2dc771c))
* **posthog:** enhance PostHog integration with consent handling and graceful shutdown ([5e708fa](https://github.com/reqcore-inc/reqcore/commit/5e708faf1b3808fc24f4a6c51285eb9a4920004b))
* **posthog:** replicate safe accessor for PostHog in composables and plugins to ensure compatibility when not configured ([1e948cb](https://github.com/reqcore-inc/reqcore/commit/1e948cbc2e9543e54756f553327454e70c726702))
* **posthog:** update PostHog integration with environment variables and consent handling ([4b745ec](https://github.com/reqcore-inc/reqcore/commit/4b745ec2f9e768ad11e113799d3b63e17a6cef60))
* **posthog:** update PostHog integration with environment variables and consent handling ([4c11f99](https://github.com/reqcore-inc/reqcore/commit/4c11f99c9bc1331989c80b78bf793dd63ec2584f))


### 🐛 Bug Fixes

* add config and manifest file parameters to release-please action ([ff30b11](https://github.com/reqcore-inc/reqcore/commit/ff30b11bbcaea0d7ab92be887e008edc656ba5cc))
* **posthog:** read server PostHog config from env vars directly ([74ae687](https://github.com/reqcore-inc/reqcore/commit/74ae6874e2019944bf8d71f314fb2dfc988b7658))
* **posthog:** update proxy targets for PostHog integration with environment variable notes ([da4e78d](https://github.com/reqcore-inc/reqcore/commit/da4e78dc6552b14201432429229a10363eaf5748))
* **release:** remove pull request header from release configuration ([9636fd5](https://github.com/reqcore-inc/reqcore/commit/9636fd5581032283af5c89b8be654ea01ae5fa6f))
* update token in release-please action for proper authentication ([5ae917e](https://github.com/reqcore-inc/reqcore/commit/5ae917e3c30cd5e819a1be97045e4890d4ac0f7b))

## 2026-03-08

### Added

- **Blog: Best Free ATS Software for Startups (2026)** — Cluster 2 supporting roundup article. Compares 7 free ATS tools across three "free" models (free-forever, free trial, open source), with startup-specific evaluation criteria and upgrade signals. Published to `content/blog/best-free-ats-software-for-startups.md`
- **Internal links** — added cross-links from `best-open-source-applicant-tracking-systems.md` (Cluster 2 pillar) and `open-source-vs-free-ats.md` (Cluster 1) to new article

## 2026-03-07

### Added

- **Blog: Open Source vs Free ATS: Why They Aren't the Same** — Cluster 1 supporting article. Explains the difference between free (proprietary) and open source ATS, introduces a 4-category ATS pricing spectrum framework, and includes real infrastructure cost data. Published to `content/blog/open-source-vs-free-ats.md`
- **Internal link** — added cross-link from `open-source-applicant-tracking-system.md` (Cluster 1 pillar) to new supporting article

## 2026-03-04

### Added

- **Blog: How Does an Applicant Tracking System Work?** — Cluster 1 supporting article. Covers the ATS workflow from job posting to hiring decision, resume parsing mechanics, pipeline stages, candidate scoring methods (keyword vs rules vs AI), data ownership, and integrations. Published to `content/blog/how-applicant-tracking-systems-work.md`
- **Internal link** — added cross-link from `open-source-applicant-tracking-system.md` (Cluster 1 pillar) to new supporting article

## 2026-02-28

### Added

- **Blog: OpenCATS vs Reqcore: Open Source ATS Head-to-Head** — Published to `content/blog/opencats-vs-reqcore.md`
- **Internal link** — added cross-link from `best-open-source-applicant-tracking-systems.md` to new post

## 2026-02-22

### Added

- **Blog: Best Open Source Applicant Tracking Systems [2026]** — Cluster 2 pillar page. 3,800-word comparison of 7 open source ATS platforms with TCO analysis, evaluation framework, and FAQ. Published to `content/blog/best-open-source-applicant-tracking-systems.md`
- **Internal link** — added cross-link from `self-hosted-vs-cloud-ats.md` to new pillar page

### Fixed

- **Railway PR seed execution** — removed hard `.env` dependency from `db:seed`; seeding now works with platform-injected env vars and still supports local `.env` loading in `seed.ts`

### Changed

- **Unified Railway seeding path** — Railway predeploy now runs `db:seed` (same script as standard demo data), removing PR-specific seed divergence between preview and production-like environments
- **Preview demo defaults aligned** — runtime preview fallbacks now target `reqcore-demo` and `demo@reqcore.com` to match `server/scripts/seed.ts`

### Removed

- **PR-only seed script** — removed `server/scripts/seed-pr.ts` and the `db:seed:pr` npm script

---
## 2026-02-21

### Fixed

- **Dependency security remediation** — resolved all `npm audit --audit-level=high` findings by upgrading `@aws-sdk/client-s3` (pulling patched `@aws-sdk/xml-builder`) and regenerating lockfile resolution
- **Transitive vulnerability pinning** — added npm `overrides` for `fast-xml-parser`, `minimatch`, `tar`, and `readdir-glob` to keep vulnerable transitive ranges out of the install graph
- **Demo write-protection enforcement** — hardened server demo guard so `POST`/`PATCH`/`PUT`/`DELETE` requests are consistently blocked for the configured demo organization and no longer silently fail open when demo org lookup fails
- **Dashboard preview UX** — write attempts in preview mode now trigger a dedicated upsell modal instead of only inline/API errors, while keeping action buttons visible

### Changed

- **Lockfile hygiene** — refreshed dependency graph with `npm install` + `npm dedupe` to remove stale vulnerable transitive entries
- **Demo env guidance** — `.env.example` demo slug example now matches seeded demo organization slug (`reqcore-demo`) to reduce configuration drift

---
## 2026-02-19

### Changed

- **Deployment platform migration** — migrated from Hetzner VPS (Caddy + systemd) to Railway (managed Nuxt service, Railway PostgreSQL, Railway Storage Buckets)
- **S3 path style now configurable** — `S3_FORCE_PATH_STYLE` env var controls path-style vs virtual-hosted-style S3 URLs (MinIO vs Railway Buckets/AWS S3)
- **S3 bucket plugin** — skips bucket initialization on managed providers (Railway/AWS) where buckets are pre-provisioned
- **`.env.example`** — expanded with full documentation, Railway-specific variable references, and all env vars

### Added

- **`start` script in `package.json`** — `node .output/server/index.mjs` for Railway Nixpacks detection

---
## 2026-02-18

### Added

- **Organic SEO foundation** — `@nuxtjs/seo` (Sitemap, Robots, Schema.org, SEO Utils, Site Config) and `@nuxt/content` v3 (Markdown blog engine with typed collections)
- **Dynamic sitemap** — all open job postings auto-included via `/api/__sitemap__/urls`
- **Robots directives** — `/dashboard/`, `/auth/`, `/api/`, `/onboarding/` blocked from crawling; `noindex` on auth, onboarding, apply, and confirmation pages
- **JSON-LD structured data** — `JobPosting` on job detail (salary, location, remote, employment type), `Organization` + `WebSite` + `WebPage` on landing page, `Article` on blog posts
- **Job SEO fields** — `salaryMin`, `salaryMax`, `salaryCurrency`, `salaryUnit`, `remoteStatus`, `validThrough` added to job schema and all CRUD endpoints
- **Full OG + Twitter Card meta** on all public pages (landing, job board, job detail, roadmap, blog)
- **Blog** — listing page, article detail page with `@tailwindcss/typography` prose styling, seed article "Self-Hosted vs Cloud ATS: Pros, Cons, and When to Switch"
- **ISR route rules** — `/jobs/**` (3600s stale-while-revalidate), prerender for `/`, `/roadmap`, `/blog/**`
- **SVG favicon** — purple rounded rect with white "A"

### Changed

- **Landing page H1** — from "The recruitment engine you actually own" to "The open-source ATS you actually own" for keyword targeting
- **Landing page meta description** — optimized for "open source ATS", "self-hosted", "applicant tracking system" keywords
- **Public job API** — now joins organization table to expose `organizationName` for JSON-LD `hiringOrganization`
- **Navigation** — "Blog" link added to landing page navbar/footer and roadmap page navbar

---
## 2026-02-16

### Added

- **In-app feedback** — floating button in the dashboard opens a modal to submit bug reports or feature requests directly as GitHub Issues. Server-side GitHub API integration with fine-grained PAT (token never exposed to client). Per-user rate limiting (5/hour). Auto-labels issues (`bug` / `enhancement`). Includes reporter context (name, email, page URL). Gracefully hidden when `GITHUB_FEEDBACK_TOKEN` / `GITHUB_FEEDBACK_REPO` env vars are not set.
- **Production deployment** — deployed to Hetzner Cloud CX23 (2 vCPU, 4GB RAM, Ubuntu 24.04) with Caddy reverse proxy, systemd service management, and one-command deploy script (`~/deploy.sh`)
- **Cloudflare CDN** — DNS, DDoS protection, edge caching, SSL termination (Full strict mode), and AI training bot blocking via Cloudflare Free plan
- **Deploy workflow** — `ssh deploy@server '~/deploy.sh'` pulls latest code, installs deps, builds, and restarts the systemd service
- **UFW firewall** — only ports 22 (SSH), 80 (HTTP), 443 (HTTPS) open

### Fixed

- **S3 bucket policy MinIO compatibility** — replaced `PutBucketPolicy` with `DeleteBucketPolicy` because MinIO doesn't support the `aws:PrincipalType` condition key used in the deny-anonymous policy; buckets without a policy are private by default in MinIO

### Changed

- **S3 bucket privacy strategy** — instead of setting an explicit deny-all policy (which used AWS-only condition keys), the startup plugin now deletes any existing bucket policy to ensure MinIO's default private behavior

---
## 2026-02-15

### Added

- **Recruiter dashboard** (`app/pages/dashboard/index.vue`) — at-a-glance overview with four stat cards (Open Jobs, Total Candidates, Applications, Unreviewed), pipeline breakdown bar chart with color-coded status segments, jobs by status breakdown, recent applications list with relative timestamps, and top active jobs with new-application badges
- **Dashboard stats API** (`server/api/dashboard/stats.get.ts`) — single endpoint returning all dashboard data: summary counts, pipeline breakdown, jobs by status, recent 10 applications with candidate/job info, and top 5 active jobs by application count — all org-scoped with parallel query execution
- **Dashboard composable** (`app/composables/useDashboard.ts`) — wraps stats endpoint with computed unwrappers for all dashboard sections
- Quick action buttons (Create Job, Add Candidate) in dashboard header
- Welcome empty state for new organizations with CTA to create first job
- Loading skeleton states for all dashboard widgets
- **Public roadmap page** (`app/pages/roadmap.vue`) — cinematic horizontal-scrolling timeline with 15 glassmorphism milestone cards, color-coded by status (shipped/building/vision), scroll-tracking progress glow on the timeline axis, smooth mousewheel-to-horizontal scroll conversion via requestAnimationFrame, and intro card centered on page load
- **Roadmap showcase section on landing page** — "Built in the open" section with mini timeline showing Shipped/Building/Vision counts and prominent CTA to full roadmap
- **Roadmap navigation links** — Roadmap link added to landing page navbar and footer

---
## 2026-02-14

### Added

- **Dynamic sidebar job tabs** — when viewing a specific job (`/dashboard/jobs/:id/*`), the sidebar shows contextual sub-navigation: Overview, Pipeline, Application Form
- **Application Form tab page** (`app/pages/dashboard/jobs/[id]/application-form.vue`) — dedicated page for custom questions management and shareable application link
- **Sidebar icons** — all main nav items now display Lucide icons (LayoutDashboard, Briefcase, Users, Inbox, LogOut)
- **"All Jobs" sidebar back-link** — quick return to jobs list from any job sub-page

### Changed

- **Sidebar redesign** — replaced scoped CSS with Tailwind utility classes; added dynamic job context section with tab-based navigation
- **Dashboard layout** — removed `max-w-4xl` wrapper from `dashboard.vue`; each page now controls its own `mx-auto max-w-*` for proper centering
- **All dashboard pages** — added `mx-auto` to root elements for centered content within the main area
- **Dashboard index** — converted from `<style scoped>` to Tailwind utility classes
- **Job detail page** — removed "Back to Jobs" link, "View Pipeline" button, application link section, and Application Form Questions section (all moved to sidebar tabs / dedicated application-form page)
- **Pipeline page** — removed "Back to Job" link (sidebar provides navigation)

### Removed

- **"Back to X" links** on job sub-pages — sidebar now provides all navigation context
- **Scoped CSS** in `AppSidebar.vue` and `dashboard/index.vue` — replaced with Tailwind utilities

---
