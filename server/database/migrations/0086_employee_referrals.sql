CREATE TYPE "public"."referral_reward_status" AS ENUM('none', 'pending', 'eligible', 'paid', 'void');--> statement-breakpoint
CREATE TYPE "public"."referral_status" AS ENUM('invited', 'applied', 'in_review', 'interviewing', 'hired', 'not_proceeding', 'expired', 'duplicate');--> statement-breakpoint
CREATE TABLE "referral" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"referrer_id" text NOT NULL,
	"job_id" text,
	"candidate_id" text,
	"application_id" text,
	"candidate_first_name" text NOT NULL,
	"candidate_last_name" text NOT NULL,
	"candidate_email" text NOT NULL,
	"candidate_phone" text,
	"relationship" text,
	"note" text,
	"status" "referral_status" DEFAULT 'invited' NOT NULL,
	"reward_status" "referral_reward_status" DEFAULT 'none' NOT NULL,
	"reward_amount" integer,
	"reward_currency" text,
	"reward_note" text,
	"reward_due_at" timestamp,
	"reward_paid_at" timestamp,
	"applied_at" timestamp,
	"hired_at" timestamp,
	"expires_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "referrer" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"user_id" text,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"department" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"portal_token_version" integer DEFAULT 0 NOT NULL,
	"invited_at" timestamp,
	"last_active_at" timestamp,
	"created_by_id" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "application_source" ADD COLUMN "referrer_id" text;--> statement-breakpoint
ALTER TABLE "org_settings" ADD COLUMN "referral_program_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "org_settings" ADD COLUMN "referral_attribution_days" integer DEFAULT 180 NOT NULL;--> statement-breakpoint
ALTER TABLE "org_settings" ADD COLUMN "referral_reward_delay_days" integer DEFAULT 90 NOT NULL;--> statement-breakpoint
ALTER TABLE "org_settings" ADD COLUMN "referral_reward_amount" integer;--> statement-breakpoint
ALTER TABLE "org_settings" ADD COLUMN "referral_reward_currency" text;--> statement-breakpoint
ALTER TABLE "org_settings" ADD COLUMN "referral_terms" text;--> statement-breakpoint
ALTER TABLE "tracking_link" ADD COLUMN "referrer_id" text;--> statement-breakpoint
ALTER TABLE "referral" ADD CONSTRAINT "referral_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referral" ADD CONSTRAINT "referral_referrer_id_referrer_id_fk" FOREIGN KEY ("referrer_id") REFERENCES "public"."referrer"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referral" ADD CONSTRAINT "referral_job_id_job_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."job"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referral" ADD CONSTRAINT "referral_candidate_id_candidate_id_fk" FOREIGN KEY ("candidate_id") REFERENCES "public"."candidate"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referral" ADD CONSTRAINT "referral_application_id_application_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."application"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referrer" ADD CONSTRAINT "referrer_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referrer" ADD CONSTRAINT "referrer_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referrer" ADD CONSTRAINT "referrer_created_by_id_user_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "referral_organization_id_idx" ON "referral" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "referral_referrer_id_idx" ON "referral" USING btree ("referrer_id");--> statement-breakpoint
CREATE INDEX "referral_job_id_idx" ON "referral" USING btree ("job_id");--> statement-breakpoint
CREATE INDEX "referral_candidate_id_idx" ON "referral" USING btree ("candidate_id");--> statement-breakpoint
CREATE INDEX "referral_application_id_idx" ON "referral" USING btree ("application_id");--> statement-breakpoint
CREATE INDEX "referral_org_email_status_idx" ON "referral" USING btree ("organization_id","candidate_email","status");--> statement-breakpoint
CREATE INDEX "referral_org_status_idx" ON "referral" USING btree ("organization_id","status");--> statement-breakpoint
CREATE INDEX "referrer_organization_id_idx" ON "referrer" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "referrer_org_email_idx" ON "referrer" USING btree ("organization_id","email");--> statement-breakpoint
CREATE INDEX "referrer_user_id_idx" ON "referrer" USING btree ("user_id");--> statement-breakpoint
ALTER TABLE "application_source" ADD CONSTRAINT "application_source_referrer_id_referrer_id_fk" FOREIGN KEY ("referrer_id") REFERENCES "public"."referrer"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tracking_link" ADD CONSTRAINT "tracking_link_referrer_id_referrer_id_fk" FOREIGN KEY ("referrer_id") REFERENCES "public"."referrer"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "application_source_referrer_id_idx" ON "application_source" USING btree ("referrer_id");--> statement-breakpoint
CREATE INDEX "tracking_link_referrer_id_idx" ON "tracking_link" USING btree ("referrer_id");