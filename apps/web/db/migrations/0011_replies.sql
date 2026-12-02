CREATE TABLE "message_reply" (
	"message_id" uuid NOT NULL,
	"author_user_id" text NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "message_reply_message_id_author_user_id_pk" PRIMARY KEY("message_id","author_user_id")
);
--> statement-breakpoint
ALTER TABLE "message" ADD COLUMN "reply_deadline" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "message" ADD COLUMN "reply_secret_hash" text;--> statement-breakpoint
ALTER TABLE "message" ADD COLUMN "digest_ownership_period_id" uuid;--> statement-breakpoint
ALTER TABLE "message" ADD COLUMN "replies_closed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "message" ADD COLUMN "digest_secret_hash" text;--> statement-breakpoint
ALTER TABLE "message" ADD COLUMN "shares_digest_of_message_id" uuid;--> statement-breakpoint
ALTER TABLE "message_reply" ADD CONSTRAINT "message_reply_message_id_message_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."message"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message_reply" ADD CONSTRAINT "message_reply_author_user_id_household_user_id_fk" FOREIGN KEY ("author_user_id") REFERENCES "public"."household_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message" ADD CONSTRAINT "message_digest_ownership_period_id_printer_ownership_id_fk" FOREIGN KEY ("digest_ownership_period_id") REFERENCES "public"."printer_ownership"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message" ADD CONSTRAINT "message_shares_digest_of_message_id_message_id_fk" FOREIGN KEY ("shares_digest_of_message_id") REFERENCES "public"."message"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "message_open_reply_window" ON "message" USING btree ("digest_ownership_period_id","reply_deadline") WHERE "message"."replies_closed_at" IS NULL AND "message"."reply_deadline" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "message_shared_digest" ON "message" USING btree ("shares_digest_of_message_id");--> statement-breakpoint
ALTER TABLE "message" ADD CONSTRAINT "message_reply_window" CHECK (("message"."reply_deadline" IS NULL) = ("message"."reply_secret_hash" IS NULL) AND ("message"."reply_deadline" IS NULL) = ("message"."digest_ownership_period_id" IS NULL));