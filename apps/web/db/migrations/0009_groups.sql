CREATE TABLE "group_invite" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"group_id" uuid NOT NULL,
	"secret_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "group_printer" (
	"group_id" uuid NOT NULL,
	"ownership_period_id" uuid NOT NULL,
	CONSTRAINT "group_printer_group_id_ownership_period_id_pk" PRIMARY KEY("group_id","ownership_period_id")
);
--> statement-breakpoint
CREATE TABLE "printer_group" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "group_invite" ADD CONSTRAINT "group_invite_group_id_printer_group_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."printer_group"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_printer" ADD CONSTRAINT "group_printer_group_id_printer_group_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."printer_group"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_printer" ADD CONSTRAINT "group_printer_ownership_period_id_printer_ownership_id_fk" FOREIGN KEY ("ownership_period_id") REFERENCES "public"."printer_ownership"("id") ON DELETE no action ON UPDATE no action;