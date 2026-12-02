CREATE TABLE "print_job" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"ownership_period_id" uuid NOT NULL,
	"escpos_bytes" "bytea",
	"state" text DEFAULT 'pending' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"lease_token_hash" text,
	"lease_expires_at" timestamp with time zone,
	"usb_accepted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "print_job_state" CHECK ("print_job"."state" IN ('pending', 'usb_accepted', 'canceled'))
);
--> statement-breakpoint
ALTER TABLE "print_job" ADD CONSTRAINT "print_job_ownership_period_id_printer_ownership_id_fk" FOREIGN KEY ("ownership_period_id") REFERENCES "public"."printer_ownership"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "print_job_delivery_order" ON "print_job" USING btree ("ownership_period_id","state","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "print_job_lease_token" ON "print_job" USING btree ("lease_token_hash");--> statement-breakpoint
ALTER TABLE "printer_claim" DROP COLUMN "pending_receipt";