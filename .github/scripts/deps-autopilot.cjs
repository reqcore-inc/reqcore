// Dependency autopilot. Run by .github/workflows/deps-autopilot.yml.
//
// Every run is a full sweep and is idempotent, so it does not matter which
// event started it or how many runs pile up:
//
//   1. Merge each open Dependabot PR whose gate checks have all passed.
//   2. Re-run validation on main after a merge, so a combination of updates
//      that only breaks once both are on main is caught too.
//   3. Keep one issue that lists everything needing a human, and close it
//      when that list is empty. No issue open means nothing needs you.
//
// This repo is private on GitHub Free, which has no branch protection, so
// GitHub's native auto-merge has no required checks to wait for and merges
// instantly. The gate below is the branch protection.

'use strict'

// Checks that must pass on a Dependabot PR before it merges. These run on
// every PR; a PR with any of them missing, queued or cancelled waits.
const REQUIRED_CHECKS = [
  'Build',
  'Build, typecheck, and test',
  'Playwright E2E',
  'Simulate new-user setup (setup.sh → docker compose up)',
]

// Workflows whose latest run on main must be green. A red main blocks every
// update, so it is the first thing the issue reports.
const MAIN_WORKFLOWS = [
  'pr-validation.yml',
  'docker-readme-validation.yml',
  'selfhost-procedures.yml',
  'release-please.yml',
  'docker-publish.yml',
]

// Re-run on main after merging, since a GITHUB_TOKEN merge does not trigger
// push workflows.
// pr-validation.yml carries the E2E job too.
const POST_MERGE_WORKFLOWS = ['pr-validation.yml', 'docker-readme-validation.yml']

const FAILED = new Set(['failure', 'timed_out', 'action_required', 'startup_failure'])
const ISSUE_TITLE = 'Dependencies & CI need attention'
const STUCK_DAYS = 10
// Green checks older than this ran against a main that has since moved on;
// they do not vouch for merging into today's main.
const FRESH_DAYS = 3
const REBASE_COMMAND = '@dependabot rebase'
// Dependabot normally has a security PR up and merged within this window.
const AUDIT_GRACE_DAYS = 3

const DAY = 24 * 60 * 60 * 1000

// Where Dependabot states versions in a PR body:
//   "Bumps [vite](…) from 8.2.1 to 8.3.4."           single update
//   "| [vue](…) | `3.5.1` | `3.5.2` |"                 group table
//   "Updates `vue` from 3.5.1 to 3.5.2"                group details
// Only those shapes: release notes quoted further down the body are full of
// "from … to …" too. Large groups get their body truncated partway through
// the details, so the table is the complete list.
const BUMP_LINE = /^(?:Bumps|Updates) (?:\[([^\]]+)\]\([^)]*\)|`([^`]+)`) from v?([0-9][\w.+-]*) to v?([0-9][\w.+-]*)/gm
const TABLE_ROW = /^\| \[([^\]]+)\]\([^)]*\) \| `v?([^`]+)` \| `v?([^`]+)` \|/gm
const GROUP_SIZE = /^Bumps the \S+ group (?:across \d+ directories |in \S+ )?with (\d+) updates?/m

// Returns null when the body cannot be trusted to name every update.
function parseBumps(body) {
  const byName = new Map()
  for (const m of (body || '').matchAll(BUMP_LINE)) {
    byName.set(m[1] || m[2], { name: m[1] || m[2], from: m[3].replace(/\.$/, ''), to: m[4].replace(/\.$/, '') })
  }
  for (const m of (body || '').matchAll(TABLE_ROW)) byName.set(m[1], { name: m[1], from: m[2], to: m[3] })
  const bumps = [...byName.values()]
  const stated = (body || '').match(GROUP_SIZE)
  if (!bumps.length || (stated && bumps.length < Number(stated[1]))) return null
  return bumps
}

// A major version change, which only security updates produce here
// (dependabot.yml ignores majors otherwise). 0.x minors also break by
// semver, but they merge on green like any other update: the gate checks
// catch broken APIs, and dependabot.yml keeps 0.x packages in their own
// group so one failing does not hold back the rest. Unparseable versions
// count as breaking, so they get a human.
function isBreaking({ from, to }) {
  const a = Number(from.split('.')[0])
  const b = Number(to.split('.')[0])
  if (!Number.isInteger(a) || !Number.isInteger(b)) return true
  return a !== b
}

// Latest run of each check by name; a re-run creates a second run with the
// same name and only the newest one counts.
function latestByName(checkRuns) {
  const latest = new Map()
  for (const run of checkRuns) {
    const prev = latest.get(run.name)
    if (!prev || run.id > prev.id) latest.set(run.name, run)
  }
  return latest
}

// Gate verdict for one PR's checks: 'failed' | 'pending' | 'passed'.
function gate(checkRuns) {
  const latest = latestByName(checkRuns)
  const failed = [...latest.values()].filter((r) => r.status === 'completed' && FAILED.has(r.conclusion))
  if (failed.length) return { verdict: 'failed', failed }
  const waiting = REQUIRED_CHECKS.filter((name) => {
    const r = latest.get(name)
    return !r || r.status !== 'completed' || r.conclusion !== 'success'
  })
  const running = [...latest.values()].some((r) => r.status !== 'completed')
  if (waiting.length || running) return { verdict: 'pending', waiting }
  // Oldest required check bounds how recent the evidence is.
  const testedAt = Math.min(...REQUIRED_CHECKS.map((name) => new Date(latest.get(name).completed_at).getTime()))
  return { verdict: 'passed', testedAt }
}

const link = (pr) => `#${pr.number}`
const itemKey = (line) => line.split(':')[0]
const ageDays = (iso, now) => (now - new Date(iso).getTime()) / DAY

async function sweep({ github, context, core, audit, assignee, now = Date.now() }) {
  const { owner, repo } = context.repo
  const attention = []
  const merged = []

  // ── 1. Dependabot PRs ──
  const prs = (await github.paginate(github.rest.pulls.list, { owner, repo, state: 'open', per_page: 100 }))
    .filter((pr) => pr.user.login === 'dependabot[bot]')

  for (const pr of prs) {
    const ecosystem = pr.head.ref.split('/')[1]
    const checkRuns = await github.paginate(github.rest.checks.listForRef, {
      owner, repo, ref: pr.head.sha, per_page: 100,
    })
    const result = gate(checkRuns)

    if (result.verdict === 'failed') {
      const names = result.failed.map((r) => `[${r.name}](${r.html_url})`).join(', ')
      attention.push(`- [ ] ${link(pr)} **failing**: ${names}`)
      continue
    }
    if (result.verdict === 'pending') {
      if (ageDays(pr.created_at, now) > STUCK_DAYS) {
        attention.push(`- [ ] ${link(pr)} **stuck**: open ${Math.floor(ageDays(pr.created_at, now))} days, waiting on ${result.waiting.join(', ') || 'checks still running'}`)
      }
      continue
    }

    if (ageDays(result.testedAt, now) > FRESH_DAYS) {
      // Stale green. Ask Dependabot to rebase so the checks re-run on
      // today's main, once per week at most. Merging on old evidence is the
      // failure this gate exists to prevent.
      const comments = await github.paginate(github.rest.issues.listComments, {
        owner, repo, issue_number: pr.number, per_page: 100,
      })
      const asked = comments.some((c) => c.user.login === 'github-actions[bot]'
        && c.body.trim() === REBASE_COMMAND && ageDays(c.created_at, now) < 7)
      if (!asked) {
        await github.rest.issues.createComment({ owner, repo, issue_number: pr.number, body: REBASE_COMMAND })
        core.info(`#${pr.number} green on old checks; asked Dependabot to rebase`)
      }
      if (ageDays(pr.created_at, now) > STUCK_DAYS) {
        attention.push(`- [ ] ${link(pr)} **stuck**: checks passed ${Math.floor(ageDays(result.testedAt, now))} days ago and Dependabot has not rebased it; comment \`${REBASE_COMMAND}\` or close it`)
      }
      continue
    }

    if (ecosystem !== 'github_actions') {
      const bumps = parseBumps(pr.body)
      const breaking = bumps ? bumps.filter(isBreaking) : []
      if (!bumps || breaking.length) {
        const what = breaking.length
          ? breaking.map((b) => `\`${b.name}\` ${b.from} → ${b.to}`).join(', ')
          : 'could not read the versions from the PR body'
        attention.push(`- [ ] ${link(pr)} **breaking update, needs review** (checks pass): ${what}`)
        continue
      }
    }

    try {
      await github.rest.pulls.merge({ owner, repo, pull_number: pr.number, sha: pr.head.sha, merge_method: 'merge' })
      merged.push(pr)
      core.info(`Merged #${pr.number}: ${pr.title}`)
    } catch (err) {
      // 405 not mergeable (conflict, Dependabot will rebase) and 409 head
      // moved (a newer push is already being checked) resolve themselves.
      if (err.status === 405 || err.status === 409) {
        core.info(`#${pr.number} not mergeable yet (${err.status}): ${err.message}`)
        if (ageDays(pr.created_at, now) > STUCK_DAYS) {
          attention.push(`- [ ] ${link(pr)} **stuck**: green but not mergeable for ${Math.floor(ageDays(pr.created_at, now))} days (${err.message})`)
        }
      } else {
        attention.push(`- [ ] ${link(pr)} **merge failed**: ${err.message}`)
      }
    }
  }

  // ── 2. Re-validate main after merging ──
  if (merged.length) {
    for (const workflow_id of POST_MERGE_WORKFLOWS) {
      try {
        await github.rest.actions.createWorkflowDispatch({ owner, repo, workflow_id, ref: 'main' })
      } catch (err) {
        attention.push(`- [ ] Could not start \`${workflow_id}\` on main after merging: ${err.message}`)
      }
    }
  }

  // ── 3. Main health ──
  for (const workflow_id of MAIN_WORKFLOWS) {
    let runs
    try {
      runs = (await github.rest.actions.listWorkflowRuns({
        owner, repo, workflow_id, branch: 'main', status: 'completed', per_page: 10,
      })).data.workflow_runs
    } catch (err) {
      if (err.status === 404) continue
      throw err
    }
    // Cancelled and skipped runs were superseded; they say nothing.
    const last = runs.find((r) => r.conclusion !== 'cancelled' && r.conclusion !== 'skipped')
    if (last && FAILED.has(last.conclusion)) {
      attention.push(`- [ ] **main is red** in ${last.name}: [failed run](${last.html_url}) (${last.event}, ${last.created_at.slice(0, 10)})`)
    }
  }

  // ── 4. Known vulnerabilities on main ──
  // A fresh advisory is Dependabot's job for a few days. Past that, or when
  // nothing is open that could fix it (a fix that needs a major is ignored
  // by dependabot.yml), it needs a human.
  if (audit && audit.error) {
    attention.push('- [ ] **npm audit on main could not run**: see the "Audit main\'s lockfile" step of the latest Dependency Autopilot run')
  } else if (audit && (audit.high + audit.critical) > 0) {
    const recentPr = prs.some((pr) => ageDays(pr.created_at, now) <= AUDIT_GRACE_DAYS)
    if (!recentPr) {
      attention.push(`- [ ] **npm audit on main**: ${audit.critical} critical, ${audit.high} high. Run \`npm audit\` to see them; no recent Dependabot PR is fixing them.`)
    }
  }

  await reconcileIssue({ github, owner, repo, core, attention, assignee, merged })
  return { attention, merged }
}

async function reconcileIssue({ github, owner, repo, core, attention, assignee, merged }) {
  const open = (await github.paginate(github.rest.issues.listForRepo, {
    owner, repo, state: 'open', creator: 'github-actions[bot]', per_page: 100,
  })).find((i) => i.title === ISSUE_TITLE && !i.pull_request)

  if (!attention.length) {
    if (open) {
      await github.rest.issues.createComment({ owner, repo, issue_number: open.number, body: 'All clear: every item is resolved. Closing.' })
      await github.rest.issues.update({ owner, repo, issue_number: open.number, state: 'closed', state_reason: 'completed' })
      core.info(`Closed #${open.number}`)
    }
    return
  }

  const items = attention.join('\n')
  const body = [
    'The dependency autopilot found things it cannot fix on its own.',
    'This issue updates itself on every sweep and closes when the list is empty.',
    '',
    items,
    '',
    merged.length ? `Merged this sweep: ${merged.map(link).join(', ')}` : '',
    '<sub>Written by `.github/workflows/deps-autopilot.yml`. Edits to this body are overwritten.</sub>',
  ].filter((l, i, a) => l !== '' || a[i - 1] !== '').join('\n')

  if (!open) {
    const created = await github.rest.issues.create({
      owner, repo, title: ISSUE_TITLE, body, assignees: assignee ? [assignee] : [],
    })
    core.info(`Opened #${created.data.number}`)
    return
  }

  // Only touch the issue when the list changed. A body edit notifies nobody,
  // so new items also get a comment, which emails the assignee. Items are
  // compared by what comes before the first colon (PR + kind, or workflow):
  // run links and day counts after it change every sweep and are not news.
  const previous = (open.body || '').split('\n').filter((l) => l.startsWith('- [ ]'))
  const previousKeys = new Set(previous.map(itemKey))
  const added = attention.filter((l) => !previousKeys.has(itemKey(l)))
  if (previous.join('\n') !== items) {
    await github.rest.issues.update({ owner, repo, issue_number: open.number, body })
    if (added.length) {
      await github.rest.issues.createComment({ owner, repo, issue_number: open.number, body: `New:\n\n${added.join('\n')}` })
    }
    core.info(`Updated #${open.number}`)
  }
}

module.exports = { sweep, parseBumps, isBreaking, gate, REQUIRED_CHECKS, ISSUE_TITLE }
