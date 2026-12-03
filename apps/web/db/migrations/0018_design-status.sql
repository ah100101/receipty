ALTER TABLE "device_registration" ADD COLUMN "last_seen_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "group_printer" ADD COLUMN "joined_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "printer_ownership" ADD COLUMN "welcome_queued_at" timestamp with time zone;