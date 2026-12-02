CREATE TABLE "todo_list" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"owner_user_id" text,
	"ownership_period_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "todo_list_one_owner" CHECK (("todo_list"."owner_user_id" IS NULL) <> ("todo_list"."ownership_period_id" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "todo_task" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"list_id" uuid NOT NULL,
	"text" text NOT NULL,
	"tag" text DEFAULT '' NOT NULL,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "todo_list" ADD CONSTRAINT "todo_list_owner_user_id_household_user_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."household_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "todo_list" ADD CONSTRAINT "todo_list_ownership_period_id_printer_ownership_id_fk" FOREIGN KEY ("ownership_period_id") REFERENCES "public"."printer_ownership"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "todo_task" ADD CONSTRAINT "todo_task_list_id_todo_list_id_fk" FOREIGN KEY ("list_id") REFERENCES "public"."todo_list"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "todo_list_owner" ON "todo_list" USING btree ("owner_user_id");--> statement-breakpoint
CREATE INDEX "todo_list_printer" ON "todo_list" USING btree ("ownership_period_id");--> statement-breakpoint
CREATE INDEX "todo_task_list" ON "todo_task" USING btree ("list_id","created_at");