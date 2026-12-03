CREATE INDEX "group_printer_printer" ON "group_printer" USING btree ("ownership_period_id");--> statement-breakpoint
CREATE INDEX "keepsake_shot_photo" ON "keepsake_shot" USING btree ("photo_media_id");--> statement-breakpoint
CREATE INDEX "keepsake_shot_clip" ON "keepsake_shot" USING btree ("clip_media_id");--> statement-breakpoint
CREATE INDEX "message_photo" ON "message" USING btree ("photo_media_id");--> statement-breakpoint
CREATE INDEX "print_job_printer_history" ON "print_job" USING btree ("ownership_period_id","created_at");--> statement-breakpoint
CREATE INDEX "printer_group_image" ON "printer_group" USING btree ("image_media_id");--> statement-breakpoint
CREATE INDEX "printer_member_user" ON "printer_member" USING btree ("user_id");