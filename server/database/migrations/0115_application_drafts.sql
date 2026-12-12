CREATE TABLE "application_draft" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"job_id" text NOT NULL,
	"email" text NOT NULL,
	"data" jsonb NOT NULL,
	"files" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"link_sent_at" timestamp,
	"reminder_sent_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "application_draft" ADD CONSTRAINT "application_draft_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_draft" ADD CONSTRAINT "application_draft_job_id_job_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."job"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "application_draft_job_email_idx" ON "application_draft" USING btree ("job_id","email");--> statement-breakpoint
CREATE INDEX "application_draft_organization_email_idx" ON "application_draft" USING btree ("organization_id","email");--> statement-breakpoint
CREATE INDEX "application_draft_updated_at_idx" ON "application_draft" USING btree ("updated_at");