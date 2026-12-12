-- Interview scorecards — the evaluation model. See shared/scorecards.ts.
--
-- Nothing in the schema recorded what a human concluded after meeting a
-- candidate: the AI rubric grades the written application, and the interview
-- row only says a meeting happened. What is added here is the panel's verdict,
-- structured so that two interviewers answered the same questions on the same
-- scale, and neither could read the other before committing to their own.

CREATE TYPE "public"."scorecard_status" AS ENUM('pending', 'submitted');
--> statement-breakpoint
CREATE TYPE "public"."scorecard_recommendation" AS ENUM('strong_no', 'no', 'yes', 'strong_yes');
--> statement-breakpoint

-- A reusable rubric. job_id NULL = org-wide library template.
CREATE TABLE "scorecard_template" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"job_id" text,
	"name" text NOT NULL,
	"description" text,
	"scale_max" integer DEFAULT 4 NOT NULL,
	"scale_labels" jsonb,
	"is_default" boolean DEFAULT false NOT NULL,
	"archived_at" timestamp,
	"created_by_id" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "scorecard_template" ADD CONSTRAINT "scorecard_template_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "scorecard_template" ADD CONSTRAINT "scorecard_template_job_id_job_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."job"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "scorecard_template" ADD CONSTRAINT "scorecard_template_created_by_id_user_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "scorecard_template_organization_id_idx" ON "scorecard_template" USING btree ("organization_id");
--> statement-breakpoint
CREATE INDEX "scorecard_template_job_id_idx" ON "scorecard_template" USING btree ("job_id");
--> statement-breakpoint
-- At most one org-wide default. Job templates are picked by job and need no guard.
CREATE UNIQUE INDEX "scorecard_template_org_default_idx" ON "scorecard_template" USING btree ("organization_id") WHERE "scorecard_template"."is_default" = true and "scorecard_template"."job_id" is null and "scorecard_template"."archived_at" is null;
--> statement-breakpoint

-- One question on a template. Ratings key off "key", not "id", so a criterion
-- can be renamed without orphaning what people already scored.
CREATE TABLE "scorecard_template_criterion" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"template_id" text NOT NULL,
	"key" text NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"display_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "scorecard_template_criterion" ADD CONSTRAINT "scorecard_template_criterion_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "scorecard_template_criterion" ADD CONSTRAINT "scorecard_template_criterion_template_id_scorecard_template_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."scorecard_template"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "scorecard_template_criterion_organization_id_idx" ON "scorecard_template_criterion" USING btree ("organization_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "scorecard_template_criterion_key_idx" ON "scorecard_template_criterion" USING btree ("template_id","key");
--> statement-breakpoint

-- The snapshot. Attaching a template copies its questions and scale onto the
-- interview so a later template edit cannot rewrite what a past panel was asked.
ALTER TABLE "interview" ADD COLUMN "scorecard_template_id" text;
--> statement-breakpoint
ALTER TABLE "interview" ADD COLUMN "scorecard_criteria" jsonb;
--> statement-breakpoint
ALTER TABLE "interview" ADD COLUMN "scorecard_scale_max" integer;
--> statement-breakpoint
ALTER TABLE "interview" ADD COLUMN "scorecard_scale_labels" jsonb;
--> statement-breakpoint
-- Null = the panel is still blind to each other.
ALTER TABLE "interview" ADD COLUMN "scorecards_revealed_at" timestamp;
--> statement-breakpoint
ALTER TABLE "interview" ADD CONSTRAINT "interview_scorecard_template_id_scorecard_template_id_fk" FOREIGN KEY ("scorecard_template_id") REFERENCES "public"."scorecard_template"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint

-- One interviewer's evaluation. The row exists from the moment the panel is
-- set, so "who still owes an opinion" is a query rather than a guess.
CREATE TABLE "interview_scorecard" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"interview_id" text NOT NULL,
	"application_id" text NOT NULL,
	"user_id" text NOT NULL,
	"status" "scorecard_status" DEFAULT 'pending' NOT NULL,
	"recommendation" "scorecard_recommendation",
	"summary" text,
	"submitted_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "interview_scorecard" ADD CONSTRAINT "interview_scorecard_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "interview_scorecard" ADD CONSTRAINT "interview_scorecard_interview_id_interview_id_fk" FOREIGN KEY ("interview_id") REFERENCES "public"."interview"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "interview_scorecard" ADD CONSTRAINT "interview_scorecard_application_id_application_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."application"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "interview_scorecard" ADD CONSTRAINT "interview_scorecard_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "interview_scorecard_organization_id_idx" ON "interview_scorecard" USING btree ("organization_id");
--> statement-breakpoint
CREATE INDEX "interview_scorecard_application_id_idx" ON "interview_scorecard" USING btree ("application_id");
--> statement-breakpoint
CREATE INDEX "interview_scorecard_user_id_idx" ON "interview_scorecard" USING btree ("user_id");
--> statement-breakpoint
-- One scorecard per interviewer per interview. This uniqueness is what the
-- blind rests on: "have you submitted yours?" has to be a single lookup.
CREATE UNIQUE INDEX "interview_scorecard_interview_user_idx" ON "interview_scorecard" USING btree ("interview_id","user_id");
--> statement-breakpoint

-- One answer to one criterion. score NULL = "I did not get to assess this",
-- which is a real answer and is not the same as a low score.
CREATE TABLE "scorecard_rating" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"scorecard_id" text NOT NULL,
	"criterion_key" text NOT NULL,
	"score" integer,
	"comment" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "scorecard_rating" ADD CONSTRAINT "scorecard_rating_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "scorecard_rating" ADD CONSTRAINT "scorecard_rating_scorecard_id_interview_scorecard_id_fk" FOREIGN KEY ("scorecard_id") REFERENCES "public"."interview_scorecard"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "scorecard_rating_organization_id_idx" ON "scorecard_rating" USING btree ("organization_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "scorecard_rating_scorecard_criterion_idx" ON "scorecard_rating" USING btree ("scorecard_id","criterion_key");
