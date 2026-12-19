CREATE TABLE "firmware_release" (
	"version" text PRIMARY KEY NOT NULL,
	"build" integer NOT NULL,
	"bytes" integer NOT NULL,
	"sha256" text NOT NULL,
	"signature" text NOT NULL,
	"blob_pathname" text NOT NULL,
	"active" boolean DEFAULT false NOT NULL,
	"published_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "firmware_release_build_key" UNIQUE("build"),
	CONSTRAINT "firmware_release_blob_pathname_key" UNIQUE("blob_pathname"),
	CONSTRAINT "firmware_release_build_positive" CHECK ("firmware_release"."build" > 0),
	CONSTRAINT "firmware_release_bytes_range" CHECK ("firmware_release"."bytes" > 0 AND "firmware_release"."bytes" <= 3342336)
);
--> statement-breakpoint
ALTER TABLE "device_registration" ADD COLUMN "firmware_version" text;--> statement-breakpoint
ALTER TABLE "device_registration" ADD COLUMN "firmware_build" integer;--> statement-breakpoint
ALTER TABLE "device_registration" ADD COLUMN "last_failed_firmware_build" integer;--> statement-breakpoint
ALTER TABLE "device_registration" ADD COLUMN "target_firmware_version" text;--> statement-breakpoint
CREATE UNIQUE INDEX "firmware_release_single_active" ON "firmware_release" USING btree ("active") WHERE "firmware_release"."active" = true;--> statement-breakpoint
ALTER TABLE "device_registration" ADD CONSTRAINT "device_registration_target_firmware_version_firmware_release_version_fk" FOREIGN KEY ("target_firmware_version") REFERENCES "public"."firmware_release"("version") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device_registration" ADD CONSTRAINT "device_firmware_paired" CHECK (("device_registration"."firmware_version" IS NULL) = ("device_registration"."firmware_build" IS NULL));--> statement-breakpoint
ALTER TABLE "device_registration" ADD CONSTRAINT "device_firmware_build_positive" CHECK ("device_registration"."firmware_build" IS NULL OR "device_registration"."firmware_build" > 0);--> statement-breakpoint
ALTER TABLE "device_registration" ADD CONSTRAINT "device_failed_firmware_build_positive" CHECK ("device_registration"."last_failed_firmware_build" IS NULL OR "device_registration"."last_failed_firmware_build" > 0);