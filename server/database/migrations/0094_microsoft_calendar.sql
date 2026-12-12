-- Microsoft 365 (Outlook) calendar support — see server/utils/microsoft-calendar.ts
--
-- The integration row already stores tokens and a webhook channel for Google;
-- Microsoft reuses the same columns. What is added is an access-token expiry
-- (Graph tokens last about an hour and the refresh is ours to do) and a
-- per-interview provider so an event can be updated or cancelled through the
-- calendar it was created in, even after the user switches provider.

ALTER TYPE "public"."calendar_provider" ADD VALUE IF NOT EXISTS 'microsoft';
--> statement-breakpoint
ALTER TABLE "calendar_integration" ADD COLUMN "token_expires_at" timestamp;
--> statement-breakpoint
ALTER TABLE "interview" ADD COLUMN "calendar_provider" "calendar_provider";
--> statement-breakpoint
-- Every event synced before this migration went to Google Calendar.
UPDATE "interview" SET "calendar_provider" = 'google' WHERE "google_calendar_event_id" IS NOT NULL AND "calendar_provider" IS NULL;
