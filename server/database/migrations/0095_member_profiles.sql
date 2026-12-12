-- Member profiles — see shared/member-profile.ts
--
-- Every member of an organization gets a public profile (portrait, title,
-- story, links) that the career page's team section lists and that has its
-- own page under /career/:slug/team/:handle. Keyed by (organization, user)
-- so one account can present itself differently in each workspace.

CREATE TABLE "member_profile" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"user_id" text NOT NULL,
	"handle" text NOT NULL,
	"title" text,
	"about" text,
	"links" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"avatar_storage_key" text,
	"visible" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "member_profile" ADD CONSTRAINT "member_profile_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "member_profile" ADD CONSTRAINT "member_profile_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "member_profile_org_user_idx" ON "member_profile" USING btree ("organization_id","user_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "member_profile_org_handle_idx" ON "member_profile" USING btree ("organization_id","handle");
