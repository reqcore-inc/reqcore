<div align="center">

# Reqcore

**The open source ATS for teams drowning in applicants. AI shortlisting that shows its work.**

[![PR Validation](https://github.com/reqcore-inc/reqcore/actions/workflows/pr-validation.yml/badge.svg)](https://github.com/reqcore-inc/reqcore/actions/workflows/pr-validation.yml)

[Get Started](https://reqcore.com) · [Pricing](https://reqcore.com/pricing) · [Documentation](ARCHITECTURE.md) · [Roadmap](ROADMAP.md) · [Report Bug](https://github.com/reqcore-inc/reqcore/issues/new)

</div>

---

A flood of applicants turns hiring into a full-time scroll. Reqcore takes every application on a role, runs it through an AI shortlist, and shows you exactly why each candidate was ranked the way they were — no black box. No per-seat fees, unlimited applicants on every plan.

Reqcore is open-core. The **Community Edition** — everything one team needs to hire: jobs, application forms, career page and job board, pipeline, AI screening (bring your own AI key), candidate messaging, interviews and scorecards, talent bank, GDPR tooling — is AGPLv3, free to self-host forever, and lives in this repo. The **Enterprise Edition** adds what an organisation needs once several teams, IT or compliance are involved: departments and hiring-team roles, SSO, audit log and activity timeline, multiple workspaces, calendar sync, custom domain and white-label, bulk import, source analytics, referrals, talent-bank matching and grant management. It is available in [Reqcore Cloud](https://reqcore.com) or as a licensed self-hosted install. The core never depends on the Enterprise layer — the part self-hosters and evaluators need to trust and verify is all here.

> The fastest way to use Reqcore is the hosted product at [reqcore.com](https://reqcore.com) — free plan, no card required. Prefer to run it yourself? See [Self-Hosting](#self-hosting) below.

## Why Reqcore?

*Built for teams drowning in applicants.*

| | **Reqcore** | Greenhouse | Lever | Ashby | OpenCATS |
|---|:---:|:---:|:---:|:---:|:---:|
| **No per-seat pricing** | ✅ | ❌ | ❌ | ❌ | ✅ |
| **Unlimited applicants, every plan** | ✅ | ❌ | ❌ | ❌ | ✅ |
| **AI shortlist with visible scoring** | ✅ | ❌ | ❌ | ❌ | ❌ |
| **Resume parsing** | ✅ | ✅ | ✅ | ✅ | ❌ |
| **Bring your own AI key** | ✅ | ❌ | ❌ | ❌ | ❌ |
| **Open source** | ✅ AGPLv3 | ❌ | ❌ | ❌ | ✅ |
| **Modern tech stack** | Nuxt 4 / Vue 3 | — | — | — | PHP 5 |
| **Active development** | ✅ 2026 | ✅ | ✅ | ✅ | ❌ Stale |
| **Pipeline / Kanban** | ✅ | ✅ | ✅ | ✅ | ❌ |
| **Public job board** | ✅ | ✅ | ✅ | ✅ | ❌ |

## Features

- **AI shortlisting** — Every application gets scored against the job with a visible breakdown of why, not a black-box rank
- **Resume parsing** — Structured data (contact, experience, education, skills) extracted from uploaded resumes automatically
- **Job management** — Create, edit, and track jobs through draft → open → closed → archived
- **Candidate pipeline** — Drag candidates through screening → interview → offer → hired with a Kanban board
- **Public job board** — SEO-friendly job listings with custom slugs that applicants can browse and apply to
- **Custom application forms** — Add custom questions (text, select, file upload, etc.) per job
- **Document storage** — Upload and manage resumes and cover letters via S3-compatible storage (MinIO)
- **Multi-tenant organizations** — Isolated data per organization with role-based membership
- **Recruiter dashboard** — At-a-glance stats, pipeline breakdown, recent applications, and top active jobs
- **GDPR tooling** — Candidate data retention windows, export, and erasure built in
- **Secure document access** — Resumes are never exposed via public URLs; all access is authenticated and streamed
- **Built-in rate limiting** — Protection against abuse on all endpoints out of the box

## Pricing

Reqcore is free to start and priced per active role, not per seat — invite your whole team without increasing the bill. Paid plans are set up on a short demo, where the plan is matched to how many roles you keep open; there is no in-app checkout and no public price list.

| Plan | Price | Active roles | Highlights |
|------|-------|:---:|------------|
| **Free** | $0 | 1 (one role at a time) | Unlimited applicants, AI shortlist ranking, assistant and candidate-conversation allowances, no card |
| **Business** | Set up with you | Sized to your hiring | Unlimited AI shortlists, deeper analysis, unlimited messaging, custom domain, integrations, SSO/audit log/DPA when needed |

See the live [pricing page](https://reqcore.com/pricing) or book a demo from any upgrade prompt in the app. Self-hosted instances use the same plan gates — see [Licensing & self-hosting](#licensing--self-hosting).

## Self-Hosting

Reqcore runs on your own infrastructure: the app, PostgreSQL and S3-compatible object storage, together under Docker Compose. A self-hosting agreement comes with a read-only registry token, the version-pinned release bundle, help with installation, and support on the terms of that agreement.

On a self-hosted instance your data stays on your servers. The published image contains no analytics and sends nothing to Reqcore. Set `OFFLINE_MODE=true` to switch off the remaining internet calls (the GitHub version check, analytics and lifecycle email), and run `reqcorectl doctor` to read the instance's outbound posture on your own system.

Installation, updates, backups and troubleshooting are covered in **[SELF-HOSTING.md](SELF-HOSTING.md)**. To get set up, contact support@reqcore.com.

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Framework | [Nuxt 4](https://nuxt.com) (Vue 3 + Nitro) |
| Database | PostgreSQL 16 |
| ORM | [Drizzle ORM](https://orm.drizzle.team) + postgres.js |
| Auth | [Better Auth](https://www.better-auth.com) with organization + SSO + Stripe plugins |
| Storage | [MinIO](https://min.io) (S3-compatible) |
| AI | [Vercel AI SDK](https://sdk.vercel.ai) via OpenRouter, or bring your own key (OpenAI-compatible: OpenAI, Anthropic, Google, Ollama, …) |
| Billing | [Stripe](https://stripe.com) |
| Analytics | [PostHog](https://posthog.com) |
| Validation | [Zod v4](https://zod.dev) |
| Styling | [Tailwind CSS v4](https://tailwindcss.com) |
| Icons | [Lucide](https://lucide.dev) (tree-shakeable) |

## Project Structure

```
app/                          # Frontend (Nuxt 4 srcDir)
  pages/                      #   File-based routing
  components/                 #   Auto-imported Vue components
  composables/                #   Auto-imported composables (useJobs, useCandidates, etc.)
  layouts/                    #   Dashboard, auth, and public layouts
server/                       # Backend (Nitro)
  api/                        #   REST API routes (authenticated + public)
  database/schema/            #   Drizzle ORM table definitions
  database/migrations/        #   Generated SQL migrations
  utils/                      #   Auto-imported utilities (db, auth, env, s3, billing, ai)
  plugins/                    #   Startup plugins (migrations, S3 bucket)
ee/                           # Enterprise Edition Nuxt layer (private; commercial license — not in the public repo)
Dockerfile                    # Multi-stage build for the app container
docker-compose.yml            # App + Postgres + MinIO (+ optional Adminer)
setup.sh                      # One-time secret generator → writes .env
```

## Deployment

The hosted product runs on managed infrastructure. A typical self-hosted production deployment uses:

| Component | Role |
|-----------|------|
| **VPS or container host** | 2 vCPU, 4GB RAM recommended as a starting point |
| **Caddy** | Reverse proxy with automatic HTTPS |
| **Cloudflare** | DNS, DDoS protection, edge SSL (free tier) |
| **Docker Compose** | Postgres + MinIO (localhost only) |
| **systemd** | Process management with auto-restart |

See [ARCHITECTURE.md](ARCHITECTURE.md) for the full deployment architecture diagram.

## Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Start development server |
| `npm run build` | Build for production |
| `npm run db:generate` | Generate migrations from schema changes |
| `npm run db:seed` | Seed database with demo data |
| `npm run db:studio` | Open Drizzle Studio (database browser) |
| `npm run i18n:crowdin:upload` | Upload source locale file to Crowdin |
| `npm run i18n:crowdin:download` | Download latest translations from Crowdin |
| `npm run i18n:crowdin:sync` | Upload sources and then download translations |

## Internationalization

Reqcore uses Nuxt i18n (`@nuxtjs/i18n`) with Crowdin for translation management.
Implementation details and setup steps (including Crowdin native GitHub integration) are documented in [I18N.md](I18N.md).

## Roadmap

Reqcore is actively developed. Here's what's shipped and what's next:

| Status | Milestone |
|--------|-----------|
| ✅ Shipped | Jobs, Candidates, Applications, Pipeline, Documents, Dashboard, Public Job Board, Custom Forms, Resume Parsing, AI Shortlisting, Billing & Plans, GDPR Retention/Erasure |
| 🔨 Building | Team collaboration (comments, activity log, role-based permissions) |
| 🔮 Planned | Interview scheduling, email notifications, candidate portal |

See the full [Roadmap](ROADMAP.md) and [Product Vision](PRODUCT.md).

## Contributing

Contributions are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md) before opening an issue or pull request.

## Licensing & self-hosting

The Community Edition is licensed under the [GNU Affero General Public License v3.0](LICENSE). The Enterprise Edition layer (`ee/`) is developed privately under a separate commercial license and is not part of the public repository. Contributions require signing the [Contributor License Agreement](CLA.md). See [SELF-HOSTING.md](SELF-HOSTING.md) for what each edition means if you run your own instance.

### Third-party data

The bundled place data used by the job-location picker (`server/utils/geo/data/`) is derived from [GeoNames](https://www.geonames.org), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Regenerate it with `npx tsx server/scripts/generate-geo-dataset.ts`.
