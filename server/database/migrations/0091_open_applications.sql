-- Open applications ("åpen søknad") — see shared/open-application.ts
--
-- The open application is modelled as a job so it inherits the form,
-- questions, rules, pipeline, documents, source tracking and AI runs that
-- already hang off one. What is added here is what tells it apart from a
-- vacancy, and what the areas of interest need in order to route, match,
-- alert and be counted.

CREATE TYPE "public"."job_kind" AS ENUM('role', 'open_application');
--> statement-breakpoint
ALTER TABLE "job" ADD COLUMN "kind" "job_kind" DEFAULT 'role' NOT NULL;
--> statement-breakpoint
ALTER TABLE "job" ADD COLUMN "area_of_interest" text;
--> statement-breakpoint
-- One open application per organization. Two would mean two career-page
-- buttons and two pipelines with nothing to say which is canonical.
CREATE UNIQUE INDEX "job_one_open_application_per_org_idx" ON "job" ("organization_id") WHERE "job"."kind" = 'open_application';
--> statement-breakpoint
CREATE INDEX "job_org_kind_idx" ON "job" ("organization_id","kind");
--> statement-breakpoint

-- Marks a product-provisioned question the code has to find again by name.
-- NULL for every recruiter-authored question.
ALTER TABLE "job_question" ADD COLUMN "key" text;
--> statement-breakpoint
CREATE UNIQUE INDEX "job_question_job_key_idx" ON "job_question" ("job_id","key") WHERE "job_question"."key" IS NOT NULL;
--> statement-breakpoint

-- The open application gets its own attribution channel: hires that came
-- through it have to be countable separately from the rest of the career page.
ALTER TYPE "public"."source_channel" ADD VALUE 'open_application';
--> statement-breakpoint

-- Org-level policy around the open application.
ALTER TABLE "org_settings" ADD COLUMN "open_application_ack_enabled" boolean DEFAULT true NOT NULL;
--> statement-breakpoint
ALTER TABLE "org_settings" ADD COLUMN "open_application_ack_subject" text;
--> statement-breakpoint
ALTER TABLE "org_settings" ADD COLUMN "open_application_ack_body" text;
--> statement-breakpoint
ALTER TABLE "org_settings" ADD COLUMN "open_application_response_days" integer DEFAULT 14 NOT NULL;
--> statement-breakpoint
ALTER TABLE "org_settings" ADD COLUMN "open_application_alerts_enabled" boolean DEFAULT true NOT NULL;
--> statement-breakpoint

-- Exactly-once ledger for "a role opened in your area" emails. The unique
-- index is the guard: a send is claimed by inserting, never by checking first,
-- so a retried or concurrent publish cannot mail the same person twice.
CREATE TABLE "open_application_alert" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"job_id" text NOT NULL,
	"candidate_id" text NOT NULL,
	"matched_areas" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"sent_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "open_application_alert" ADD CONSTRAINT "open_application_alert_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "open_application_alert" ADD CONSTRAINT "open_application_alert_job_id_job_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."job"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "open_application_alert" ADD CONSTRAINT "open_application_alert_candidate_id_candidate_id_fk" FOREIGN KEY ("candidate_id") REFERENCES "public"."candidate"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "open_application_alert_job_candidate_idx" ON "open_application_alert" ("job_id","candidate_id");
--> statement-breakpoint
CREATE INDEX "open_application_alert_organization_id_idx" ON "open_application_alert" ("organization_id");
--> statement-breakpoint
CREATE INDEX "open_application_alert_candidate_id_idx" ON "open_application_alert" ("candidate_id");
