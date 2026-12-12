CREATE TYPE "public"."job_visibility" AS ENUM('public', 'unlisted');--> statement-breakpoint
ALTER TYPE "public"."job_type" ADD VALUE 'temporary' BEFORE 'contract';--> statement-breakpoint
ALTER TYPE "public"."job_type" ADD VALUE 'seasonal' BEFORE 'contract';--> statement-breakpoint
ALTER TYPE "public"."job_type" ADD VALUE 'freelance' BEFORE 'internship';--> statement-breakpoint
ALTER TYPE "public"."job_type" ADD VALUE 'apprenticeship';--> statement-breakpoint
ALTER TYPE "public"."job_type" ADD VALUE 'per_diem';--> statement-breakpoint
ALTER TYPE "public"."job_type" ADD VALUE 'volunteer';--> statement-breakpoint
ALTER TABLE "job" ADD COLUMN "openings" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "job" ADD COLUMN "position_percentage" integer;--> statement-breakpoint
ALTER TABLE "job" ADD COLUMN "start_date" date;--> statement-breakpoint
ALTER TABLE "job" ADD COLUMN "visibility" "job_visibility" DEFAULT 'public' NOT NULL;