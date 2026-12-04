DROP INDEX "message_group_feed";--> statement-breakpoint
DROP INDEX "message_open_reply_window";--> statement-breakpoint
DROP INDEX "print_job_member_idempotency";--> statement-breakpoint
ALTER TABLE "message" ADD COLUMN "digest_settled_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "claim_signup_attempt_expires" ON "claim_signup_attempt" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "household_user_unadmitted" ON "household_user" USING btree ("created_at") WHERE "household_user"."admitted_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "media_clip_of" ON "media" USING btree ("clip_of_media_id") WHERE "media"."clip_of_media_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "message_sender" ON "message" USING btree ("sender_user_id");--> statement-breakpoint
CREATE INDEX "message_group_feed" ON "message" USING btree ("group_id","created_at","id");--> statement-breakpoint
CREATE INDEX "message_open_reply_window" ON "message" USING btree ("digest_ownership_period_id","reply_deadline") WHERE "message"."digest_settled_at" IS NULL AND "message"."reply_deadline" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "print_job_member_idempotency" ON "print_job" USING btree ("ownership_period_id","submitted_by_user_id","idempotency_key") WHERE "print_job"."printer_grant_id" IS NULL;