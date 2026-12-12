ALTER TABLE "job" ADD COLUMN "has_custom_pipeline" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "pipeline_stage" ADD COLUMN "job_id" text;--> statement-breakpoint
ALTER TABLE "pipeline_stage" ADD CONSTRAINT "pipeline_stage_job_id_job_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."job"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pipeline_stage_org_job_idx" ON "pipeline_stage" USING btree ("organization_id","job_id");