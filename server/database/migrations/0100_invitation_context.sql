-- Contextual invitations: an org invitation sent from a job, a candidate or an
-- interview remembers what it was about, so the email can say so and the
-- invitee lands on that page when they accept (shared/invite-context.ts).
-- One row per invitation; goes away with the invitation.

CREATE TABLE IF NOT EXISTS "invitation_context" (
	"id" text PRIMARY KEY NOT NULL,
	"invitation_id" text NOT NULL,
	"organization_id" text NOT NULL,
	"resource_type" text NOT NULL,
	"resource_id" text NOT NULL,
	"job_id" text,
	"note" text,
	"created_by_id" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "invitation_context" ADD CONSTRAINT "invitation_context_invitation_id_invitation_id_fk" FOREIGN KEY ("invitation_id") REFERENCES "public"."invitation"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitation_context" ADD CONSTRAINT "invitation_context_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitation_context" ADD CONSTRAINT "invitation_context_job_id_job_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."job"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitation_context" ADD CONSTRAINT "invitation_context_created_by_id_user_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "invitation_context_invitation_id_idx" ON "invitation_context" USING btree ("invitation_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "invitation_context_organization_id_idx" ON "invitation_context" USING btree ("organization_id");
