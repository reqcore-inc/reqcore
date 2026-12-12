CREATE TABLE "application_revision" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"application_id" text NOT NULL,
	"source" text DEFAULT 'candidate' NOT NULL,
	"changes" jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "application_revision" ADD CONSTRAINT "application_revision_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_revision" ADD CONSTRAINT "application_revision_application_id_application_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."application"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "application_revision_organization_id_idx" ON "application_revision" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "application_revision_application_id_idx" ON "application_revision" USING btree ("application_id","created_at");