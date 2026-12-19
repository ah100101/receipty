import { and, desc, eq, inArray, isNull, sql, type SQL } from "drizzle-orm";
import { deviceRegistration, oauthRefreshToken, printerGrant, printerMember, printerOwnership } from "@/db/schema";
import { database } from "@/lib/database";
import { memberPrinters } from "@/lib/household/membership";
import { randomSecret, secretHash } from "@/lib/secrets";

// A grant lets a script or an MCP client print on one printer for the person who created it.
// It works only while it is not revoked, the printer's ownership period is open and that person
// is still a member. Those are checked on every request, so leaving or transferring a printer
// ends its grants.

/** Who a request acts as once its credential has been checked. */
export type PrinterGrantAuthority = { printerGrantId: string; ownershipPeriodId: string; userId: string };

export const maximumGrantLabelCharacters = 60;
const scriptTokenPattern = /^rcpt_[A-Za-z0-9_-]{43}$/;
const mcpTokenClockSkewSeconds = 2;

type DatabaseExecutor = Pick<ReturnType<typeof database>, "update">;

/**
 * Rejects an earlier MCP JWT that predates a revoked-and-reconnected grant.
 * Both `grantCreatedAt` and JWT `iat` use the app server's wall clock, with a tiny skew allowance
 * across concurrent instances.
 */
export function isMcpTokenFreshForGrant(tokenIssuedAtSeconds: number, grantCreatedAt: Date): boolean {
  if (!Number.isFinite(tokenIssuedAtSeconds)) return false;
  return tokenIssuedAtSeconds >= Math.floor(grantCreatedAt.getTime() / 1000) - mcpTokenClockSkewSeconds;
}

async function revokeOAuthRefreshTokens(
  executor: DatabaseExecutor,
  userId: string,
  oauthClientIds: string[],
): Promise<void> {
  const uniqueClientIds = [...new Set(oauthClientIds.filter(Boolean))];
  if (!uniqueClientIds.length) return;
  await executor
    .update(oauthRefreshToken)
    .set({ revoked: sql`now()` })
    .where(
      and(
        eq(oauthRefreshToken.userId, userId),
        inArray(oauthRefreshToken.clientId, uniqueClientIds),
        isNull(oauthRefreshToken.revoked),
      ),
    );
}

/** Returns the new token once. Only its hash is stored. Null when the person is not a member of the printer. */
export async function createScriptToken(
  actor: { userId: string },
  ownershipPeriodId: string,
  displayLabel: string,
): Promise<{ printerGrantId: string; scriptToken: string } | null> {
  if (!displayLabel || displayLabel.length > maximumGrantLabelCharacters)
    throw new Error(`A grant label needs 1 to ${maximumGrantLabelCharacters} characters`);
  const [printer] = await memberPrinters(actor.userId, ownershipPeriodId);
  if (!printer) return null;
  const scriptToken = "rcpt_" + randomSecret();
  const [grant] = await database()
    .insert(printerGrant)
    .values({ ownershipPeriodId, userId: actor.userId, displayLabel, scriptTokenHash: secretHash(scriptToken) })
    .returning({ id: printerGrant.id });
  return { printerGrantId: grant.id, scriptToken };
}

/**
 * Points an MCP client at one of the person's printers, replacing the printer it had before.
 * False when the person is not a member of the printer.
 */
export async function connectMcpClient(
  actor: { userId: string },
  ownershipPeriodId: string,
  oauthClientId: string,
  displayLabel: string,
): Promise<boolean> {
  if (!displayLabel || displayLabel.length > maximumGrantLabelCharacters)
    throw new Error(`A grant label needs 1 to ${maximumGrantLabelCharacters} characters`);
  const [printer] = await memberPrinters(actor.userId, ownershipPeriodId);
  if (!printer) return false;
  await database().transaction(async (transaction) => {
    await transaction
      .update(printerGrant)
      .set({ revokedAt: sql`now()` })
      .where(
        and(
          eq(printerGrant.userId, actor.userId),
          eq(printerGrant.oauthClientId, oauthClientId),
          isNull(printerGrant.revokedAt),
        ),
      );
    await revokeOAuthRefreshTokens(transaction, actor.userId, [oauthClientId]);
    await transaction
      .insert(printerGrant)
      .values({ ownershipPeriodId, userId: actor.userId, displayLabel, oauthClientId, createdAt: new Date() });
  });
  return true;
}

/** The printer an MCP client is currently connected to for this person, if any. */
export async function findActiveMcpClientPrinter(
  actor: { userId: string },
  oauthClientId: string,
): Promise<{ id: string; name: string } | null> {
  const [connected] = await database()
    .select({
      id: printerOwnership.id,
      name: printerOwnership.name,
    })
    .from(printerGrant)
    .innerJoin(
      printerOwnership,
      and(eq(printerOwnership.id, printerGrant.ownershipPeriodId), isNull(printerOwnership.closedAt)),
    )
    .innerJoin(
      deviceRegistration,
      and(eq(deviceRegistration.deviceId, printerOwnership.deviceId), isNull(deviceRegistration.revokedAt)),
    )
    .innerJoin(
      printerMember,
      and(eq(printerMember.periodId, printerGrant.ownershipPeriodId), eq(printerMember.userId, printerGrant.userId)),
    )
    .where(
      and(
        eq(printerGrant.userId, actor.userId),
        eq(printerGrant.oauthClientId, oauthClientId),
        isNull(printerGrant.revokedAt),
      ),
    );
  return connected ?? null;
}

/** A person's own working grants for one printer. Housemates never see each other's. */
export function listPrinterGrants(actor: { userId: string }, ownershipPeriodId: string) {
  return database()
    .select({
      id: printerGrant.id,
      displayLabel: printerGrant.displayLabel,
      createdAt: printerGrant.createdAt,
      isMcpConnection: sql<boolean>`${printerGrant.oauthClientId} IS NOT NULL`,
    })
    .from(printerGrant)
    .innerJoin(
      printerOwnership,
      and(eq(printerOwnership.id, printerGrant.ownershipPeriodId), isNull(printerOwnership.closedAt)),
    )
    .innerJoin(
      printerMember,
      and(eq(printerMember.periodId, printerGrant.ownershipPeriodId), eq(printerMember.userId, printerGrant.userId)),
    )
    .where(
      and(
        eq(printerGrant.userId, actor.userId),
        eq(printerGrant.ownershipPeriodId, ownershipPeriodId),
        isNull(printerGrant.revokedAt),
      ),
    )
    .orderBy(desc(printerGrant.createdAt), printerGrant.id);
}

/** True when the person owned the grant and it was still working. */
export async function revokePrinterGrant(actor: { userId: string }, printerGrantId: string): Promise<boolean> {
  return database().transaction(async (transaction) => {
    const revoked = await transaction
      .update(printerGrant)
      .set({ revokedAt: sql`now()` })
      .where(
        and(eq(printerGrant.id, printerGrantId), eq(printerGrant.userId, actor.userId), isNull(printerGrant.revokedAt)),
      )
      .returning({ id: printerGrant.id, oauthClientId: printerGrant.oauthClientId });
    if (revoked.length !== 1) return false;
    if (revoked[0].oauthClientId) {
      await revokeOAuthRefreshTokens(transaction, actor.userId, [revoked[0].oauthClientId]);
    }
    return true;
  });
}

/** Revokes every script token and MCP grant (plus its refresh tokens) a person held at a printer they just left. */
export async function revokeMemberPrinterGrants(
  executor: DatabaseExecutor,
  userId: string,
  ownershipPeriodId: string,
): Promise<void> {
  const revoked = await executor
    .update(printerGrant)
    .set({ revokedAt: sql`now()` })
    .where(
      and(
        eq(printerGrant.userId, userId),
        eq(printerGrant.ownershipPeriodId, ownershipPeriodId),
        isNull(printerGrant.revokedAt),
      ),
    )
    .returning({ oauthClientId: printerGrant.oauthClientId });
  await revokeOAuthRefreshTokens(
    executor,
    userId,
    revoked.flatMap((grant) => (grant.oauthClientId ? [grant.oauthClientId] : [])),
  );
}

/** The working grant that holds this credential, if there is one. */
async function findWorkingGrant(
  holdsCredential: SQL | undefined,
): Promise<(PrinterGrantAuthority & { createdAt: Date }) | null> {
  const [authority] = await database()
    .select({
      printerGrantId: printerGrant.id,
      ownershipPeriodId: printerGrant.ownershipPeriodId,
      userId: printerGrant.userId,
      createdAt: printerGrant.createdAt,
    })
    .from(printerGrant)
    .innerJoin(
      printerOwnership,
      and(eq(printerOwnership.id, printerGrant.ownershipPeriodId), isNull(printerOwnership.closedAt)),
    )
    .innerJoin(
      deviceRegistration,
      and(eq(deviceRegistration.deviceId, printerOwnership.deviceId), isNull(deviceRegistration.revokedAt)),
    )
    .innerJoin(
      printerMember,
      and(eq(printerMember.periodId, printerGrant.ownershipPeriodId), eq(printerMember.userId, printerGrant.userId)),
    )
    .where(and(holdsCredential, isNull(printerGrant.revokedAt)));
  return authority ?? null;
}

export async function authorizeScriptToken(scriptToken: string): Promise<PrinterGrantAuthority | null> {
  if (!scriptTokenPattern.test(scriptToken)) return null;
  const grant = await findWorkingGrant(eq(printerGrant.scriptTokenHash, secretHash(scriptToken)));
  return grant
    ? { printerGrantId: grant.printerGrantId, ownershipPeriodId: grant.ownershipPeriodId, userId: grant.userId }
    : null;
}

/** The printer an MCP client may print on for the person who signed it in. The access token itself is verified by the caller. */
export async function authorizeMcpClient(tokenHolder: {
  userId: string;
  oauthClientId: string;
  issuedAt?: number;
}): Promise<PrinterGrantAuthority | null> {
  const grant = await findWorkingGrant(
    and(eq(printerGrant.userId, tokenHolder.userId), eq(printerGrant.oauthClientId, tokenHolder.oauthClientId)),
  );
  if (!grant) return null;
  if (tokenHolder.issuedAt !== undefined && !isMcpTokenFreshForGrant(tokenHolder.issuedAt, grant.createdAt)) {
    return null;
  }
  return { printerGrantId: grant.printerGrantId, ownershipPeriodId: grant.ownershipPeriodId, userId: grant.userId };
}
