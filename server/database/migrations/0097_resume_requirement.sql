-- Resume/CV goes from a boolean to the three states the phone field already has.
--
-- `require_resume` conflated "must attach a CV" with "may attach a CV": off
-- meant the upload field was not rendered at all, so a role that did not
-- *demand* a CV gave candidates no way to send one. Recruiters only ever
-- chose between "Required" and "Off" — nobody asked for a form with no CV
-- field, they asked for one where the CV is not mandatory.
--
-- Hence the backfill: true → 'required', false → 'optional'. A recruiter who
-- genuinely wants no CV upload now has a 'hidden' state to pick, which the
-- two-state toggle never offered.
--
-- `require_resume` is left in place (this schema has never dropped a column)
-- but is no longer read or written by the application.

ALTER TABLE "job" ADD COLUMN "resume_requirement" text DEFAULT 'optional' NOT NULL;--> statement-breakpoint
UPDATE "job" SET "resume_requirement" = CASE WHEN "require_resume" THEN 'required' ELSE 'optional' END;
