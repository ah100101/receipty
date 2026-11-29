import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { deviceRegistration, printerGrant, printerMember, printerOwnership } from "@/db/schema";
import { database } from "@/lib/database";
import { memberPrinters } from "@/lib/household/membership";
import { randomSecret, secretHash } from "@/lib/secrets";

// A grant lets a script print on one printer for the person who created it. It works only while
// it is not revoked, the printer's ownership period is open and that person is still a member.
// Those are checked on every request, so leaving or transferring a printer ends its grants.

/** Who a request acts as once its token has been checked. */
export type PrinterGrantAuthority = { printerGrantId: string; ownershipPeriodId: string; userId: string };

export const maximumGrantLabelCharacters = 60;
const scriptTokenPattern = /^ps_[A-Za-z0-9_-]{43}$/;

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
  const scriptToken = "ps_" + randomSecret();
  const [grant] = await database()
    .insert(printerGrant)
    .values({ ownershipPeriodId, userId: actor.userId, displayLabel, scriptTokenHash: secretHash(scriptToken) })
    .returning({ id: printerGrant.id });
  return { printerGrantId: grant.id, scriptToken };
}

/** A person's own working grants for one printer. Housemates never see each other's. */
export function listPrinterGrants(actor: { userId: string }, ownershipPeriodId: string) {
  return database()
    .select({ id: printerGrant.id, displayLabel: printerGrant.displayLabel, createdAt: printerGrant.createdAt })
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
  const revoked = await database()
    .update(printerGrant)
    .set({ revokedAt: sql`now()` })
    .where(
      and(eq(printerGrant.id, printerGrantId), eq(printerGrant.userId, actor.userId), isNull(printerGrant.revokedAt)),
    )
    .returning({ id: printerGrant.id });
  return revoked.length === 1;
}

export async function authorizeScriptToken(scriptToken: string): Promise<PrinterGrantAuthority | null> {
  if (!scriptTokenPattern.test(scriptToken)) return null;
  const [authority] = await database()
    .select({
      printerGrantId: printerGrant.id,
      ownershipPeriodId: printerGrant.ownershipPeriodId,
      userId: printerGrant.userId,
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
    .where(and(eq(printerGrant.scriptTokenHash, secretHash(scriptToken)), isNull(printerGrant.revokedAt)));
  return authority ?? null;
}
