import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  customType,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type { PrintDocument } from "../lib/print/document.ts";

const instant = (name: string) => timestamp(name, { withTimezone: true });
const timestamps = () => ({
  createdAt: instant("created_at").defaultNow().notNull(),
  updatedAt: instant("updated_at").defaultNow().notNull(),
});
const bytea = customType<{ data: Buffer }>({ dataType: () => "bytea" });

export const deviceRegistration = pgTable("device_registration", {
  deviceId: uuid("device_id").primaryKey(),
  grantHash: text("grant_hash").unique("device_registration_grant_hash_key"),
  grantExpiresAt: instant("grant_expires_at").notNull(),
  publicKey: text("public_key").unique("device_registration_public_key_key"),
  challenge: text("challenge"),
  challengeExpiresAt: instant("challenge_expires_at"),
  sessionHash: text("session_hash").unique("device_registration_session_hash_key"),
  sessionExpiresAt: instant("session_expires_at"),
  revokedAt: instant("revoked_at"),
});

export const householdUser = pgTable("household_user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").default(false).notNull(),
  image: text("image"),
  admittedAt: instant("admitted_at"),
  ...timestamps(),
});

const householdUserReference = () =>
  text("user_id")
    .notNull()
    .references(() => householdUser.id, { onDelete: "cascade" });

export const householdAuthAccount = pgTable("household_auth_account", {
  id: text("id").primaryKey(),
  userId: householdUserReference(),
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

export const householdSession = pgTable(
  "household_session",
  {
    id: text("id").primaryKey(),
    userId: householdUserReference(),
    token: text("token").notNull().unique(),
    expiresAt: instant("expires_at").notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    ...timestamps(),
  },
  (table) => [index("household_session_user").on(table.userId)],
);

export const householdVerification = pgTable("household_verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull().unique(),
  value: text("value").notNull(),
  expiresAt: instant("expires_at").notNull(),
  ...timestamps(),
});

export const householdPasskey = pgTable(
  "household_passkey",
  {
    id: text("id").primaryKey(),
    userId: householdUserReference(),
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
  (table) => [index("household_passkey_user").on(table.userId)],
);

/** Better Auth's Drizzle adapter finds its tables by these model names. */
export const betterAuthTables = {
  user: householdUser,
  account: householdAuthAccount,
  session: householdSession,
  verification: householdVerification,
  passkey: householdPasskey,
};

/** One household's stretch of owning a printer. A board has many over time and at most one open. */
export const printerOwnership = pgTable(
  "printer_ownership",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    deviceId: uuid("device_id")
      .notNull()
      .references(() => deviceRegistration.deviceId),
    name: text("name").notNull(),
    closedAt: instant("closed_at"),
    firstMember: text("first_member").references(() => householdUser.id),
  },
  (table) => [
    uniqueIndex("printer_current_period")
      .on(table.deviceId)
      .where(sql`${table.closedAt} IS NULL`),
  ],
);

export const printerMember = pgTable(
  "printer_member",
  {
    periodId: uuid("period_id")
      .notNull()
      .references(() => printerOwnership.id),
    userId: householdUserReference(),
  },
  (table) => [primaryKey({ columns: [table.periodId, table.userId] })],
);

/** One person's permission for a script to print on one printer. The token itself is never stored. */
export const printerGrant = pgTable(
  "printer_grant",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownershipPeriodId: uuid("ownership_period_id")
      .notNull()
      .references(() => printerOwnership.id),
    userId: householdUserReference(),
    displayLabel: text("display_label").notNull(),
    scriptTokenHash: text("script_token_hash").notNull().unique(),
    createdAt: instant("created_at").defaultNow().notNull(),
    revokedAt: instant("revoked_at"),
  },
  (table) => [index("printer_grant_owner").on(table.userId, table.ownershipPeriodId)],
);

/** One slip for one printer: the queue entry and the delivery record. */
export const printJob = pgTable(
  "print_job",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownershipPeriodId: uuid("ownership_period_id")
      .notNull()
      .references(() => printerOwnership.id),
    // Exact bytes for the printer. Cleared once USB accepts them.
    escposBytes: bytea("escpos_bytes"),
    state: text("state", { enum: ["pending", "usb_accepted", "canceled"] })
      .default("pending")
      .notNull(),
    expiresAt: instant("expires_at").notNull(),
    leaseTokenHash: text("lease_token_hash"),
    leaseExpiresAt: instant("lease_expires_at"),
    usbAcceptedAt: instant("usb_accepted_at"),
    createdAt: instant("created_at").defaultNow().notNull(),
    // Null for slips the service issues itself, such as claim slips.
    submittedByUserId: text("submitted_by_user_id").references(() => householdUser.id, { onDelete: "set null" }),
    printerGrantId: uuid("printer_grant_id").references(() => printerGrant.id, { onDelete: "set null" }),
    // Chosen by the client so a retried request returns the first job.
    idempotencyKey: text("idempotency_key"),
    // Null for claim and invitation slips, which never appear in job history.
    document: jsonb("document").$type<PrintDocument>(),
  },
  (table) => [
    index("print_job_delivery_order").on(table.ownershipPeriodId, table.state, table.createdAt),
    uniqueIndex("print_job_lease_token").on(table.leaseTokenHash),
    uniqueIndex("print_job_idempotency").on(table.printerGrantId, table.idempotencyKey),
    check("print_job_state", sql`${table.state} IN ('pending', 'usb_accepted', 'canceled')`),
  ],
);

export const printerClaim = pgTable(
  "printer_claim",
  {
    id: uuid("id").primaryKey(),
    periodId: uuid("period_id")
      .notNull()
      .references(() => printerOwnership.id),
    digest: text("digest").notNull(),
    expiresAt: instant("expires_at").notNull(),
    replacedAt: instant("replaced_at"),
    redeemedBy: text("redeemed_by").references(() => householdUser.id),
    invitedBy: text("invited_by").references(() => householdUser.id),
    requestId: uuid("request_id").notNull(),
    // The slip that carries this claim's QR code.
    printJobId: uuid("print_job_id").references(() => printJob.id),
  },
  (table) => [
    uniqueIndex("printer_claim_request").on(table.periodId, table.requestId),
    uniqueIndex("printer_current_claim")
      .on(table.periodId)
      .where(sql`${table.replacedAt} IS NULL AND ${table.invitedBy} IS NULL`),
  ],
);

export const claimSignupAttempt = pgTable("claim_signup_attempt", {
  cookieDigest: text("cookie_digest").primaryKey(),
  claimId: uuid("claim_id")
    .notNull()
    .references(() => printerClaim.id),
  userId: uuid("user_id").defaultRandom().notNull().unique(),
  displayName: text("display_name").notNull(),
  expiresAt: instant("expires_at").notNull(),
});
