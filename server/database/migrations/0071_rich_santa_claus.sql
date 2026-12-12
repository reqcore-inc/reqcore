CREATE TABLE "legal_acceptance" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"version" text NOT NULL,
	"context" text DEFAULT 'sign_up' NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"accepted_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "legal_acceptance" ADD CONSTRAINT "legal_acceptance_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "legal_acceptance_user_id_idx" ON "legal_acceptance" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "legal_acceptance_user_version_idx" ON "legal_acceptance" USING btree ("user_id","version");