ALTER TABLE "printer_ownership" ADD COLUMN "icon" text DEFAULT 'pip' NOT NULL;--> statement-breakpoint
ALTER TABLE "printer_ownership" ADD COLUMN "color" text DEFAULT 'blue' NOT NULL;--> statement-breakpoint
ALTER TABLE "printer_ownership" ADD COLUMN "voice" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "printer_ownership" ADD COLUMN "quiet_start" time;--> statement-breakpoint
ALTER TABLE "printer_ownership" ADD COLUMN "quiet_end" time;--> statement-breakpoint
ALTER TABLE "printer_ownership" ADD COLUMN "time_zone" text;--> statement-breakpoint
ALTER TABLE "printer_ownership" ADD CONSTRAINT "printer_quiet_hours_complete" CHECK (("printer_ownership"."quiet_start" IS NULL) = ("printer_ownership"."quiet_end" IS NULL) AND ("printer_ownership"."quiet_start" IS NULL) = ("printer_ownership"."time_zone" IS NULL));--> statement-breakpoint
ALTER TABLE "printer_ownership" ADD CONSTRAINT "printer_quiet_hours_not_empty" CHECK ("printer_ownership"."quiet_start" <> "printer_ownership"."quiet_end");