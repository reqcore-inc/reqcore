# Self-Hosting Reqcore

Reqcore runs on your own infrastructure: the app, PostgreSQL and S3-compatible
object storage, together under Docker Compose.

**Support depends on how you got here.** If you have a commercial agreement
with us, the support terms in that agreement apply and
[`reqcorectl doctor`](#reporting-a-problem) is how you open a ticket. Without
one, this is a DIY path provided best-effort and without an SLA.

**Single node is the supported topology.** Running multiple app replicas is not
safe today: rate-limit state is held in-process, and the scheduled jobs are
in-process timers that would double-fire across replicas. Scale the host, not
the replica count.

**Two editions.** The **Community Edition** is the AGPLv3 core, public at
[github.com/reqcore-inc/reqcore](https://github.com/reqcore-inc/reqcore): a
complete ATS for one team, free to run on your own server (build it with
**Option B**). The **Enterprise Edition** adds the `ee/` layer — grant
management, departments and hiring-team roles, SSO, audit log and activity
timeline, multiple workspaces, calendar sync, custom domain, bulk import,
source analytics, referrals and talent-bank matching — under a separate
[commercial licence](ee/LICENSE). It ships as the private pre-built image that
comes with a self-hosting agreement (**Option A**).

> **Windows users:** Open [Git Bash](https://gitforwindows.org) and run all commands there instead of Command Prompt or PowerShell.

## Option A — Use the pre-built image (fastest)

> **The image and the source repository are private.** The `curl` one-liners
> that used to live here fetched files from a public repository and no longer
> resolve. Installing from the pre-built image now requires the read-only
> registry token issued with your licence. If you do not have one, use
> **Option B** (build from source) or contact support@reqcore.com.

### Step 1 — Authenticate to the registry

Use the read-only GitHub personal access token issued to you. It has
`read:packages` scope and nothing else.

```bash
echo "$REQCORE_REGISTRY_TOKEN" | docker login ghcr.io -u <your-github-username> --password-stdin
```

### Step 2 — Download the release bundle

Each release has a version-pinned bundle attached to it, containing
`docker-compose.production.yml`, `setup.sh`, `reqcorectl` and a `VERSION.env`
recording the exact image tag. Because the repository is private, the download
must be authenticated:

```bash
mkdir reqcore && cd reqcore

VERSION=1.6.0   # the version you were given
gh release download "v$VERSION" \
  --repo reqcore-inc/reqcore-priv \
  --pattern "reqcore-$VERSION.tar.gz*"

sha256sum -c "reqcore-$VERSION.tar.gz.sha256"
tar -xzf "reqcore-$VERSION.tar.gz" --strip-components=1
```

> No `gh` CLI? Download the two assets from the release page in a browser and
> verify the checksum by hand. **Do verify it** — the archive is what your
> whole install is built from.

### Step 3 — Generate secrets and start

```bash
REQCORE_VERSION="$VERSION" ./setup.sh
docker compose -f docker-compose.production.yml up -d
```

### Step 4 — Wait for the instance to report ready

Do not judge this by the log output. `/api/ready` is the machine-readable
answer, and it stays `503` until the database, object storage and the
migration ledger all check out:

```bash
./reqcorectl status
```

On a cold database the first boot applies the full migration ledger before the
port opens, so allow a minute or two. Then open
**[http://localhost:3000](http://localhost:3000)** and sign up.

### Your version is pinned

`docker-compose.production.yml` resolves its image tag from `REQCORE_VERSION`
in `.env`. There is no `:latest`, deliberately: with a floating tag, any
`docker compose up -d` or host reboot that re-pulls could move you onto a build
you never chose, at a moment nobody is watching. Upgrading is an explicit act —
see [Updating to a new release](#updating-to-a-new-release).

## Option B — Build from source

### Step 1 — Install Docker

Docker packages the app, database, and file storage into containers so you don't have to install anything else manually.

| Your OS | How to install |
|---------|---------------|
| **Mac** | [Download Docker Desktop for Mac](https://www.docker.com/products/docker-desktop/) → install → open it |
| **Windows** | [Download Docker Desktop for Windows](https://www.docker.com/products/docker-desktop/) → install → open it |
| **Linux** | Follow the [Docker Engine install guide](https://docs.docker.com/engine/install/) for your distro |

Once installed, verify Docker is running:

```bash
docker --version
```

You should see something like `Docker version 27.x.x`. If you get `command not found`, Docker isn't running yet — open Docker Desktop and try again.

### Step 2 — Download Reqcore

Clone the repository. It is private, so this requires an account with access:

```bash
git clone https://github.com/reqcore-inc/reqcore-priv.git reqcore
cd reqcore
```

> Don't have `git`? [Download it here](https://git-scm.com/downloads).

### Step 3 — Generate your secret keys

This creates a `.env` file containing random passwords and secrets. You only run this once.

```bash
./setup.sh
```

You'll see: `✅ .env generated with random secrets.`

> **Windows CMD / PowerShell?** Run `cp .env.example .env` instead, then open `.env` and replace every placeholder value with a random string of your choice.

### Step 4 — Start the app

```bash
docker compose up
```

**The very first run takes 3–5 minutes** while Docker builds the app image and downloads dependencies. This is normal — you only wait this long once. Subsequent starts take seconds.

When you see a line like:

```
app  | Listening on http://[::]:3000
```

...the app is ready.

### Step 5 — Open Reqcore

Go to **[http://localhost:3000](http://localhost:3000)** in your browser.

Click **Sign up** to create your account and first organization. That's it — you're running your own ATS.

### Optional: Load demo data

Want to explore with pre-filled jobs, candidates, and a pipeline? Open a **new terminal window** while the app is running and run:

```bash
docker compose exec app npm run db:seed
```

Then sign in with:
- **Email:** `demo@reqcore.com`
- **Password:** `demo1234`

## Operating your instance — `reqcorectl`

`reqcorectl` ships in the release bundle. It is a POSIX shell script that needs
only `docker`, and every command in this document is one CI ran against this
release before it shipped — so the procedure cannot have drifted from what was
tested.

| Command | What it does |
|---|---|
| `./reqcorectl status` | Pinned version, container states, readiness report |
| `./reqcorectl doctor` | Redacted support bundle — **send this instead of describing a problem** |
| `./reqcorectl backup` | Checksummed archive of database + object storage + `.env` |
| `./reqcorectl restore <archive>` | Verify checksums, then restore that archive |
| `./reqcorectl logs [service]` | Follow logs |

### Reporting a problem

Run `./reqcorectl doctor` and email the resulting `.tar.gz` to
support@reqcore.com. It already contains the readiness report, the migration
ledger, exact image digests, container restart counts, disk state and recent
logs — which is what turns a fix around in hours instead of days of
back-and-forth.

**It contains no secret values.** Configuration is collected as key *names*
only, and the tool scans its own output for known secret values and scrubs them
before writing the archive. Inspect it yourself before sending — it is a plain
tarball of text files.

### Backups

```bash
./reqcorectl backup
```

Writes one checksummed archive to `./backups/` containing the database dump,
every object in the storage bucket, and your `.env`. All three, because
splitting them is how restores fail: a dump whose documents are gone leaves
candidate records pointing at files that no longer exist.

Three things to be clear about:

- **Take one before every upgrade.** It is the rollback plan.
- **A backup you have never restored is not a backup.** Restore one onto a
  throwaway host and check the data is there. Our own CI does this on every
  release; do it once for your own environment too.
- **The archive is a personal-data store.** It contains every organisation's
  candidate data and your secrets. Encrypt it at rest, keep it inside your
  retention policy, and do not leave it only on the host it came from.

Restoring drops and recreates the database, so everything written since the
backup is lost — including any candidate erasure performed since. Re-run your
retention cleanup afterwards; `restore` reminds you.

If your object storage is external (AWS S3, or your own MinIO cluster) rather
than the bundled `minio` service, `backup` says so and skips it. Back that
bucket up by its own means.

## Updating to a new release

Your data is safe — updates never delete the database or your uploaded files.
But take a backup first anyway; that is what makes the upgrade reversible.

#### Pre-built image users

```bash
# 1. Back up. This is your rollback plan.
./reqcorectl backup

# 2. Move the pin. Nothing else moves your version for you.
#    Edit REQCORE_VERSION in .env to the new version, then:
docker compose -f docker-compose.production.yml pull app
docker compose -f docker-compose.production.yml up -d

# 3. Confirm it actually came back up.
./reqcorectl status
```

If step 3 does not report ready, roll back by setting `REQCORE_VERSION` in
`.env` to the previous version and running `up -d` again. If the schema also
needs rolling back, restore the archive from step 1.

#### Build from source users

**Step 1 — Pull the latest code**

```bash
git pull origin main
```

**Step 2 — Rebuild and restart the app**

```bash
docker compose up --build -d
```

This rebuilds the app image with the new code, applies any new database migrations automatically on startup, and restarts in the background. The whole process typically takes under a minute.

**Step 3 — Verify it's running**

```bash
docker compose logs app --tail 20
```

Look for `Listening on http://[::]:3000`. Then open [http://localhost:3000](http://localhost:3000) — you're on the latest version.

> **Something wrong after an update?** Roll back by running `git checkout <previous-commit>` and then `docker compose up --build -d`.

> **To find the latest release notes**, check the [CHANGELOG](CHANGELOG.md) or [GitHub Releases](https://github.com/reqcore-inc/reqcore/releases).

Updates keep your database volume and uploaded files intact. Always back up the Postgres and MinIO volumes before major upgrades.

## Managing your instance

```bash
# Stop the app (your data is kept)
docker compose down

# Start it again
docker compose up

# Rebuild after pulling new code
docker compose up --build

# Stop and delete ALL data (irreversible)
docker compose down -v
```

### What's running

| Service | URL | Description |
|---------|-----|-------------|
| **App** | [localhost:3000](http://localhost:3000) | The Reqcore web UI |
| **MinIO Console** | [localhost:9001](http://localhost:9001) | File storage browser (S3-compatible) |
| **Adminer** | [localhost:8080](http://localhost:8080) | Database browser — only with `--profile tools` |

To enable Adminer (a visual database browser):

```bash
docker compose --profile tools up
# Open http://localhost:8080
# System: PostgreSQL  |  Server: db  |  Username & Password: from your .env
```

### Running behind a reverse proxy

Rate limiting is keyed on the client IP, so the app has to know which forwarding
headers it may believe. Set `TRUSTED_PROXY` in `.env`:

| Your setup | Value |
|------------|-------|
| Behind Cloudflare | `TRUSTED_PROXY=cloudflare` |
| Behind one proxy you run (nginx, Caddy, Traefik) | `TRUSTED_PROXY=1` (the number of proxies that append to `X-Forwarded-For`) |
| Reachable directly from the internet | `TRUSTED_PROXY=none` |

The default is `cloudflare`, which matches the hosted deployment. Leaving it on
`cloudflare` while the app is directly reachable lets a client pick its own
rate-limit bucket by sending a `CF-Connecting-IP` header; setting it to `none`
while behind a proxy puts every visitor in a single shared bucket.

### Custom domains for career pages

An organization can serve its career page and application forms from its own
hostname — `jobs.example.com` instead of `/career/example` on your instance.
The org connects the domain under Settings → Career page → Settings tab; the
app tells it which DNS records to create, verifies them, and switches links
over once the domain actually works end to end (DNS, TLS and routing are all
checked by the app calling itself on the new hostname).

The app does not terminate TLS for those hostnames — your reverse proxy does.
Set the hostname organizations should point their CNAME at:

```
CUSTOM_DOMAIN_CNAME_TARGET=careers.yourcompany.com
```

and make your proxy accept any hostname and obtain certificates for it. With
Caddy, on-demand TLS does this and asks the app whether a hostname is one it
knows before requesting a certificate, which keeps strangers from making your
proxy request certificates for arbitrary names:

```caddyfile
{
  on_demand_tls {
    ask http://reqcore:3000/api/public/career-domain/ping
  }
}

https:// {
  tls {
    on_demand
  }
  reverse_proxy reqcore:3000
}
```

(Caddy sends `?domain=` to the `ask` URL and only needs a 200; the app's ping
endpoint answers 200 for every hostname it serves, and unknown hostnames are
still never routed to a career site because the app only serves domains an
organization has connected.) The proxy must forward the original `Host`
header — that is how the app knows which organization's site to render.

Each org then creates two DNS records: a CNAME from its hostname to
`CUSTOM_DOMAIN_CNAME_TARGET`, and a TXT record at `_reqcore-verify.<hostname>`
with a token the app shows them. The app re-checks every connected domain every
ten minutes; a domain whose DNS disappears stops receiving redirects from your
instance until it comes back, so links never lead to a dead host.

With `OFFLINE_MODE=true` the end-to-end probe is skipped and DNS alone
verifies the domain.

## Deploying on a restricted network

### Required: tell the app its own URL

```
BETTER_AUTH_URL=https://reqcore.internal.example.com
```

Set this to the URL your users actually reach the instance on. It is not
optional and the app will refuse to start without it, because every link in
every candidate-facing email is built from it. There is deliberately no
fallback: an instance that guessed would send *your* candidates emails linking
to *our* domain.

### `OFFLINE_MODE` — no outbound internet connections

```
OFFLINE_MODE=true
```

Disables every code path that reaches the internet:

| What | Effect |
|---|---|
| Update check | The GitHub release check is not made at all |
| Analytics | PostHog is off, even if `POSTHOG_PUBLIC_KEY` is set |
| Analytics proxy | The `/ingest/**` reverse-proxy route returns 404 |
| Lifecycle emails | Off unconditionally |

Deliberately left alone: **SMTP**, **OIDC/SSO** and **S3**. Those normally
point inside your own network, and disabling them would break the deployment
rather than secure it — SMTP is how an air-gapped instance sends mail at all.

`/api/updates/system` reports the resulting posture as `outbound: none`, and
`./reqcorectl doctor` collects it, so the claim is one you can read off your own
instance rather than take on trust. Your firewall remains the authoritative
check, and it should be: a vendor flag you cannot verify is worth nothing.

### Sending logs to your own log pipeline

```
LOG_FORMAT=json
LOG_LEVEL=info      # debug | info | warn | error
```

Writes one JSON object per line to stdout — `ts`, `level`, `msg`, `service`,
`version`, plus the event's own fields — which every container log pipeline
(Splunk, Loki, Elastic, a plain file shipper) ingests without a custom parser.
Without this, structured logs only ever went to our analytics vendor, which
means on your deployment they went nowhere.

`LOG_LEVEL=debug` is available in production on purpose. We cannot inspect your
instance, so "turn the log level up and send a doctor bundle" is often the
fastest route to a fix.

### Your agreement, not ours

By default the app links to Reqcore's published Terms, Privacy Policy and DPA
and requires each user to accept them before they can work. On a deployment
governed by your own signed agreement, that is wrong in both directions — your
staff should neither be shown our consumer terms nor blocked until they accept
them.

```
LEGAL_ACCEPTANCE_REQUIRED=false
LEGAL_TERMS_URL=https://intranet.example.com/policies/reqcore-terms
LEGAL_PRIVACY_URL=https://intranet.example.com/policies/privacy
LEGAL_DPA_URL=https://intranet.example.com/policies/dpa
```

`LEGAL_ACCEPTANCE_REQUIRED` fails safe: acceptance stays enforced unless you
explicitly set it to `false`, so a typo or a missing variable cannot silently
remove the record. The document URLs override independently — set one and the
rest keep their defaults.

Note that turning acceptance off without setting your own URLs is a
half-configured state, and the app warns about it at startup.

## Troubleshooting

**Before anything else:** `./reqcorectl doctor` and send us the archive. It
answers most of the questions we would otherwise have to ask you one at a time.

| Problem | What to do |
|---------|-----------|
| Anything unexplained | Run `./reqcorectl status`, then `./reqcorectl doctor` |
| App won't start: "BETTER_AUTH_URL is not set" | Set it in `.env` — see [Deploying on a restricted network](#required-tell-the-app-its-own-url) |
| `REQCORE_VERSION must be set in .env` | Add `REQCORE_VERSION=<version>` to `.env`; the compose file has no `:latest` to fall back to |
| `/api/ready` returns 503 | The body names which check failed — database, storage or migrations |
| Ready never becomes 200 on first boot | The boot migrator is applying the full ledger; give it a few minutes, then check `./reqcorectl logs` |
| Applicants get "Too many applications submitted" unexpectedly | `TRUSTED_PROXY` doesn't match your setup — see [Running behind a reverse proxy](#running-behind-a-reverse-proxy) |
| `docker: command not found` | Docker isn't installed, or Docker Desktop isn't open yet |
| `permission denied: ./setup.sh` | Run `chmod +x setup.sh` first, then try again |
| App shows a connection error | The first build is still running — wait 30 seconds, then refresh |
| Port 3000 or 5432 already in use | Another app is using that port — stop it, or edit the port in `docker-compose.yml` |
| Upload / file errors | Run `docker compose logs minio` — MinIO may still be starting up |
| Need to rotate a secret | Edit `.env`, then run `docker compose up --build` |

For architecture and deployment details, see [ARCHITECTURE.md](ARCHITECTURE.md).
