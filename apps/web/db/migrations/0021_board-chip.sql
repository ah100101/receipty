ALTER TABLE "device_registration" ADD COLUMN "chip_id_hash" text;--> statement-breakpoint
CREATE INDEX "device_registration_chip" ON "device_registration" USING btree ("chip_id_hash");