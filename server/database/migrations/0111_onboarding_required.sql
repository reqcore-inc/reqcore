-- Accounts that already exist are not sent back through onboarding: the column
-- is added with false for every current row, then the default flips to true so
-- only accounts created from now on are required to finish it.
ALTER TABLE "user" ADD COLUMN "onboarding_required" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "user" ALTER COLUMN "onboarding_required" SET DEFAULT true;
