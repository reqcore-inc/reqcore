-- Configurable pipeline stages.
--
-- `application.status` and `application_rule.action` stop being Postgres enums
-- and become keys into a per-organization `pipeline_stage` table, tied together
-- by composite foreign keys so an application can never sit in a stage that does
-- not exist for its organization.
--
-- Order matters: every existing organization is given the six stages it had as
-- enum values BEFORE the foreign keys are added, so the constraints validate
-- against real rows and the migration cannot strand an application.
CREATE TYPE "public"."pipeline_stage_category" AS ENUM('new', 'in_progress', 'hired', 'rejected');--> statement-breakpoint
CREATE TABLE "pipeline_stage" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"key" text NOT NULL,
	"name" text NOT NULL,
	"category" "pipeline_stage_category" DEFAULT 'in_progress' NOT NULL,
	"color" text DEFAULT 'gray' NOT NULL,
	"display_order" integer DEFAULT 0 NOT NULL,
	"is_system" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "pipeline_stage" ADD CONSTRAINT "pipeline_stage_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "pipeline_stage_org_key_idx" ON "pipeline_stage" USING btree ("organization_id","key");--> statement-breakpoint
CREATE INDEX "pipeline_stage_org_order_idx" ON "pipeline_stage" USING btree ("organization_id","display_order");--> statement-breakpoint
-- Backfill: the six former enum values, for every organization that exists.
-- Mirrors DEFAULT_PIPELINE_STAGES in shared/pipeline-stages.ts.
INSERT INTO "pipeline_stage" ("id", "organization_id", "key", "name", "category", "color", "display_order", "is_system")
SELECT
	gen_random_uuid()::text,
	o."id",
	s."key",
	s."name",
	s."category"::"public"."pipeline_stage_category",
	s."color",
	s."display_order",
	s."is_system"
FROM "organization" o
CROSS JOIN (VALUES
	('new',       'New',       'new',         'blue',   0, true),
	('screening', 'Screening', 'in_progress', 'violet', 1, false),
	('interview', 'Interview', 'in_progress', 'amber',  2, false),
	('offer',     'Offer',     'in_progress', 'teal',   3, false),
	('hired',     'Hired',     'hired',       'green',  4, true),
	('rejected',  'Rejected',  'rejected',    'gray',   5, true)
) AS s("key", "name", "category", "color", "display_order", "is_system")
ON CONFLICT ("organization_id", "key") DO NOTHING;--> statement-breakpoint
-- The enum default has to go before the type can change; it comes back as text.
ALTER TABLE "application" ALTER COLUMN "status" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "application" ALTER COLUMN "status" SET DATA TYPE text USING "status"::text;--> statement-breakpoint
ALTER TABLE "application" ALTER COLUMN "status" SET DEFAULT 'new';--> statement-breakpoint
ALTER TABLE "application_rule" ALTER COLUMN "action" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "application_rule" ALTER COLUMN "action" SET DATA TYPE text USING "action"::text;--> statement-breakpoint
ALTER TABLE "application_rule" ALTER COLUMN "action" SET DEFAULT 'rejected';--> statement-breakpoint
CREATE INDEX "application_org_status_idx" ON "application" USING btree ("organization_id","status");--> statement-breakpoint
ALTER TABLE "application" ADD CONSTRAINT "application_stage_fk" FOREIGN KEY ("organization_id","status") REFERENCES "public"."pipeline_stage"("organization_id","key") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "application_rule" ADD CONSTRAINT "application_rule_stage_fk" FOREIGN KEY ("organization_id","action") REFERENCES "public"."pipeline_stage"("organization_id","key") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
DROP TYPE "public"."application_status";--> statement-breakpoint
DROP TYPE "public"."rule_action";
