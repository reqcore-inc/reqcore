ALTER TABLE "application_privacy_notice" ADD COLUMN "ai_screening_choice" text DEFAULT 'human_only' NOT NULL;
--> statement-breakpoint
-- The former default=true migration cannot distinguish an intentional opt-in
-- from a legacy product default. Fail closed once: existing roles must be
-- deliberately re-enabled after the controller reviews the new candidate
-- choice and notice. New roles already default to false in schema and API.
-- updated_at is deliberately left alone: touching it would show every job as
-- freshly edited by nobody in "recently updated" sorts and activity views.
UPDATE "job"
SET "auto_score_on_apply" = false
WHERE "auto_score_on_apply" = true;
