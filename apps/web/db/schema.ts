import { pgSchema, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

const columns = () => ({
  deviceId: uuid("device_id").primaryKey(),
  grantHash: text("grant_hash").unique("device_registration_grant_hash_key"),
  grantExpiresAt: timestamp("grant_expires_at", { withTimezone: true }).notNull(),
  publicKey: text("public_key").unique("device_registration_public_key_key"),
  challenge: text("challenge"),
  challengeExpiresAt: timestamp("challenge_expires_at", { withTimezone: true }),
  sessionHash: text("session_hash").unique("device_registration_session_hash_key"),
  sessionExpiresAt: timestamp("session_expires_at", { withTimezone: true }),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
});

export const deviceRegistration = pgTable("device_registration", columns());

export function scopedRegistration(schema: string | undefined) {
  return schema ? pgSchema(schema).table("device_registration", columns()) : deviceRegistration;
}
