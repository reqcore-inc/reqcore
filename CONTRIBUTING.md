# Contributing to Reqcore

Reqcore is open-core software. The Community Edition — everything in this
repository — is licensed under the AGPLv3. The hosted product and licensed
self-hosted installs add an Enterprise Edition layer (`ee/`) under a
commercial licence; it is developed privately and is not part of this
repository. This guide explains how to set up a local development environment
and contribute changes through GitHub.

## Before You Start

- Read [PRODUCT.md](PRODUCT.md), [ARCHITECTURE.md](ARCHITECTURE.md), and [ROADMAP.md](ROADMAP.md) for product and technical context.
- For bug reports and feature ideas, use GitHub Issues.
- For security reports, do **not** open a public issue. Follow [SECURITY.md](SECURITY.md).
- Keep pull requests focused. Small, reviewable changes are more likely to be merged quickly.

## Development Setup

```bash
git clone https://github.com/reqcore-inc/reqcore.git
cd reqcore
cp .env.example .env
docker compose up -d
npm install
npm run dev
```

### Testing a paid plan

Plan gates, caps and upsells key on the `subscription` table, which in
production only Stripe writes. To exercise another tier without a checkout, use
the **Plan switcher (dev)** card at the top of `/dashboard/settings/billing`, or
the terminal:

```bash
npm run plan:set -- <org-slug-or-id> <free|solo|team|scale|grandfathered|agency>
```

Both are available on localhost and in Railway PR preview environments only —
the gate is derived from the environment (`server/utils/billing/plan-switcher.ts`),
so the switcher cannot be turned on in production by setting a variable. The
script refuses a non-local `DATABASE_URL` unless you pass `--yes`.

## Branch and Commit Workflow

1. Create a topic branch from `main`.
2. Keep commits focused and atomic.
3. Open a pull request with a clear summary and testing notes.
4. Sign the Contributor License Agreement when the CLA check asks (once).

### Contributor License Agreement (Required)

Before your first contribution can be merged, you sign the
[Contributor License Agreement](CLA.md). You keep the copyright in your
work; the agreement lets REQCORE AS distribute it under the AGPLv3 and under
other licences, which is what allows Reqcore to offer both the open Community
Edition and the commercial Enterprise Edition.

Signing takes one comment: when you open your first pull request, the CLA
check posts the exact sentence to reply with. It covers all your future
contributions.

## Pull Request Checklist

- [ ] I scoped changes to one concern.
- [ ] I tested the change locally.
- [ ] I updated docs when behavior or policy changed.
- [ ] I did not introduce tenant-scope or auth regressions.
- [ ] I have signed the [CLA](CLA.md).

## Coding and Product Conventions

- Follow Nuxt 4 `app/` + root `server/` structure.
- The core never imports from `ee/`. Enterprise code plugs in through
  extension points (`<EeComponent>`, `server/utils/calendar-bridge.ts`) and
  navigation hides pages a build doesn't have (`useEdition().hasPage`).
  `tests/unit/edition-boundary.test.ts` and the Community Edition CI job enforce it.
- Use Tailwind CSS v4 utilities and `lucide-vue-next` icons.
- Use `env` from `server/utils/env.ts` (never `process.env` directly in server code).
- For domain data, always scope server queries by `organizationId` from session.

## Documentation

If your changes affect behavior, architecture, or roadmap status, update:

- [CHANGELOG.md](CHANGELOG.md)
- [ROADMAP.md](ROADMAP.md)
- [ARCHITECTURE.md](ARCHITECTURE.md)
- [PRODUCT.md](PRODUCT.md)

## Code of Conduct

By participating, you agree to follow [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
