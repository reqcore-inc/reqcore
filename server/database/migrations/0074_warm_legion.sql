CREATE TABLE "subprocessor_notice_delivery" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"provider" text NOT NULL,
	"legal_version" text NOT NULL,
	"recipient_email" text NOT NULL,
	"effective_at" timestamp NOT NULL,
	"status" text NOT NULL,
	"provider_message_id" text,
	"error_message" text,
	"sent_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "subprocessor_notice_delivery" ADD CONSTRAINT "subprocessor_notice_delivery_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "subprocessor_notice_delivery_unique_idx" ON "subprocessor_notice_delivery" USING btree ("organization_id","provider","effective_at","recipient_email");--> statement-breakpoint
CREATE INDEX "subprocessor_notice_delivery_org_idx" ON "subprocessor_notice_delivery" USING btree ("organization_id","sent_at");