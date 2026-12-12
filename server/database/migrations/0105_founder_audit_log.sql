CREATE TABLE "founder_audit_log" (
	"id" text PRIMARY KEY NOT NULL,
	"actor_user_id" text,
	"actor_email" text NOT NULL,
	"action" text NOT NULL,
	"organization_id" text,
	"organization_name" text,
	"target_email" text,
	"metadata" jsonb,
	"ip_address" text,
	"user_agent" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "founder_audit_log" ADD CONSTRAINT "founder_audit_log_actor_user_id_user_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "founder_audit_log_created_at_idx" ON "founder_audit_log" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "founder_audit_log_organization_id_idx" ON "founder_audit_log" USING btree ("organization_id");