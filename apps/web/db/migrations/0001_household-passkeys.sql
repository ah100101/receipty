CREATE TABLE "household_auth_account" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp with time zone,
	"refresh_token_expires_at" timestamp with time zone,
	"scope" text,
	"password" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "claim_signup_attempt" (
	"cookie_digest" text PRIMARY KEY NOT NULL,
	"claim_id" uuid NOT NULL,
	"user_id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"display_name" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "claim_signup_attempt_user_id_unique" UNIQUE("user_id")
);
--> statement-breakpoint
CREATE TABLE "printer_claim" (
	"id" uuid PRIMARY KEY NOT NULL,
	"period_id" uuid NOT NULL,
	"digest" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"replaced_at" timestamp with time zone,
	"redeemed_by" text,
	"pending_receipt" text,
	"request_id" uuid NOT NULL
);
--> statement-breakpoint
CREATE TABLE "printer_member" (
	"period_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	CONSTRAINT "printer_member_period_id_user_id_pk" PRIMARY KEY("period_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "household_passkey" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"name" text,
	"public_key" text NOT NULL,
	"credential_id" text NOT NULL,
	"counter" integer NOT NULL,
	"device_type" text NOT NULL,
	"backed_up" boolean NOT NULL,
	"transports" text,
	"aaguid" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "household_passkey_credential_id_unique" UNIQUE("credential_id")
);
--> statement-breakpoint
CREATE TABLE "printer_ownership" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"device_id" uuid NOT NULL,
	"name" text NOT NULL,
	"closed_at" timestamp with time zone,
	"first_member" text
);
--> statement-breakpoint
CREATE TABLE "household_session" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"token" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "household_session_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "household_user" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"admitted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "household_user_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "household_verification" (
	"id" text PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "household_verification_identifier_unique" UNIQUE("identifier")
);
--> statement-breakpoint
ALTER TABLE "household_auth_account" ADD CONSTRAINT "household_auth_account_user_id_household_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "household_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claim_signup_attempt" ADD CONSTRAINT "claim_signup_attempt_claim_id_printer_claim_id_fk" FOREIGN KEY ("claim_id") REFERENCES "printer_claim"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "printer_claim" ADD CONSTRAINT "printer_claim_period_id_printer_ownership_id_fk" FOREIGN KEY ("period_id") REFERENCES "printer_ownership"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "printer_claim" ADD CONSTRAINT "printer_claim_redeemed_by_household_user_id_fk" FOREIGN KEY ("redeemed_by") REFERENCES "household_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "printer_member" ADD CONSTRAINT "printer_member_period_id_printer_ownership_id_fk" FOREIGN KEY ("period_id") REFERENCES "printer_ownership"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "printer_member" ADD CONSTRAINT "printer_member_user_id_household_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "household_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "household_passkey" ADD CONSTRAINT "household_passkey_user_id_household_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "household_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "printer_ownership" ADD CONSTRAINT "printer_ownership_device_id_device_registration_device_id_fk" FOREIGN KEY ("device_id") REFERENCES "device_registration"("device_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "printer_ownership" ADD CONSTRAINT "printer_ownership_first_member_household_user_id_fk" FOREIGN KEY ("first_member") REFERENCES "household_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "household_session" ADD CONSTRAINT "household_session_user_id_household_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "household_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "printer_claim_request" ON "printer_claim" USING btree ("period_id","request_id");--> statement-breakpoint
CREATE UNIQUE INDEX "printer_current_claim" ON "printer_claim" USING btree ("period_id") WHERE "printer_claim"."replaced_at" IS NULL;--> statement-breakpoint
CREATE INDEX "household_passkey_user" ON "household_passkey" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "printer_current_period" ON "printer_ownership" USING btree ("device_id") WHERE "printer_ownership"."closed_at" IS NULL;--> statement-breakpoint
CREATE INDEX "household_session_user" ON "household_session" USING btree ("user_id");