CREATE TABLE "career_page_asset" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"storage_key" text NOT NULL,
	"mime_type" text NOT NULL,
	"width" integer,
	"height" integer,
	"size_bytes" integer NOT NULL,
	"file_name" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "career_page" ADD COLUMN "theme" jsonb;--> statement-breakpoint
ALTER TABLE "career_page" ADD COLUMN "sections" jsonb;--> statement-breakpoint
ALTER TABLE "career_page" ADD COLUMN "draft" jsonb;--> statement-breakpoint
ALTER TABLE "career_page" ADD COLUMN "published_at" timestamp;--> statement-breakpoint
ALTER TABLE "career_page_asset" ADD CONSTRAINT "career_page_asset_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "career_page_asset_org_idx" ON "career_page_asset" USING btree ("organization_id","created_at");