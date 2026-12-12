CREATE TYPE "public"."talent_bank_consent_source" AS ENUM('application', 'renewal');--> statement-breakpoint
ALTER TYPE "public"."job_visibility" ADD VALUE 'internal';--> statement-breakpoint
CREATE TABLE "talent_bank_consent" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"candidate_id" text NOT NULL,
	"application_id" text,
	"source" "talent_bank_consent_source" NOT NULL,
	"months" integer NOT NULL,
	"notice_version" text NOT NULL,
	"granted_at" timestamp DEFAULT now() NOT NULL,
	"expires_at" timestamp NOT NULL,
	"withdrawn_at" timestamp,
	"ip_address" text,
	"user_agent" text
);
--> statement-breakpoint
ALTER TABLE "candidate" ADD COLUMN "talent_bank_expires_at" timestamp;--> statement-breakpoint
ALTER TABLE "candidate" ADD COLUMN "talent_bank_reminder_sent_at" timestamp;--> statement-breakpoint
ALTER TABLE "org_settings" ADD COLUMN "talent_bank_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "org_settings" ADD COLUMN "talent_bank_months" integer DEFAULT 12 NOT NULL;--> statement-breakpoint
ALTER TABLE "talent_bank_consent" ADD CONSTRAINT "talent_bank_consent_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "talent_bank_consent" ADD CONSTRAINT "talent_bank_consent_candidate_id_candidate_id_fk" FOREIGN KEY ("candidate_id") REFERENCES "public"."candidate"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "talent_bank_consent" ADD CONSTRAINT "talent_bank_consent_application_id_application_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."application"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "talent_bank_consent_organization_id_idx" ON "talent_bank_consent" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "talent_bank_consent_candidate_id_idx" ON "talent_bank_consent" USING btree ("candidate_id");--> statement-breakpoint
CREATE INDEX "candidate_talent_bank_idx" ON "candidate" USING btree ("organization_id","talent_bank_expires_at");