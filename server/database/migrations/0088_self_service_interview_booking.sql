CREATE TYPE "public"."interview_booking_request_status" AS ENUM('open', 'booked', 'declined', 'cancelled', 'expired');--> statement-breakpoint
CREATE TABLE "interview_booking_request" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"application_id" text NOT NULL,
	"created_by_id" text NOT NULL,
	"title" text NOT NULL,
	"type" "interview_type" DEFAULT 'video' NOT NULL,
	"duration" integer DEFAULT 60 NOT NULL,
	"location" text,
	"notes" text,
	"personal_note" text,
	"interviewers" jsonb,
	"timezone" text DEFAULT 'UTC' NOT NULL,
	"slots" jsonb NOT NULL,
	"exclude_busy" boolean DEFAULT false NOT NULL,
	"calendar_sync" boolean DEFAULT true NOT NULL,
	"status" "interview_booking_request_status" DEFAULT 'open' NOT NULL,
	"expires_at" timestamp NOT NULL,
	"sent_at" timestamp,
	"interview_id" text,
	"booked_slot" timestamp,
	"booked_at" timestamp,
	"declined_at" timestamp,
	"candidate_note" text,
	"cancelled_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "candidate_message" ADD COLUMN "booking_request_id" text;--> statement-breakpoint
ALTER TABLE "interview" ADD COLUMN "booked_by_candidate_at" timestamp;--> statement-breakpoint
ALTER TABLE "interview_booking_request" ADD CONSTRAINT "interview_booking_request_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interview_booking_request" ADD CONSTRAINT "interview_booking_request_application_id_application_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."application"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interview_booking_request" ADD CONSTRAINT "interview_booking_request_created_by_id_user_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interview_booking_request" ADD CONSTRAINT "interview_booking_request_interview_id_interview_id_fk" FOREIGN KEY ("interview_id") REFERENCES "public"."interview"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "interview_booking_request_organization_id_idx" ON "interview_booking_request" USING btree ("organization_id","status");--> statement-breakpoint
CREATE INDEX "interview_booking_request_application_id_idx" ON "interview_booking_request" USING btree ("application_id");--> statement-breakpoint
CREATE INDEX "interview_booking_request_created_by_id_idx" ON "interview_booking_request" USING btree ("created_by_id");--> statement-breakpoint
CREATE INDEX "interview_booking_request_interview_id_idx" ON "interview_booking_request" USING btree ("interview_id");--> statement-breakpoint
ALTER TABLE "candidate_message" ADD CONSTRAINT "candidate_message_booking_request_id_interview_booking_request_id_fk" FOREIGN KEY ("booking_request_id") REFERENCES "public"."interview_booking_request"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "candidate_message_booking_request_id_idx" ON "candidate_message" USING btree ("booking_request_id","created_at");