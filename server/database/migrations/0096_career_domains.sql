-- Custom domains for the career site — see shared/career-domain.ts
--
-- One row per organization: the hostname the org connected, which provider
-- routes it (Railway's edge or the operator's own proxy), the DNS records the
-- org has to create with what the last check saw, and the verification
-- lifecycle (pending → active → error → active) the scheduled check drives.

CREATE TABLE "career_domain" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"hostname" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"provider" text NOT NULL,
	"provider_domain_id" text,
	"verification_token" text NOT NULL,
	"dns_records" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"tls_state" text DEFAULT 'unknown' NOT NULL,
	"dns_ok" boolean DEFAULT false NOT NULL,
	"last_error" text,
	"last_checked_at" timestamp,
	"verified_at" timestamp,
	"consecutive_failures" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "career_domain" ADD CONSTRAINT "career_domain_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "career_domain_organization_id_idx" ON "career_domain" USING btree ("organization_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "career_domain_hostname_idx" ON "career_domain" USING btree ("hostname");
