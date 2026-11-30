ALTER TABLE "media" ADD COLUMN "clip_of_media_id" uuid;--> statement-breakpoint
ALTER TABLE "media" ADD CONSTRAINT "media_clip_of_media_id_media_id_fk" FOREIGN KEY ("clip_of_media_id") REFERENCES "public"."media"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "media_owner" ON "media" USING btree ("owner_user_id","created_at");--> statement-breakpoint
ALTER TABLE "media" ADD CONSTRAINT "media_clip_of_a_photo" CHECK (("media"."kind" = 'clip') = ("media"."clip_of_media_id" IS NOT NULL));