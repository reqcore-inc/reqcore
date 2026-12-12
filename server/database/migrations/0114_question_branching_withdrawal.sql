ALTER TABLE "job_question" ADD COLUMN "show_if" jsonb;--> statement-breakpoint
ALTER TABLE "application" ADD COLUMN "withdrawn_at" timestamp;--> statement-breakpoint
ALTER TABLE "application" ADD COLUMN "withdrawal_reason" text;