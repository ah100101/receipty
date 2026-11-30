CREATE TABLE "message" (
	"id" uuid PRIMARY KEY NOT NULL,
	"group_id" uuid NOT NULL,
	"sender_user_id" text NOT NULL,
	"audience" text NOT NULL,
	"addressed_to_user_id" text,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "message_audience" CHECK ("message"."audience" IN ('everyone', 'printers', 'person') AND ("message"."audience" = 'person') = ("message"."addressed_to_user_id" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "print_job" ADD COLUMN "message_id" uuid;--> statement-breakpoint
ALTER TABLE "message" ADD CONSTRAINT "message_group_id_printer_group_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."printer_group"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message" ADD CONSTRAINT "message_sender_user_id_household_user_id_fk" FOREIGN KEY ("sender_user_id") REFERENCES "public"."household_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message" ADD CONSTRAINT "message_addressed_to_user_id_household_user_id_fk" FOREIGN KEY ("addressed_to_user_id") REFERENCES "public"."household_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "message_group_feed" ON "message" USING btree ("group_id","created_at");--> statement-breakpoint
ALTER TABLE "print_job" ADD CONSTRAINT "print_job_message_id_message_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."message"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "print_job_message" ON "print_job" USING btree ("message_id");