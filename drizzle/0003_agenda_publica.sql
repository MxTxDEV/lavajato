ALTER TABLE "companies" ADD COLUMN "public_booking_enabled" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "schedule_blocks" ADD COLUMN "kind" text DEFAULT 'other' NOT NULL;
--> statement-breakpoint
ALTER TABLE "schedule_blocks" ADD CONSTRAINT "schedule_blocks_kind_chk" CHECK ("kind" in ('holiday','day_off','commitment','other'));
--> statement-breakpoint
CREATE TABLE "public_booking_requests" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "company_id" uuid NOT NULL REFERENCES "companies"("id") ON DELETE cascade,
  "service_id" uuid NOT NULL REFERENCES "services"("id") ON DELETE cascade,
  "name" text NOT NULL,
  "phone" text NOT NULL,
  "starts_at" timestamp with time zone NOT NULL,
  "handled" boolean DEFAULT false NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "public_booking_company_created_idx" ON "public_booking_requests" ("company_id", "created_at");
--> statement-breakpoint
CREATE UNIQUE INDEX "public_booking_dedupe_idx" ON "public_booking_requests" ("company_id", "service_id", "phone", "starts_at");
