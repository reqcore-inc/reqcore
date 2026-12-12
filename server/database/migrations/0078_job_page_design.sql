ALTER TABLE "job" ADD COLUMN "page_design" text DEFAULT 'classic' NOT NULL;--> statement-breakpoint
ALTER TABLE "job" ADD COLUMN "hero_asset_id" text;--> statement-breakpoint
ALTER TABLE "job" ADD COLUMN "hero_position" integer DEFAULT 50 NOT NULL;--> statement-breakpoint
ALTER TABLE "job" ADD CONSTRAINT "job_hero_asset_id_career_page_asset_id_fk" FOREIGN KEY ("hero_asset_id") REFERENCES "public"."career_page_asset"("id") ON DELETE set null ON UPDATE no action;