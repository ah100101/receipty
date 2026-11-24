CREATE TABLE IF NOT EXISTS "device_registration" (
	"device_id" uuid PRIMARY KEY NOT NULL,
	"grant_hash" text,
	"grant_expires_at" timestamp with time zone NOT NULL,
	"public_key" text,
	"challenge" text,
	"challenge_expires_at" timestamp with time zone,
	"session_hash" text,
	"session_expires_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "device_registration_grant_hash_key" UNIQUE("grant_hash"),
	CONSTRAINT "device_registration_public_key_key" UNIQUE("public_key"),
	CONSTRAINT "device_registration_session_hash_key" UNIQUE("session_hash")
);
