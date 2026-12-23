import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  customType,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  time,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";
import { defaultPrinterVoice, printerColors, printerIcons } from "@receipty/shared/printer-identity";
import type { PrintDocument } from "@receipty/shared/print-document";

const instant = (name: string) => timestamp(name, { withTimezone: true });
const timestamps = () => ({
  createdAt: instant("created_at").defaultNow().notNull(),
  updatedAt: instant("updated_at").defaultNow().notNull(),
});
const bytea = customType<{ data: Buffer }>({ dataType: () => "bytea" });

/** Signed ESP32-S3 firmware releases published to private Vercel Blob for over-the-air updates. */
export const firmwareRelease = pgTable(
  "firmware_release",
  {
    version: text("version").primaryKey(),
    build: integer("build").notNull().unique("firmware_release_build_key"),
    bytes: integer("bytes").notNull(),
    sha256: text("sha256").notNull(),
    signature: text("signature").notNull(),
    blobPathname: text("blob_pathname").notNull().unique("firmware_release_blob_pathname_key"),
    active: boolean("active").default(false).notNull(),
    publishedAt: instant("published_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("firmware_release_single_active").on(table.active).where(sql`${table.active} = true`),
    check("firmware_release_build_positive", sql`${table.build} > 0`),
    check("firmware_release_bytes_range", sql`${table.bytes} > 0 AND ${table.bytes} <= 3342336`),
  ],
);

export const deviceRegistration = pgTable(
  "device_registration",
  {
    deviceId: uuid("device_id").primaryKey(),
    grantHash: text("grant_hash").unique("device_registration_grant_hash_key"),
    grantExpiresAt: instant("grant_expires_at").notNull(),
    publicKey: text("public_key").unique("device_registration_public_key_key"),
    challenge: text("challenge"),
    challengeExpiresAt: instant("challenge_expires_at"),
    sessionHash: text("session_hash").unique("device_registration_session_hash_key"),
    sessionExpiresAt: instant("session_expires_at"),
    revokedAt: instant("revoked_at"),
    // When the board last asked for paper, written at most once a minute. Three minutes without one reads as offline.
    lastSeenAt: instant("last_seen_at"),
    // A hash of the board's chip ID, from the installer. Each install is a new registration, so a board that
    // comes online retires its earlier ones. Empty for boards installed before chip IDs were recorded.
    chipIdHash: text("chip_id_hash"),
    // Confirmed firmware reported by v0.6+ boards on /api/device/session. Null for v0.5 boards without OTA.
    firmwareVersion: text("firmware_version"),
    firmwareBuild: integer("firmware_build"),
    lastFailedFirmwareBuild: integer("last_failed_firmware_build"),
    targetFirmwareVersion: text("target_firmware_version").references(() => firmwareRelease.version, {
      onDelete: "set null",
    }),
  },
  (table) => [
    index("device_registration_chip").on(table.chipIdHash),
    check("device_firmware_paired", sql`(${table.firmwareVersion} IS NULL) = (${table.firmwareBuild} IS NULL)`),
    check("device_firmware_build_positive", sql`${table.firmwareBuild} IS NULL OR ${table.firmwareBuild} > 0`),
    check(
      "device_failed_firmware_build_positive",
      sql`${table.lastFailedFirmwareBuild} IS NULL OR ${table.lastFailedFirmwareBuild} > 0`,
    ),
  ],
);

export const householdUser = pgTable(
  "household_user",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    email: text("email").notNull().unique(),
    emailVerified: boolean("email_verified").default(false).notNull(),
    // The person's profile photo: the ID of their `profile` media. Only the save-profile action writes it.
    image: text("image"),
    admittedAt: instant("admitted_at"),
    ...timestamps(),
  },
  (table) => [
    index("household_user_unadmitted")
      .on(table.createdAt)
      .where(sql`${table.admittedAt} IS NULL`),
  ],
);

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

// The tables below belong to Better Auth's MCP plugin, which signs an agent in over OAuth.
// Its adapter reads and writes every column by these property names, so they follow its schema.

/** The key pairs that sign MCP access tokens. Private keys are stored encrypted with the auth secret. */
export const authSigningKey = pgTable("auth_signing_key", {
  id: text("id").primaryKey(),
  publicKey: text("public_key").notNull(),
  privateKey: text("private_key").notNull(),
  createdAt: instant("created_at").notNull(),
  expiresAt: instant("expires_at"),
  alg: text("alg"),
  crv: text("crv"),
});

/** An MCP client such as an agent app. Its name, links and redirect addresses are its own claims. */
export const oauthClient = pgTable("oauth_client", {
  id: text("id").primaryKey(),
  clientId: text("client_id").notNull().unique(),
  clientSecret: text("client_secret"),
  clientDiscoveryId: text("client_discovery_id"),
  disabled: boolean("disabled").default(false),
  skipConsent: boolean("skip_consent"),
  enableEndSession: boolean("enable_end_session"),
  subjectType: text("subject_type"),
  scopes: text("scopes").array(),
  clientCredentialsScopes: text("client_credentials_scopes").array(),
  userId: text("user_id").references(() => householdUser.id, { onDelete: "cascade" }),
  createdAt: instant("created_at"),
  updatedAt: instant("updated_at"),
  name: text("name"),
  uri: text("uri"),
  icon: text("icon"),
  contacts: text("contacts").array(),
  tos: text("tos"),
  policy: text("policy"),
  softwareId: text("software_id"),
  softwareVersion: text("software_version"),
  softwareStatement: text("software_statement"),
  redirectUris: text("redirect_uris").array().notNull(),
  postLogoutRedirectUris: text("post_logout_redirect_uris").array(),
  backchannelLogoutUri: text("backchannel_logout_uri"),
  backchannelLogoutSessionRequired: boolean("backchannel_logout_session_required"),
  tokenEndpointAuthMethod: text("token_endpoint_auth_method"),
  applicationType: text("application_type"),
  jwks: text("jwks"),
  jwksUri: text("jwks_uri"),
  grantTypes: text("grant_types").array(),
  responseTypes: text("response_types").array(),
  requirePKCE: boolean("require_pkce"),
  dpopBoundAccessTokens: boolean("dpop_bound_access_tokens").default(false),
  referenceId: text("reference_id"),
  metadata: jsonb("metadata"),
});

/** An API that tokens can be issued for. Receipty has one: its MCP endpoint. */
export const oauthResource = pgTable("oauth_resource", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull().unique(),
  name: text("name").notNull(),
  accessTokenTtl: integer("access_token_ttl"),
  refreshTokenTtl: integer("refresh_token_ttl"),
  signingAlgorithm: text("signing_algorithm"),
  signingKeyId: text("signing_key_id"),
  allowedScopes: text("allowed_scopes").array(),
  customClaims: jsonb("custom_claims"),
  dpopBoundAccessTokensRequired: boolean("dpop_bound_access_tokens_required").default(false),
  disabled: boolean("disabled").default(false),
  createdAt: instant("created_at"),
  updatedAt: instant("updated_at"),
  policyVersion: integer("policy_version").default(1),
  metadata: jsonb("metadata"),
});

const oauthClientReference = () =>
  text("client_id")
    .notNull()
    .references(() => oauthClient.clientId, { onDelete: "cascade" });

export const oauthClientResource = pgTable(
  "oauth_client_resource",
  {
    id: text("id").primaryKey(),
    clientId: oauthClientReference(),
    resourceId: text("resource_id")
      .notNull()
      .references(() => oauthResource.identifier, { onDelete: "cascade" }),
    metadata: jsonb("metadata"),
    createdAt: instant("created_at"),
  },
  (table) => [uniqueIndex("oauth_client_resource_pair").on(table.clientId, table.resourceId)],
);

export const oauthRefreshToken = pgTable("oauth_refresh_token", {
  id: text("id").primaryKey(),
  token: text("token").notNull().unique(),
  clientId: oauthClientReference(),
  sessionId: text("session_id").references(() => householdSession.id, { onDelete: "set null" }),
  userId: householdUserReference(),
  referenceId: text("reference_id"),
  authorizationCodeId: text("authorization_code_id"),
  resources: text("resources").array(),
  requestedUserInfoClaims: text("requested_user_info_claims").array(),
  expiresAt: instant("expires_at").notNull(),
  createdAt: instant("created_at").notNull(),
  revoked: instant("revoked"),
  rotatedAt: instant("rotated_at"),
  rotationReplayResponse: text("rotation_replay_response"),
  rotationReplayExpiresAt: instant("rotation_replay_expires_at"),
  authTime: instant("auth_time"),
  confirmation: jsonb("confirmation"),
  scopes: text("scopes").array().notNull(),
});

/** Only tokens issued without a resource land here. MCP access tokens are signed and never stored. */
export const oauthAccessToken = pgTable("oauth_access_token", {
  id: text("id").primaryKey(),
  token: text("token").notNull().unique(),
  clientId: oauthClientReference(),
  sessionId: text("session_id").references(() => householdSession.id, { onDelete: "set null" }),
  userId: text("user_id").references(() => householdUser.id, { onDelete: "cascade" }),
  referenceId: text("reference_id"),
  authorizationCodeId: text("authorization_code_id"),
  resources: text("resources").array(),
  requestedUserInfoClaims: text("requested_user_info_claims").array(),
  refreshId: text("refresh_id").references(() => oauthRefreshToken.id, { onDelete: "cascade" }),
  expiresAt: instant("expires_at").notNull(),
  createdAt: instant("created_at").notNull(),
  revoked: instant("revoked"),
  confirmation: jsonb("confirmation"),
  scopes: text("scopes").array().notNull(),
});

/** Written while a person approves a connection. Receipty deletes the row afterwards, so every connection asks which printer. */
export const oauthConsent = pgTable("oauth_consent", {
  id: text("id").primaryKey(),
  clientId: oauthClientReference(),
  userId: text("user_id").references(() => householdUser.id, { onDelete: "cascade" }),
  referenceId: text("reference_id"),
  resources: text("resources").array(),
  requestedUserInfoClaims: text("requested_user_info_claims").array(),
  scopes: text("scopes").array().notNull(),
  createdAt: instant("created_at").notNull(),
  updatedAt: instant("updated_at").notNull(),
});

/** Makes a client's signed sign-in assertion usable once. */
export const oauthClientAssertion = pgTable("oauth_client_assertion", {
  id: text("id").primaryKey(),
  expiresAt: instant("expires_at").notNull(),
});

/** Better Auth's Drizzle adapter finds its tables by these model names. */
export const betterAuthTables = {
  user: householdUser,
  account: householdAuthAccount,
  session: householdSession,
  verification: householdVerification,
  passkey: householdPasskey,
  jwks: authSigningKey,
  oauthClient,
  oauthResource,
  oauthClientResource,
  oauthRefreshToken,
  oauthAccessToken,
  oauthConsent,
  oauthClientAssertion,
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
    // The enums type these columns in TypeScript only. The database stores any text, so reads check the value.
    icon: text("icon", { enum: printerIcons }).default("pip").notNull(),
    color: text("color", { enum: printerColors }).default("blue").notNull(),
    // How the built-in agent speaks as this printer. New printers start with defaultPrinterVoice.
    voice: text("voice").default(defaultPrinterVoice).notNull(),
    // A daily range, in the printer's own time zone, during which slips wait. An end before the start is the next day.
    quietStart: time("quiet_start"),
    quietEnd: time("quiet_end"),
    timeZone: text("time_zone"),
    // Set in the transaction that queues the welcome slip, so it prints once.
    welcomeQueuedAt: instant("welcome_queued_at"),
  },
  (table) => [
    uniqueIndex("printer_current_period")
      .on(table.deviceId)
      .where(sql`${table.closedAt} IS NULL`),
    check(
      "printer_quiet_hours_complete",
      sql`(${table.quietStart} IS NULL) = (${table.quietEnd} IS NULL) AND (${table.quietStart} IS NULL) = (${table.timeZone} IS NULL)`,
    ),
    check("printer_quiet_hours_not_empty", sql`${table.quietStart} <> ${table.quietEnd}`),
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
  (table) => [
    primaryKey({ columns: [table.periodId, table.userId] }),
    // A person's printers, where almost every check of who may do what starts.
    index("printer_member_user").on(table.userId),
  ],
);

/**
 * One person's permission for a script or an MCP client to print on one printer.
 * A script holds a token, stored only as a hash. An MCP client signs in over OAuth and is known by its client ID.
 */
export const printerGrant = pgTable(
  "printer_grant",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownershipPeriodId: uuid("ownership_period_id")
      .notNull()
      .references(() => printerOwnership.id),
    userId: householdUserReference(),
    displayLabel: text("display_label").notNull(),
    scriptTokenHash: text("script_token_hash").unique(),
    oauthClientId: text("oauth_client_id").references(() => oauthClient.clientId, { onDelete: "cascade" }),
    createdAt: instant("created_at").defaultNow().notNull(),
    revokedAt: instant("revoked_at"),
  },
  (table) => [
    index("printer_grant_owner").on(table.userId, table.ownershipPeriodId),
    // An MCP client prints on one printer per person. Connecting it again replaces the earlier grant.
    uniqueIndex("printer_grant_mcp_connection")
      .on(table.userId, table.oauthClientId)
      .where(sql`${table.oauthClientId} IS NOT NULL AND ${table.revokedAt} IS NULL`),
    check(
      "printer_grant_one_credential",
      sql`(${table.scriptTokenHash} IS NULL) <> (${table.oauthClientId} IS NULL)`,
    ),
  ],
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
    // The group message this slip carries, when it carries one. Its jobs are the message's deliveries.
    messageId: uuid("message_id").references((): AnyPgColumn => message.id, { onDelete: "cascade" }),
    // The booth keepsake whose strip this slip is. Deleting the keepsake early cancels unprinted strips.
    keepsakeId: uuid("keepsake_id").references((): AnyPgColumn => keepsake.id),
  },
  (table) => [
    index("print_job_delivery_order").on(table.ownershipPeriodId, table.state, table.createdAt),
    // A printer's latest jobs, newest first, for its console.
    index("print_job_printer_history").on(table.ownershipPeriodId, table.createdAt),
    index("print_job_message").on(table.messageId),
    index("print_job_keepsake").on(table.keepsakeId),
    uniqueIndex("print_job_lease_token").on(table.leaseTokenHash),
    uniqueIndex("print_job_idempotency").on(table.printerGrantId, table.idempotencyKey),
    // A job a member submits without a grant, such as one Eve prints for them, is keyed to that person and printer.
    uniqueIndex("print_job_member_idempotency")
      .on(table.ownershipPeriodId, table.submittedByUserId, table.idempotencyKey)
      .where(sql`${table.printerGrantId} IS NULL`),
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

export const claimSignupAttempt = pgTable(
  "claim_signup_attempt",
  {
    cookieDigest: text("cookie_digest").primaryKey(),
    claimId: uuid("claim_id")
      .notNull()
      .references(() => printerClaim.id),
    userId: uuid("user_id").defaultRandom().notNull().unique(),
    displayName: text("display_name").notNull(),
    expiresAt: instant("expires_at").notNull(),
  },
  (table) => [index("claim_signup_attempt_expires").on(table.expiresAt)],
);

/** The chat a person has open with a printer's agent: the eve session the chat page resumes. */
export const agentThread = pgTable(
  "agent_thread",
  {
    userId: householdUserReference(),
    ownershipPeriodId: uuid("ownership_period_id")
      .notNull()
      .references(() => printerOwnership.id),
    eveSessionId: text("eve_session_id").notNull().unique(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.ownershipPeriodId] })],
);

/**
 * A person's chat with a printer's agent, kept so they can read it again or continue it. eve deletes
 * its own copy when the chat's session ends, so this is the only one. Kept until 90 days after it
 * was last used.
 */
export const agentChat = pgTable(
  "agent_chat",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: householdUserReference(),
    ownershipPeriodId: uuid("ownership_period_id")
      .notNull()
      .references(() => printerOwnership.id),
    // The eve session that adds to the chat now. Continuing the chat moves it to a new session.
    eveSessionId: text("eve_session_id").notNull().unique(),
    // The first words the person wrote.
    title: text("title").notNull(),
    lastActiveAt: instant("last_active_at").defaultNow().notNull(),
  },
  (table) => [
    index("agent_chat_list").on(table.userId, table.ownershipPeriodId, table.lastActiveAt),
    index("agent_chat_last_active").on(table.lastActiveAt),
  ],
);

/** One finished turn of a chat: what the person wrote, Eve's reply, and the slips Eve printed. */
export const agentChatTurn = pgTable(
  "agent_chat_turn",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    chatId: uuid("chat_id")
      .notNull()
      .references(() => agentChat.id, { onDelete: "cascade" }),
    // eve's turn IDs repeat across sessions, so a turn is known by both.
    eveSessionId: text("eve_session_id").notNull(),
    eveTurnId: text("eve_turn_id").notNull(),
    personText: text("person_text").notNull(),
    replyMarkdown: text("reply_markdown").notNull(),
    printJobIds: uuid("print_job_ids").array().notNull(),
    settledAt: instant("settled_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("agent_chat_turn_eve_turn").on(table.eveSessionId, table.eveTurnId),
    index("agent_chat_turn_order").on(table.chatId, table.settledAt),
  ],
);

/** What one model answer cost. A printer's spend for a month is the sum of its rows. */
export const aiUsageEvent = pgTable(
  "ai_usage_event",
  {
    // eve's key for one delivery of one usage event, so a repeated delivery is counted once.
    eventIdempotencyKey: text("event_idempotency_key").primaryKey(),
    ownershipPeriodId: uuid("ownership_period_id")
      .notNull()
      .references(() => printerOwnership.id),
    costUsd: numeric("cost_usd", { precision: 12, scale: 6, mode: "number" }).notNull(),
    recordedAt: instant("recorded_at").defaultNow().notNull(),
  },
  (table) => [index("ai_usage_event_printer_month").on(table.ownershipPeriodId, table.recordedAt)],
);

/** A set of printers whose people send each other slips. Printers join a group, and people take part through their printers. */
export const printerGroup = pgTable(
  "printer_group",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    name: text("name").notNull(),
    // The group's photo, a `group` media kept until it is replaced. Without one, the group shows its printers' colors.
    imageMediaId: uuid("image_media_id").references((): AnyPgColumn => media.id, { onDelete: "set null" }),
  },
  // Who may see a photo looks it up by its media ID.
  (table) => [index("printer_group_image").on(table.imageMediaId)],
);

/** A printer's membership of a group, for one household's ownership of it. A transferred printer drops out. */
export const groupPrinter = pgTable(
  "group_printer",
  {
    groupId: uuid("group_id")
      .notNull()
      .references(() => printerGroup.id, { onDelete: "cascade" }),
    ownershipPeriodId: uuid("ownership_period_id")
      .notNull()
      .references(() => printerOwnership.id),
    // For the feed's "pip joined Friday Friends". Rows from before this column have none and show no line.
    joinedAt: instant("joined_at"),
  },
  (table) => [
    primaryKey({ columns: [table.groupId, table.ownershipPeriodId] }),
    // A printer's groups.
    index("group_printer_printer").on(table.ownershipPeriodId),
  ],
);

/** A printed, reusable invitation. Until it expires, anyone holding it can add one of their printers to the group. */
export const groupInvite = pgTable("group_invite", {
  id: uuid("id").defaultRandom().primaryKey(),
  groupId: uuid("group_id")
    .notNull()
    .references(() => printerGroup.id, { onDelete: "cascade" }),
  secretHash: text("secret_hash").notNull(),
  expiresAt: instant("expires_at").notNull(),
});

/**
 * A photo or a short silent clip a person took. The file lives in private Vercel Blob storage,
 * named by this row's ID, and every read checks that it has not expired.
 */
export const media = pgTable(
  "media",
  {
    id: uuid("id").primaryKey(),
    ownerUserId: text("owner_user_id")
      .notNull()
      .references(() => householdUser.id, { onDelete: "cascade" }),
    // A `profile` or `group` photo is a person's or a group's picture; `agent` is an image on an agent-printed slip.
    kind: text("kind", { enum: ["photo", "clip", "profile", "group", "agent"] }).notNull(),
    // A clip is the moment around a photo. Whoever may see the photo may see its clip.
    clipOfMediaId: uuid("clip_of_media_id").references((): AnyPgColumn => media.id),
    contentType: text("content_type").notNull(),
    byteSize: integer("byte_size").notNull(),
    // A camera photo's full-size original, kept in Blob beside it for the same 30 days. Null when there is none.
    originalByteSize: integer("original_byte_size"),
    createdAt: instant("created_at").defaultNow().notNull(),
    // Null for a profile or group photo in use, which is kept until it is replaced.
    expiresAt: instant("expires_at"),
  },
  (table) => [
    index("media_owner").on(table.ownerUserId, table.createdAt),
    uniqueIndex("media_clip_of")
      .on(table.clipOfMediaId)
      .where(sql`${table.clipOfMediaId} IS NOT NULL`),
    check("media_kind", sql`${table.kind} IN ('photo', 'clip', 'profile', 'group', 'agent')`),
    check("media_clip_of_a_photo", sql`(${table.kind} = 'clip') = (${table.clipOfMediaId} IS NOT NULL)`),
  ],
);

/** Something a person sent to a group, to some of its printers, or to one person in it. Its print jobs are its deliveries. */
export const message = pgTable(
  "message",
  {
    // Chosen by the sender's browser, so a retried send is the same message.
    id: uuid("id").primaryKey(),
    groupId: uuid("group_id")
      .notNull()
      .references(() => printerGroup.id, { onDelete: "cascade" }),
    senderUserId: text("sender_user_id")
      .notNull()
      .references(() => householdUser.id, { onDelete: "cascade" }),
    // Who may read it on screen. everyone: all of the group, including people who join later.
    // printers: the sender and the people at the printers it went to. person: the sender and that person.
    audience: text("audience", { enum: ["everyone", "printers", "person"] }).notNull(),
    addressedToUserId: text("addressed_to_user_id").references(() => householdUser.id, { onDelete: "cascade" }),
    // Empty when the message is only a photo.
    body: text("body").notNull(),
    photoMediaId: uuid("photo_media_id").references(() => media.id),
    createdAt: instant("created_at").defaultNow().notNull(),
    // A reply window, set all together: when replies close, the hash of the secret in the slip's
    // code, and the sender's printer, where the replies print as a digest.
    replyDeadline: instant("reply_deadline"),
    replySecretHash: text("reply_secret_hash"),
    digestOwnershipPeriodId: uuid("digest_ownership_period_id").references(() => printerOwnership.id),
    // Set once, when the sender's printer first asks for paper after the deadline.
    repliesClosedAt: instant("replies_closed_at"),
    // Set once the digest is either queued or confirmed unneeded (zero replies / destination gone).
    digestSettledAt: instant("digest_settled_at"),
    // The hash of the secret in the digest slip's code. Null when the window closed without replies.
    digestSecretHash: text("digest_secret_hash"),
    // Set on the message that shares another message's reply digest with the group.
    sharesDigestOfMessageId: uuid("shares_digest_of_message_id").references((): AnyPgColumn => message.id, {
      onDelete: "cascade",
    }),
  },
  (table) => [
    index("message_group_feed").on(table.groupId, table.createdAt, table.id),
    index("message_sender").on(table.senderUserId),
    // Who may see a photo looks it up by its media ID.
    index("message_photo").on(table.photoMediaId),
    index("message_open_reply_window")
      .on(table.digestOwnershipPeriodId, table.replyDeadline)
      .where(sql`${table.digestSettledAt} IS NULL AND ${table.replyDeadline} IS NOT NULL`),
    // A digest is shared at most once.
    uniqueIndex("message_shared_digest").on(table.sharesDigestOfMessageId),
    check(
      "message_audience",
      sql`${table.audience} IN ('everyone', 'printers', 'person') AND (${table.audience} = 'person') = (${table.addressedToUserId} IS NOT NULL)`,
    ),
    check("message_has_content", sql`${table.body} <> '' OR ${table.photoMediaId} IS NOT NULL`),
    check(
      "message_reply_window",
      sql`(${table.replyDeadline} IS NULL) = (${table.replySecretHash} IS NULL) AND (${table.replyDeadline} IS NULL) = (${table.digestOwnershipPeriodId} IS NULL)`,
    ),
  ],
);

/** Images embedded in a rich group receipt. Keeps referenced media protected and readable by everyone who may read the message. */
export const messageMedia = pgTable(
  "message_media",
  {
    messageId: uuid("message_id")
      .notNull()
      .references(() => message.id, { onDelete: "cascade" }),
    mediaId: uuid("media_id")
      .notNull()
      .references(() => media.id),
  },
  (table) => [
    primaryKey({ columns: [table.messageId, table.mediaId] }),
    index("message_media_media").on(table.mediaId),
  ],
);

/** A person's one reply to a message, sent from the code on the slip before the deadline. */
export const messageReply = pgTable(
  "message_reply",
  {
    messageId: uuid("message_id")
      .notNull()
      .references(() => message.id, { onDelete: "cascade" }),
    authorUserId: text("author_user_id")
      .notNull()
      .references(() => householdUser.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    createdAt: instant("created_at").defaultNow().notNull(),
  },
  (table) => [primaryKey({ columns: [table.messageId, table.authorUserId] })],
);

/** A to-do list. A personal list belongs to one person. A shared list belongs to a printer and whoever is at it now. */
export const todoList = pgTable(
  "todo_list",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    name: text("name").notNull(),
    ownerUserId: text("owner_user_id").references(() => householdUser.id, { onDelete: "cascade" }),
    ownershipPeriodId: uuid("ownership_period_id").references(() => printerOwnership.id),
    createdAt: instant("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("todo_list_owner").on(table.ownerUserId),
    index("todo_list_printer").on(table.ownershipPeriodId),
    check("todo_list_one_owner", sql`(${table.ownerUserId} IS NULL) <> (${table.ownershipPeriodId} IS NULL)`),
  ],
);

/** A task on a list. Its tag is a free word, such as a person's name, and grants nothing. */
export const todoTask = pgTable(
  "todo_task",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    listId: uuid("list_id")
      .notNull()
      .references(() => todoList.id, { onDelete: "cascade" }),
    text: text("text").notNull(),
    tag: text("tag").default("").notNull(),
    completedAt: instant("completed_at"),
    // Tasks keep the order they were added in. A task restored after a delete keeps its place.
    createdAt: instant("created_at").defaultNow().notNull(),
  },
  (table) => [index("todo_task_list").on(table.listId, table.createdAt)],
);

/** A note. A personal note belongs to one person. A shared note belongs to a printer and whoever is at it now. */
export const note = pgTable(
  "note",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    title: text("title").notNull(),
    body: text("body").default("").notNull(),
    ownerUserId: text("owner_user_id").references(() => householdUser.id, { onDelete: "cascade" }),
    ownershipPeriodId: uuid("ownership_period_id").references(() => printerOwnership.id),
    ...timestamps(),
  },
  (table) => [
    index("note_owner").on(table.ownerUserId, table.updatedAt),
    index("note_printer").on(table.ownershipPeriodId, table.updatedAt),
    check("note_one_owner", sql`(${table.ownerUserId} IS NULL) <> (${table.ownershipPeriodId} IS NULL)`),
  ],
);

/**
 * A Photo Booth capture: three photos with their clips and captions, printed as strips. The strip's
 * code opens it for 48 hours to whoever holds the paper. After that only people who may see the
 * strip can, and after 30 days no one can.
 */
export const keepsake = pgTable(
  "keepsake",
  {
    // Chosen by the browser, so a retried print makes one keepsake.
    id: uuid("id").primaryKey(),
    ownerUserId: text("owner_user_id")
      .notNull()
      .references(() => householdUser.id, { onDelete: "cascade" }),
    // The printer the booth ran from. Its AI allowance pays for the captions.
    ownershipPeriodId: uuid("ownership_period_id")
      .notNull()
      .references(() => printerOwnership.id),
    // Set when the strips went to a group. Who may read that message may open the keepsake.
    messageId: uuid("message_id").references(() => message.id, { onDelete: "cascade" }),
    // The hash of the paper's secret. Null for strips to one person, who must sign in.
    secretHash: text("secret_hash"),
    // Roast or Compliment. Null when the strip printed without captions.
    tone: text("tone", { enum: ["Roast", "Compliment"] }),
    // What went wrong, such as captions that could not be written. Shown on the keepsake only.
    notice: text("notice").default("").notNull(),
    createdAt: instant("created_at").defaultNow().notNull(),
    guestAccessUntil: instant("guest_access_until").notNull(),
    expiresAt: instant("expires_at").notNull(),
    // Set when the person who took the photos deletes them early.
    deletedAt: instant("deleted_at"),
  },
  (table) => [uniqueIndex("keepsake_message").on(table.messageId)],
);

/** One of a keepsake's three photos, with its clip and caption. */
export const keepsakeShot = pgTable(
  "keepsake_shot",
  {
    keepsakeId: uuid("keepsake_id")
      .notNull()
      .references(() => keepsake.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    photoMediaId: uuid("photo_media_id")
      .notNull()
      .references(() => media.id),
    clipMediaId: uuid("clip_media_id").references(() => media.id),
    caption: text("caption"),
  },
  (table) => [
    primaryKey({ columns: [table.keepsakeId, table.position] }),
    // Who may see a photo or clip looks it up by its media ID.
    index("keepsake_shot_photo").on(table.photoMediaId),
    index("keepsake_shot_clip").on(table.clipMediaId),
  ],
);


/**
 * A browser or installed app where a person turned on notifications. Their push service's address
 * and keys come from the browser, and are deleted when the push service says the address is gone.
 */
export const pushSubscription = pgTable(
  "push_subscription",
  {
    endpoint: text("endpoint").primaryKey(),
    userId: householdUserReference(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    createdAt: instant("created_at").notNull().defaultNow(),
  },
  (table) => [index("push_subscription_user").on(table.userId)],
);
