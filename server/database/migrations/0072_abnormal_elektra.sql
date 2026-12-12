CREATE TABLE "application_privacy_notice" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"application_id" text NOT NULL,
	"candidate_id" text NOT NULL,
	"notice_version" text NOT NULL,
	"policy_text" text,
	"policy_url" text,
	"ai_screening_disclosed" boolean DEFAULT false NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"accepted_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "application_privacy_notice" ADD CONSTRAINT "application_privacy_notice_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_privacy_notice" ADD CONSTRAINT "application_privacy_notice_application_id_application_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."application"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_privacy_notice" ADD CONSTRAINT "application_privacy_notice_candidate_id_candidate_id_fk" FOREIGN KEY ("candidate_id") REFERENCES "public"."candidate"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "application_privacy_notice_application_idx" ON "application_privacy_notice" USING btree ("application_id");--> statement-breakpoint
CREATE INDEX "application_privacy_notice_organization_id_idx" ON "application_privacy_notice" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "application_privacy_notice_candidate_id_idx" ON "application_privacy_notice" USING btree ("candidate_id");