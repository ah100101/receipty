CREATE TABLE "agent_chat" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"ownership_period_id" uuid NOT NULL,
	"eve_session_id" text NOT NULL,
	"title" text NOT NULL,
	"last_active_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agent_chat_eve_session_id_unique" UNIQUE("eve_session_id")
);
--> statement-breakpoint
CREATE TABLE "agent_chat_turn" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"chat_id" uuid NOT NULL,
	"eve_session_id" text NOT NULL,
	"eve_turn_id" text NOT NULL,
	"person_text" text NOT NULL,
	"reply_markdown" text NOT NULL,
	"print_job_ids" uuid[] NOT NULL,
	"settled_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "agent_chat" ADD CONSTRAINT "agent_chat_user_id_household_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."household_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_chat" ADD CONSTRAINT "agent_chat_ownership_period_id_printer_ownership_id_fk" FOREIGN KEY ("ownership_period_id") REFERENCES "public"."printer_ownership"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_chat_turn" ADD CONSTRAINT "agent_chat_turn_chat_id_agent_chat_id_fk" FOREIGN KEY ("chat_id") REFERENCES "public"."agent_chat"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_chat_list" ON "agent_chat" USING btree ("user_id","ownership_period_id","last_active_at");--> statement-breakpoint
CREATE INDEX "agent_chat_last_active" ON "agent_chat" USING btree ("last_active_at");--> statement-breakpoint
CREATE UNIQUE INDEX "agent_chat_turn_eve_turn" ON "agent_chat_turn" USING btree ("eve_session_id","eve_turn_id");--> statement-breakpoint
CREATE INDEX "agent_chat_turn_order" ON "agent_chat_turn" USING btree ("chat_id","settled_at");