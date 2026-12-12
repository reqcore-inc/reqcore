-- Departments and hiring teams: the row-level half of the access model.
-- shared/permissions.ts says what an org role may do; these tables say which
-- jobs a member reaches (shared/access.ts). Existing orgs keep their behaviour:
-- `job_visibility` defaults to `everyone`, and the free-text `job.department`
-- values become real department rows so nothing an org typed is lost.

CREATE TABLE IF NOT EXISTS "department" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"name" text NOT NULL,
	"parent_id" text,
	"path" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "department" ADD CONSTRAINT "department_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "department" ADD CONSTRAINT "department_parent_id_department_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."department"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "department_organization_id_path_idx" ON "department" USING btree ("organization_id","path");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "department_parent_id_idx" ON "department" USING btree ("parent_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "department_org_parent_name_idx" ON "department" USING btree ("organization_id","parent_id","name");--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "department_member" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"department_id" text NOT NULL,
	"user_id" text,
	"invited_email" text,
	"role" text NOT NULL,
	"created_by_id" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "department_member" ADD CONSTRAINT "department_member_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "department_member" ADD CONSTRAINT "department_member_department_id_department_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."department"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "department_member" ADD CONSTRAINT "department_member_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "department_member" ADD CONSTRAINT "department_member_created_by_id_user_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "department_member_department_user_idx" ON "department_member" USING btree ("department_id","user_id") WHERE user_id is not null;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "department_member_department_email_idx" ON "department_member" USING btree ("department_id","invited_email") WHERE invited_email is not null;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "department_member_user_org_idx" ON "department_member" USING btree ("user_id","organization_id");--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "job_member" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"job_id" text NOT NULL,
	"user_id" text,
	"invited_email" text,
	"role" text NOT NULL,
	"created_by_id" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "job_member" ADD CONSTRAINT "job_member_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_member" ADD CONSTRAINT "job_member_job_id_job_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."job"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_member" ADD CONSTRAINT "job_member_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_member" ADD CONSTRAINT "job_member_created_by_id_user_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "job_member_job_user_idx" ON "job_member" USING btree ("job_id","user_id") WHERE user_id is not null;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "job_member_job_email_idx" ON "job_member" USING btree ("job_id","invited_email") WHERE invited_email is not null;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "job_member_user_org_idx" ON "job_member" USING btree ("user_id","organization_id");--> statement-breakpoint

ALTER TABLE "job" ADD COLUMN IF NOT EXISTS "department_id" text;--> statement-breakpoint
ALTER TABLE "job" ADD CONSTRAINT "job_department_id_department_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."department"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "job_department_id_idx" ON "job" USING btree ("department_id");--> statement-breakpoint

ALTER TABLE "org_settings" ADD COLUMN IF NOT EXISTS "job_visibility" text DEFAULT 'everyone' NOT NULL;--> statement-breakpoint

-- Promote the free-text department strings orgs already typed into top-level
-- department rows, one per distinct (org, name) ignoring case and whitespace,
-- then point each job at its row. The text column stays as the display string.
INSERT INTO "department" ("id", "organization_id", "name", "parent_id", "path")
SELECT gen_random_uuid()::text, d."organization_id", d."name", NULL, ''
FROM (
	SELECT DISTINCT ON (j."organization_id", lower(trim(j."department")))
		j."organization_id", trim(j."department") AS "name"
	FROM "job" j
	WHERE j."department" IS NOT NULL AND trim(j."department") <> ''
	ORDER BY j."organization_id", lower(trim(j."department")), j."created_at"
) d;--> statement-breakpoint
UPDATE "department" SET "path" = '/' || "id" || '/' WHERE "path" = '';--> statement-breakpoint
UPDATE "job" j
SET "department_id" = d."id"
FROM "department" d
WHERE d."organization_id" = j."organization_id"
	AND d."parent_id" IS NULL
	AND lower(d."name") = lower(trim(j."department"))
	AND j."department_id" IS NULL;
