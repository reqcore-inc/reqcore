CREATE TABLE "applicant_upload" (
	"id" text PRIMARY KEY NOT NULL,
	"token" text NOT NULL,
	"organization_id" text NOT NULL,
	"job_id" text NOT NULL,
	"question_id" text NOT NULL,
	"filename" text NOT NULL,
	"size_bytes" integer NOT NULL,
	"storage_key" text NOT NULL,
	"s3_upload_id" text,
	"parts" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" text DEFAULT 'uploading' NOT NULL,
	"mime_type" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"completed_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "application_review" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"panel_id" text NOT NULL,
	"application_id" text NOT NULL,
	"user_id" text NOT NULL,
	"status" "scorecard_status" DEFAULT 'pending' NOT NULL,
	"summary" text,
	"submitted_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "application_review_panel" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"application_id" text NOT NULL,
	"template_id" text,
	"criteria" jsonb NOT NULL,
	"scale_max" integer DEFAULT 4 NOT NULL,
	"scale_labels" jsonb,
	"revealed_at" timestamp,
	"created_by_id" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "application_review_rating" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"review_id" text NOT NULL,
	"criterion_key" text NOT NULL,
	"score" integer,
	"comment" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "job_question" ADD COLUMN "file_kinds" jsonb;--> statement-breakpoint
ALTER TABLE "org_settings" ADD COLUMN "anonymous_reveal_stage_key" text;--> statement-breakpoint
ALTER TABLE "applicant_upload" ADD CONSTRAINT "applicant_upload_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "applicant_upload" ADD CONSTRAINT "applicant_upload_job_id_job_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."job"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "applicant_upload" ADD CONSTRAINT "applicant_upload_question_id_job_question_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."job_question"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_review" ADD CONSTRAINT "application_review_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_review" ADD CONSTRAINT "application_review_panel_id_application_review_panel_id_fk" FOREIGN KEY ("panel_id") REFERENCES "public"."application_review_panel"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_review" ADD CONSTRAINT "application_review_application_id_application_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."application"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_review" ADD CONSTRAINT "application_review_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_review_panel" ADD CONSTRAINT "application_review_panel_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_review_panel" ADD CONSTRAINT "application_review_panel_application_id_application_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."application"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_review_panel" ADD CONSTRAINT "application_review_panel_template_id_scorecard_template_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."scorecard_template"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_review_panel" ADD CONSTRAINT "application_review_panel_created_by_id_user_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_review_rating" ADD CONSTRAINT "application_review_rating_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_review_rating" ADD CONSTRAINT "application_review_rating_review_id_application_review_id_fk" FOREIGN KEY ("review_id") REFERENCES "public"."application_review"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "applicant_upload_token_idx" ON "applicant_upload" USING btree ("token");--> statement-breakpoint
CREATE INDEX "applicant_upload_created_at_idx" ON "applicant_upload" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "application_review_organization_id_idx" ON "application_review" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "application_review_application_id_idx" ON "application_review" USING btree ("application_id");--> statement-breakpoint
CREATE INDEX "application_review_user_id_idx" ON "application_review" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "application_review_panel_user_idx" ON "application_review" USING btree ("panel_id","user_id");--> statement-breakpoint
CREATE INDEX "application_review_panel_organization_id_idx" ON "application_review_panel" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "application_review_panel_application_idx" ON "application_review_panel" USING btree ("application_id");--> statement-breakpoint
CREATE INDEX "application_review_rating_organization_id_idx" ON "application_review_rating" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "application_review_rating_review_criterion_idx" ON "application_review_rating" USING btree ("review_id","criterion_key");