# Data Retention & GDPR

Reqcore ships a free data-retention and erasure foundation for both hosted
and self-hosted deployments. No paid plan, license key, or quota gates any of it —
storage limitation (Art. 5(1)(e)) is a legal obligation of the controller, so
gating it behind a tier would be indefensible.

> **Two switches, both required.** A candidate is only ever quarantined or erased
> automatically when **both** the instance-wide `GDPR_CLEANUP_ENABLED=true` and the
> organization's own `retentionEnabled` are on. The instance switch is fail-closed
> (default `false`) and is not visible to or changeable by an organization, so
> *Settings → Privacy & Retention* shows an explicit warning when a policy is
> enabled on an instance where the sweep is off. Operators: set it in the runbook,
> not ad hoc.

> **Scope.** These tools help you operate a GDPR-aligned retention process; they
> do not by themselves make a deployment "GDPR-compliant." Compliance also
> depends on your lawful basis, privacy notices, processor agreements (incl. any
> AI providers), backup handling, and — for automated candidate scoring — a
> possible DPIA. Treat this as engineering support, not legal advice.

## What it does

- **Retention policy** (per organization): automatically delete candidate data a
  configurable number of months (default **24**) after the end of the candidate's
  **latest recruitment process** — not their upload date.
- **Quarantine window**: expired candidates first enter a recoverable quarantine
  (default **30 days**) before permanent erasure, protecting against mistakes.
  Quarantined candidates are hidden from normal candidate lists and cannot be
  edited, receive internal applications, or receive new uploads. A fresh public
  application counts as renewed engagement: it restores the candidate and resets
  the retention clock before creating the application.
- **Recruiter "Delete" is a soft delete**: deleting a candidate from the candidate
  page quarantines them — they are hidden from lists but **nothing is erased** and
  they can be restored from *Settings → Privacy & Retention*. This makes an
  accidental click harmless; permanent erasure is a separate, deliberate step.
- **Erasure**: a single erasure service removes the candidate's data graph in the
  live system — DB records, applications, documents, **S3 objects**, AI results,
  interviews, responses, custom properties, comments, and activity-log entries.
  Permanent erasure is triggered explicitly from the retention review screen
  (behind a type-the-name confirmation) and by the automated retention sweep; both
  use the **same** path, so they produce identical results. (Backups are handled
  separately — see below.)
- **Exemptions / legal holds**: candidates can be placed on a documented legal
  hold (future expiry + required reason) that suppresses automated erasure *and*
  blocks permanent manual erasure. Permanently erasing a held candidate requires an
  explicit `override=true` to lift the hold. Restoring a candidate from quarantine
  resets its retention clock, so it is not immediately re-quarantined on the next
  sweep.
- **Data-subject support**: per-candidate JSON export (Art. 15 / 20) covering the
  candidate, applications, responses, interviews, scores, AI analysis runs,
  comments, custom properties, and activity log; uploaded-file *contents* are
  retrieved via their individual download links. Corrections are made via the
  normal candidate edit screens.
- **Privacy notice**: an org-configurable notice shown on the public application
  form, with policy URL and contact email.
- **Privacy-safe audit**: every retention action writes a `retention_audit` row
  containing **no** names, emails, filenames, resume content, or storage keys.
- **Employee referrals**: a referral holds the referred person's name and email
  before they are a candidate at all, so it is erased on two paths. Candidate
  erasure removes referral rows matching the candidate **by id or by the address
  they were referred under**, since an unconverted referral has no candidate row
  to cascade from. The retention sweep separately redacts referrals whose
  attribution window closed without the person ever applying: the row survives as
  an anonymous counter of what the employee contributed, with the name, email,
  phone and the referrer's note removed.

Configure it under **Settings → Privacy & Retention**.

## How retention is calculated

```
expiry = (latest application activity OR candidate creation) + retentionMonths
```

floored so that nothing expires until at least 30 days after an org first enables
retention. This gives admins a review window — existing data is **never** deleted
immediately on enabling the feature. Expiry is derived on each cron run (not
stored), so it self-heals when a candidate gets a new application or status change.

### Talent bank consent

The application form can offer an optional, unticked box: *"Keep my application
on file for similar roles for the next N months."* (Settings → Talent bank.)
Unlike the privacy acknowledgement this is consent as a legal basis
(Art. 6(1)(a)) — the pre-contractual basis ends with the process, so keeping
someone longer needs their say-so, and they can take it back.

- Each grant is a `talent_bank_consent` row (source, months, notice version,
  IP/user agent, expiry) and moves `candidate.talent_bank_expires_at` forward.
  Only the candidate can grant: through the form, or the renew link in the
  reminder email. There is no recruiter-side "add to bank".
- The consent expiry is a **floor** on the retention expiry above: a consented
  candidate is kept until the date they agreed to even if their last process
  closed long ago. It is never a ceiling — withdrawing does not shorten the
  normal window.
- Thirty days before expiry the daily task mails one renewal reminder with a
  signed link (`/talent-bank/:token`). Without a renewal the candidate drops out
  of the bank on the date and the ordinary policy takes over.
- Withdrawal (candidate via link, or recruiter on request from the profile)
  clears the expiry and stamps `withdrawn_at` on the open consent rows. Both
  are written to the activity log and show on the candidate's timeline.
- Erasing the candidate cascades the consent rows.

## Running the cleanup job

Reqcore includes a Nitro scheduled task that runs every day at **03:00 UTC**.
The task and the authenticated endpoint below call the same cleanup service:

```
POST /api/admin/retention-cleanup
Header: x-cron-secret: <CRON_SECRET>
Body (optional): { "dryRun": true, "batchSize": 200 }
```

The endpoint can be triggered interactively by an owner/admin
(`candidate:delete` permission). Set `CRON_SECRET` (min 16 chars) only when an
external scheduler needs to call it.

Automated cleanup is **off by default**: `GDPR_CLEANUP_ENABLED` is fail-closed
and must be explicitly set to `true` for any sweep to run. Leaving it unset or
`false` guarantees no automatic deletion and pauses all cleanup runs at the
instance level without changing any organization's stored retention policy.

- **Dry run**: `{ "dryRun": true }` reports what would be quarantined/erased and
  mutates nothing.
- **Idempotent**: safe to run repeatedly. If an S3 object fails to delete, the
  candidate is left intact and retried on the next run (the storage key is never
  lost).

### Hosted (Railway)

The built-in Nitro task runs while the application process is continuously
running. If the service can sleep or scheduled Nitro tasks are unsupported,
configure a Railway cron that POSTs to `/api/admin/retention-cleanup`.

### Self-hosted

The built-in task is sufficient for continuously running Node deployments.
Alternatively, point any scheduler at the endpoint once a day:

```cron
0 3 * * * curl -fsS -X POST https://your-host/api/admin/retention-cleanup \
  -H "x-cron-secret: $CRON_SECRET" -H "content-type: application/json" -d '{}'
```

## Backups

Erasure removes live database rows and S3 objects immediately. Backups expire on
their normal rotation schedule rather than being purged on demand (the standard
GDPR posture).

The in-app backup (`POST /api/updates/backup`) dumps the **entire database — every
organization** — so each dump is a personal-data store in its own right. Each run
prunes dumps older than **30 days**, always keeping the **3 most recent** so an
instance that is rarely updated still has something to restore from. Any backup you
take outside this path (a Railway snapshot, a manual `pg_dump`) is *not* covered and
needs its own documented rotation before you can make a retention claim about it.

**After restoring any backup, re-run the cleanup job** so that candidates past their
purge date are erased again and not silently resurrected. The backup endpoint returns
this instruction in `postRestoreAction`.

Chatbot conversations have a separate 180-day inactivity retention period. The
built-in daily retention task deletes expired conversations and their messages,
tool metadata, sources, and typed entity references through database cascades.
Candidate export and erasure use those typed references so candidate-derived
chatbot messages are included in access exports and redacted during erasure.

## Controller / processor split

The organization is the **data controller**. For data-subject access, erasure, or
correction requests, the org is responsible for verifying the requester's identity
before acting, then using the admin tools (export / erase / edit). Reqcore does
not expose a candidate-facing self-service portal.
