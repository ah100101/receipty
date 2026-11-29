CREATE TABLE "printer_grant" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"ownership_period_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"display_label" text NOT NULL,
	"script_token_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "printer_grant_script_token_hash_unique" UNIQUE("script_token_hash")
);
--> statement-breakpoint
ALTER TABLE "print_job" ADD COLUMN "submitted_by_user_id" text;--> statement-breakpoint
ALTER TABLE "print_job" ADD COLUMN "printer_grant_id" uuid;--> statement-breakpoint
ALTER TABLE "print_job" ADD COLUMN "idempotency_key" text;--> statement-breakpoint
ALTER TABLE "print_job" ADD COLUMN "document" jsonb;--> statement-breakpoint
ALTER TABLE "printer_grant" ADD CONSTRAINT "printer_grant_ownership_period_id_printer_ownership_id_fk" FOREIGN KEY ("ownership_period_id") REFERENCES "public"."printer_ownership"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "printer_grant" ADD CONSTRAINT "printer_grant_user_id_household_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."household_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "printer_grant_owner" ON "printer_grant" USING btree ("user_id","ownership_period_id");--> statement-breakpoint
ALTER TABLE "print_job" ADD CONSTRAINT "print_job_submitted_by_user_id_household_user_id_fk" FOREIGN KEY ("submitted_by_user_id") REFERENCES "public"."household_user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "print_job" ADD CONSTRAINT "print_job_printer_grant_id_printer_grant_id_fk" FOREIGN KEY ("printer_grant_id") REFERENCES "public"."printer_grant"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "print_job_idempotency" ON "print_job" USING btree ("printer_grant_id","idempotency_key");