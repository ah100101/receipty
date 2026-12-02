CREATE TABLE "keepsake" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_user_id" text NOT NULL,
	"ownership_period_id" uuid NOT NULL,
	"message_id" uuid,
	"secret_hash" text,
	"tone" text,
	"notice" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"guest_access_until" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "keepsake_shot" (
	"keepsake_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"photo_media_id" uuid NOT NULL,
	"clip_media_id" uuid,
	"caption" text,
	CONSTRAINT "keepsake_shot_keepsake_id_position_pk" PRIMARY KEY("keepsake_id","position")
);
--> statement-breakpoint
ALTER TABLE "print_job" ADD COLUMN "keepsake_id" uuid;--> statement-breakpoint
ALTER TABLE "keepsake" ADD CONSTRAINT "keepsake_owner_user_id_household_user_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."household_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "keepsake" ADD CONSTRAINT "keepsake_ownership_period_id_printer_ownership_id_fk" FOREIGN KEY ("ownership_period_id") REFERENCES "public"."printer_ownership"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "keepsake" ADD CONSTRAINT "keepsake_message_id_message_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."message"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "keepsake_shot" ADD CONSTRAINT "keepsake_shot_keepsake_id_keepsake_id_fk" FOREIGN KEY ("keepsake_id") REFERENCES "public"."keepsake"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "keepsake_shot" ADD CONSTRAINT "keepsake_shot_photo_media_id_media_id_fk" FOREIGN KEY ("photo_media_id") REFERENCES "public"."media"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "keepsake_shot" ADD CONSTRAINT "keepsake_shot_clip_media_id_media_id_fk" FOREIGN KEY ("clip_media_id") REFERENCES "public"."media"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "keepsake_message" ON "keepsake" USING btree ("message_id");--> statement-breakpoint
ALTER TABLE "print_job" ADD CONSTRAINT "print_job_keepsake_id_keepsake_id_fk" FOREIGN KEY ("keepsake_id") REFERENCES "public"."keepsake"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "print_job_keepsake" ON "print_job" USING btree ("keepsake_id");