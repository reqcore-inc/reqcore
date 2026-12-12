-- A career page is no longer live the moment an org exists.
--
-- `enabled` defaulted to true and every read fell back to true when the org had
-- no `career_page` row, so a brand-new org had a public /career/:slug page —
-- its name, its logo and whatever roles it opened — before anyone had looked at
-- the builder. Signing up is not the same as publishing. The column now
-- defaults to false and the publish endpoint is what turns the page on; the
-- Settings tab's live switch still takes it back down.
--
-- Backfill first: every org that exists today has a live page, and flipping the
-- fallback must not take it dark. Orgs without a row get one with enabled=true,
-- which is exactly what they were being served implicitly. Rows that already
-- exist keep whatever the org chose.
INSERT INTO "career_page" ("id", "organization_id", "enabled")
SELECT gen_random_uuid()::text, o."id", true
FROM "organization" o
WHERE NOT EXISTS (
	SELECT 1 FROM "career_page" c WHERE c."organization_id" = o."id"
);--> statement-breakpoint
ALTER TABLE "career_page" ALTER COLUMN "enabled" SET DEFAULT false;
