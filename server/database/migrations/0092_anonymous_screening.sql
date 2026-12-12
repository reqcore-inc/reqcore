-- Anonymous first-pass screening — see shared/anonymous-screening.ts
--
-- One switch, and deliberately nothing else. The alias an anonymized candidate
-- is shown under is derived from their candidate id rather than stored, so
-- turning this on needs no backfill and turning it off leaves no residue; and
-- "has this application been shortlisted yet" is already answered by
-- application.status and its stage's category.
ALTER TABLE "org_settings" ADD COLUMN "anonymous_screening_enabled" boolean DEFAULT false NOT NULL;
