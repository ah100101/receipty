CREATE TABLE "agent_thread" (
	"user_id" text NOT NULL,
	"ownership_period_id" uuid NOT NULL,
	"eve_session_id" text NOT NULL,
	CONSTRAINT "agent_thread_user_id_ownership_period_id_pk" PRIMARY KEY("user_id","ownership_period_id"),
	CONSTRAINT "agent_thread_eve_session_id_unique" UNIQUE("eve_session_id")
);
--> statement-breakpoint
CREATE TABLE "ai_usage_event" (
	"event_idempotency_key" text PRIMARY KEY NOT NULL,
	"ownership_period_id" uuid NOT NULL,
	"cost_usd" numeric(12, 6) NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "agent_thread" ADD CONSTRAINT "agent_thread_user_id_household_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."household_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_thread" ADD CONSTRAINT "agent_thread_ownership_period_id_printer_ownership_id_fk" FOREIGN KEY ("ownership_period_id") REFERENCES "public"."printer_ownership"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_usage_event" ADD CONSTRAINT "ai_usage_event_ownership_period_id_printer_ownership_id_fk" FOREIGN KEY ("ownership_period_id") REFERENCES "public"."printer_ownership"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_usage_event_printer_month" ON "ai_usage_event" USING btree ("ownership_period_id","recorded_at");--> statement-breakpoint
CREATE UNIQUE INDEX "print_job_member_idempotency" ON "print_job" USING btree ("submitted_by_user_id","idempotency_key") WHERE "print_job"."printer_grant_id" IS NULL;