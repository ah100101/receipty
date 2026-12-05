CREATE TABLE "note" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" text NOT NULL,
	"body" text DEFAULT '' NOT NULL,
	"owner_user_id" text,
	"ownership_period_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "note_one_owner" CHECK (("note"."owner_user_id" IS NULL) <> ("note"."ownership_period_id" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "note" ADD CONSTRAINT "note_owner_user_id_household_user_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."household_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "note" ADD CONSTRAINT "note_ownership_period_id_printer_ownership_id_fk" FOREIGN KEY ("ownership_period_id") REFERENCES "public"."printer_ownership"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "note_owner" ON "note" USING btree ("owner_user_id","updated_at");--> statement-breakpoint
CREATE INDEX "note_printer" ON "note" USING btree ("ownership_period_id","updated_at");