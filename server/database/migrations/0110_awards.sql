CREATE TYPE "public"."award_agreement_kind" AS ENUM('agreement', 'amendment');--> statement-breakpoint
CREATE TYPE "public"."award_agreement_status" AS ENUM('draft', 'sent', 'signed', 'void');--> statement-breakpoint
CREATE TYPE "public"."award_payment_status" AS ENUM('scheduled', 'approved', 'paid', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."award_report_kind" AS ENUM('interim', 'final', 'other');--> statement-breakpoint
CREATE TYPE "public"."award_report_status" AS ENUM('upcoming', 'submitted', 'changes_requested', 'approved', 'waived');--> statement-breakpoint
CREATE TYPE "public"."award_status" AS ENUM('draft', 'active', 'closed', 'cancelled');--> statement-breakpoint
CREATE TABLE "award" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"application_id" text NOT NULL,
	"job_id" text NOT NULL,
	"candidate_id" text NOT NULL,
	"status" "award_status" DEFAULT 'draft' NOT NULL,
	"title" text NOT NULL,
	"amount_minor" bigint DEFAULT 0 NOT NULL,
	"currency" text DEFAULT 'NOK' NOT NULL,
	"awarded_at" timestamp,
	"start_date" date,
	"end_date" date,
	"purpose" text,
	"recipient_organization" text,
	"contact_email" text,
	"closeout_checklist" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"closeout_note" text,
	"closed_at" timestamp,
	"closed_by_id" text,
	"portal_token_version" integer DEFAULT 1 NOT NULL,
	"created_by_id" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "award_agreement" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"award_id" text NOT NULL,
	"kind" "award_agreement_kind" DEFAULT 'agreement' NOT NULL,
	"version" integer NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"body_hash" text,
	"status" "award_agreement_status" DEFAULT 'draft' NOT NULL,
	"sent_at" timestamp,
	"signed_at" timestamp,
	"signer_name" text,
	"signer_email" text,
	"signer_ip" text,
	"signer_user_agent" text,
	"countersigned_by_id" text,
	"countersigned_name" text,
	"countersigned_at" timestamp,
	"voided_at" timestamp,
	"void_reason" text,
	"created_by_id" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "award_payment" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"award_id" text NOT NULL,
	"label" text NOT NULL,
	"amount_minor" bigint NOT NULL,
	"due_date" date,
	"status" "award_payment_status" DEFAULT 'scheduled' NOT NULL,
	"requires_report_id" text,
	"paid_at" timestamp,
	"paid_reference" text,
	"note" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "award_report" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"award_id" text NOT NULL,
	"kind" "award_report_kind" DEFAULT 'interim' NOT NULL,
	"title" text NOT NULL,
	"instructions" text,
	"due_date" date NOT NULL,
	"questions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"answers" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" "award_report_status" DEFAULT 'upcoming' NOT NULL,
	"submitted_at" timestamp,
	"submitted_by_name" text,
	"review_note" text,
	"reviewed_by_id" text,
	"reviewed_at" timestamp,
	"reminders_sent" integer DEFAULT 0 NOT NULL,
	"last_reminder_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "award_report_file" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"report_id" text NOT NULL,
	"storage_key" text NOT NULL,
	"filename" text NOT NULL,
	"mime_type" text NOT NULL,
	"size_bytes" integer NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "org_settings" ADD COLUMN "awards_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "org_settings" ADD COLUMN "workspace_mode" text DEFAULT 'recruiting' NOT NULL;--> statement-breakpoint
ALTER TABLE "org_settings" ADD COLUMN "award_agreement_template" text;--> statement-breakpoint
ALTER TABLE "org_settings" ADD COLUMN "award_default_currency" text DEFAULT 'NOK' NOT NULL;--> statement-breakpoint
ALTER TABLE "award" ADD CONSTRAINT "award_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "award" ADD CONSTRAINT "award_application_id_application_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."application"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "award" ADD CONSTRAINT "award_job_id_job_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."job"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "award" ADD CONSTRAINT "award_candidate_id_candidate_id_fk" FOREIGN KEY ("candidate_id") REFERENCES "public"."candidate"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "award" ADD CONSTRAINT "award_closed_by_id_user_id_fk" FOREIGN KEY ("closed_by_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "award" ADD CONSTRAINT "award_created_by_id_user_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "award_agreement" ADD CONSTRAINT "award_agreement_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "award_agreement" ADD CONSTRAINT "award_agreement_award_id_award_id_fk" FOREIGN KEY ("award_id") REFERENCES "public"."award"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "award_agreement" ADD CONSTRAINT "award_agreement_countersigned_by_id_user_id_fk" FOREIGN KEY ("countersigned_by_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "award_agreement" ADD CONSTRAINT "award_agreement_created_by_id_user_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "award_payment" ADD CONSTRAINT "award_payment_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "award_payment" ADD CONSTRAINT "award_payment_award_id_award_id_fk" FOREIGN KEY ("award_id") REFERENCES "public"."award"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "award_payment" ADD CONSTRAINT "award_payment_requires_report_id_award_report_id_fk" FOREIGN KEY ("requires_report_id") REFERENCES "public"."award_report"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "award_report" ADD CONSTRAINT "award_report_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "award_report" ADD CONSTRAINT "award_report_award_id_award_id_fk" FOREIGN KEY ("award_id") REFERENCES "public"."award"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "award_report" ADD CONSTRAINT "award_report_reviewed_by_id_user_id_fk" FOREIGN KEY ("reviewed_by_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "award_report_file" ADD CONSTRAINT "award_report_file_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "award_report_file" ADD CONSTRAINT "award_report_file_report_id_award_report_id_fk" FOREIGN KEY ("report_id") REFERENCES "public"."award_report"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "award_application_id_idx" ON "award" USING btree ("application_id");--> statement-breakpoint
CREATE INDEX "award_organization_status_idx" ON "award" USING btree ("organization_id","status");--> statement-breakpoint
CREATE INDEX "award_job_id_idx" ON "award" USING btree ("job_id");--> statement-breakpoint
CREATE INDEX "award_candidate_id_idx" ON "award" USING btree ("candidate_id");--> statement-breakpoint
CREATE UNIQUE INDEX "award_agreement_award_version_idx" ON "award_agreement" USING btree ("award_id","version");--> statement-breakpoint
CREATE INDEX "award_agreement_organization_id_idx" ON "award_agreement" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "award_payment_award_id_idx" ON "award_payment" USING btree ("award_id");--> statement-breakpoint
CREATE INDEX "award_payment_organization_id_idx" ON "award_payment" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "award_report_award_id_idx" ON "award_report" USING btree ("award_id","due_date");--> statement-breakpoint
CREATE INDEX "award_report_status_due_idx" ON "award_report" USING btree ("status","due_date");--> statement-breakpoint
CREATE INDEX "award_report_organization_id_idx" ON "award_report" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "award_report_file_report_id_idx" ON "award_report_file" USING btree ("report_id");--> statement-breakpoint
CREATE INDEX "award_report_file_organization_id_idx" ON "award_report_file" USING btree ("organization_id");