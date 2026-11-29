import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  pgSchema,
  pgTable,
  primaryKey,
  type PgTableFn,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { scopedRegistration } from "./schema.ts";

const instant = (name: string) => timestamp(name, { withTimezone: true });
const timestamps = () => ({
  createdAt: instant("created_at").defaultNow().notNull(),
  updatedAt: instant("updated_at").defaultNow().notNull(),
});

export function householdTables(scope?: string) {
  const table: PgTableFn<string | undefined> = scope ? pgSchema(scope).table : pgTable;
  const device = scopedRegistration(scope);
  const user = table("household_user", {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    email: text("email").notNull().unique(),
    emailVerified: boolean("email_verified").default(false).notNull(),
    image: text("image"),
    admittedAt: instant("admitted_at"),
    ...timestamps(),
  });
  const userReference = () =>
    text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" });
  const account = table("household_auth_account", {
    id: text("id").primaryKey(),
    userId: userReference(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: instant("access_token_expires_at"),
    refreshTokenExpiresAt: instant("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    ...timestamps(),
  });
  const session = table(
    "household_session",
    {
      id: text("id").primaryKey(),
      userId: userReference(),
      token: text("token").notNull().unique(),
      expiresAt: instant("expires_at").notNull(),
      ipAddress: text("ip_address"),
      userAgent: text("user_agent"),
      ...timestamps(),
    },
    (t) => [index("household_session_user").on(t.userId)],
  );
  const verification = table("household_verification", {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull().unique(),
    value: text("value").notNull(),
    expiresAt: instant("expires_at").notNull(),
    ...timestamps(),
  });
  const passkey = table(
    "household_passkey",
    {
      id: text("id").primaryKey(),
      userId: userReference(),
      name: text("name"),
      publicKey: text("public_key").notNull(),
      credentialID: text("credential_id").notNull().unique(),
      counter: integer("counter").notNull(),
      deviceType: text("device_type").notNull(),
      backedUp: boolean("backed_up").notNull(),
      transports: text("transports"),
      aaguid: text("aaguid"),
      createdAt: instant("created_at").defaultNow().notNull(),
    },
    (t) => [index("household_passkey_user").on(t.userId)],
  );
  const period = table(
    "printer_ownership",
    {
      id: uuid("id").defaultRandom().primaryKey(),
      deviceId: uuid("device_id")
        .notNull()
        .references(() => device.deviceId),
      name: text("name").notNull(),
      closedAt: instant("closed_at"),
      firstMember: text("first_member").references(() => user.id),
    },
    (t) => [
      uniqueIndex("printer_current_period")
        .on(t.deviceId)
        .where(sql`${t.closedAt} IS NULL`),
    ],
  );
  const membership = table(
    "printer_member",
    {
      periodId: uuid("period_id")
        .notNull()
        .references(() => period.id),
      userId: userReference(),
    },
    (t) => [primaryKey({ columns: [t.periodId, t.userId] })],
  );
  const claim = table(
    "printer_claim",
    {
      id: uuid("id").primaryKey(),
      periodId: uuid("period_id")
        .notNull()
        .references(() => period.id),
      digest: text("digest").notNull(),
      expiresAt: instant("expires_at").notNull(),
      replacedAt: instant("replaced_at"),
      redeemedBy: text("redeemed_by").references(() => user.id),
      invitedBy: text("invited_by").references(() => user.id),
      pendingReceipt: text("pending_receipt"),
      requestId: uuid("request_id").notNull(),
    },
    (t) => [
      uniqueIndex("printer_claim_request").on(t.periodId, t.requestId),
      uniqueIndex("printer_current_claim")
        .on(t.periodId)
        .where(sql`${t.replacedAt} IS NULL AND ${t.invitedBy} IS NULL`),
    ],
  );
  const attempt = table("claim_signup_attempt", {
    cookieDigest: text("cookie_digest").primaryKey(),
    claimId: uuid("claim_id")
      .notNull()
      .references(() => claim.id),
    userId: uuid("user_id").defaultRandom().notNull().unique(),
    displayName: text("display_name").notNull(),
    expiresAt: instant("expires_at").notNull(),
  });
  return { user, account, session, verification, passkey, period, membership, claim, attempt };
}

export const { user, account, session, verification, passkey, period, membership, claim, attempt } =
  householdTables();
