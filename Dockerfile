# ─── Stage 1: Build ─────────────────────────────────────────────────────────
FROM node:22.22-alpine AS builder
WORKDIR /app

# Install dependencies first (layer-cached unless package.json changes).
# .npmrc comes along because it carries the peer-resolution mode the lockfile
# was generated under — without it `npm ci` here rejects the lock outright.
COPY package*.json .npmrc ./
RUN npm ci

# Copy source and build
COPY . .

# Public site URL is baked in at build time; override with --build-arg for production
ARG NUXT_PUBLIC_SITE_URL=http://localhost:3000
ENV NUXT_PUBLIC_SITE_URL=${NUXT_PUBLIC_SITE_URL}

# PostHog — the @posthog/nuxt module is conditionally loaded at build time.
# Pass your project API key so the module is included in the production bundle.
# Railway auto-passes service variables as Docker build args.
ARG POSTHOG_PUBLIC_KEY
ENV POSTHOG_PUBLIC_KEY=${POSTHOG_PUBLIC_KEY}
ARG POSTHOG_HOST
ENV POSTHOG_HOST=${POSTHOG_HOST}

# Build provenance, baked in at build time and surfaced in the UI footer.
# The point is that every bug report names an exact build instead of "the
# latest version" — on-prem we cannot look at the customer's instance, so a
# report we cannot pin to a commit costs a round trip before work can start.
ARG GIT_SHA=""
ENV NUXT_PUBLIC_BUILD_SHA=${GIT_SHA}
ARG BUILD_TIME=""
ENV NUXT_PUBLIC_BUILD_TIME=${BUILD_TIME}

RUN npm run build

# ─── Stage 2: Run ────────────────────────────────────────────────────────────
FROM node:22.22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production

# Re-declared for the runtime stage: ARG/ENV from the builder do not cross a
# FROM boundary, and these are read at runtime (NUXT_PUBLIC_* runtimeConfig),
# not only baked into the bundle.
ARG GIT_SHA=""
ENV NUXT_PUBLIC_BUILD_SHA=${GIT_SHA}
ARG BUILD_TIME=""
ENV NUXT_PUBLIC_BUILD_TIME=${BUILD_TIME}

# npm's update-notifier performs a registry lookup the first time `npm run` is
# invoked in the container, and the documented seeding step is `docker compose
# exec app npm run db:seed`. That request goes to the npm registry over HTTPS
# and shows up in a customer's egress logs as the application phoning out —
# directly contradicting the `outbound: none` posture OFFLINE_MODE reports.
# It is npm talking, not us, but the customer's firewall cannot tell the
# difference and a security reviewer should not have to.
ENV NPM_CONFIG_UPDATE_NOTIFIER=false
ENV NPM_CONFIG_FUND=false
ENV NPM_CONFIG_AUDIT=false

# PostgreSQL client tools for database backup via /api/updates/backup
RUN apk add --no-cache postgresql16-client

RUN addgroup -S reqcore && adduser -S reqcore -G reqcore

# .output is fully self-contained (server, public assets)
COPY --chown=reqcore:reqcore --from=builder /app/.output ./.output

# Drizzle migrations are loaded at runtime via a relative path ("./server/database/migrations")
# They must live alongside .output so the path resolves correctly inside the container
COPY --chown=reqcore:reqcore --from=builder /app/server/database/migrations ./server/database/migrations

# CHANGELOG.md is read at runtime by /api/updates/changelog
COPY --chown=reqcore:reqcore --from=builder /app/CHANGELOG.md ./CHANGELOG.md

# Seed script support — copies node_modules, package.json, server source, and
# shared modules so `docker compose exec app npm run db:seed` works inside the container
COPY --chown=reqcore:reqcore --from=builder /app/package.json ./package.json
COPY --chown=reqcore:reqcore --from=builder /app/drizzle.config.ts ./drizzle.config.ts
COPY --chown=reqcore:reqcore --from=builder /app/node_modules ./node_modules
COPY --chown=reqcore:reqcore --from=builder /app/server ./server
COPY --chown=reqcore:reqcore --from=builder /app/shared ./shared

USER reqcore

EXPOSE 3000

CMD ["node", ".output/server/index.mjs"]
