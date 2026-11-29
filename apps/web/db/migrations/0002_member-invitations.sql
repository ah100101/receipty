DROP INDEX "printer_current_claim";--> statement-breakpoint
ALTER TABLE "printer_claim" ADD COLUMN "invited_by" text;--> statement-breakpoint
ALTER TABLE "printer_claim" ADD CONSTRAINT "printer_claim_invited_by_household_user_id_fk" FOREIGN KEY ("invited_by") REFERENCES "household_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "printer_current_claim" ON "printer_claim" USING btree ("period_id") WHERE "printer_claim"."replaced_at" IS NULL AND "printer_claim"."invited_by" IS NULL;
