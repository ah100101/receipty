import { and, eq, gt, isNull, lt, sql } from "drizzle-orm";
import {
  claimSignupAttempt as attempt,
  deviceRegistration as device,
  householdSession,
  householdUser as user,
  printerClaim as claim,
  printerMember as membership,
  printerOwnership as period,
} from "@/db/schema";
import { database } from "@/lib/database";
import { revokeMemberPrinterGrants } from "@/lib/print/grants";
import { cancelPendingPrintJobs } from "@/lib/print/jobs";
import { randomSecret, secretHash } from "@/lib/secrets";
import { uuidPattern } from "@/lib/uuid";

const claimDetails = {
  id: claim.id,
  digest: claim.digest,
  expiresAt: claim.expiresAt,
  unexpired: sql<boolean>`${claim.expiresAt} > now()`,
  replacedAt: claim.replacedAt,
  redeemedBy: claim.redeemedBy,
  invitedBy: claim.invitedBy,
};
export const attemptCookie = "receipty_signup";

export async function lookupClaim(id: string) {
  if (!uuidPattern.test(id)) return null;
  const [row] = await database()
    .select({ claim: claimDetails, period })
    .from(claim)
    .innerJoin(period, eq(period.id, claim.periodId))
    .innerJoin(device, eq(device.deviceId, period.deviceId))
    .where(and(eq(claim.id, id), isNull(device.revokedAt)));
  return row ?? null;
}

function claimIsOpen(row: Awaited<ReturnType<typeof lookupClaim>>) {
  return (
    row &&
    !row.period.closedAt &&
    (row.claim.invitedBy ? !!row.period.firstMember : !row.period.firstMember) &&
    !row.claim.redeemedBy &&
    !row.claim.replacedAt &&
    row.claim.unexpired
  );
}

export async function startSignup(id: string, code: string, name: string) {
  const row = await lookupClaim(id);
  if (!row || !claimIsOpen(row) || row.claim.digest !== secretHash(code)) return null;
  const db = database();
  const cookie = randomSecret();
  await db.transaction(async (tx) => {
    await tx.delete(attempt).where(lt(attempt.expiresAt, sql`now()`));
    await tx
      .delete(user)
      .where(and(isNull(user.admittedAt), lt(user.createdAt, sql`now() - interval '1 day'`)));
    await tx.insert(attempt).values({
      cookieDigest: secretHash(cookie),
      claimId: id,
      displayName: name,
      expiresAt: sql`now() + interval '5 minutes'`,
    });
  });
  return cookie;
}

export async function activeAttempt(cookie: string | undefined) {
  if (!cookie) return null;
  const [row] = await database()
    .select({ attempt, claim: claimDetails, period })
    .from(attempt)
    .innerJoin(claim, eq(claim.id, attempt.claimId))
    .innerJoin(period, eq(period.id, claim.periodId))
    .innerJoin(device, eq(device.deviceId, period.deviceId))
    .where(
      and(
        isNull(device.revokedAt),
        eq(attempt.cookieDigest, secretHash(cookie)),
        gt(attempt.expiresAt, sql`now()`),
      ),
    );
  return claimIsOpen(row) ? row.attempt : null;
}

export type ClaimRefusalReason = "invalid_code" | "session_expired" | "already_claimed" | "expired_or_used";

export type RedeemClaimResult =
  | { outcome: "redeemed"; printerId: string; joinedByInvitation: boolean }
  | { outcome: "refused"; reason: ClaimRefusalReason };

// Serialize membership changes with redemption and revalidate the session before admission. Returns the
// printer, and whether the slip was a member invitation rather than the printer's own claim slip.
export async function redeemClaim(
  id: string,
  code: string,
  identity: { userId: string; sessionId: string },
): Promise<RedeemClaimResult> {
  if (!uuidPattern.test(id)) return { outcome: "refused", reason: "invalid_code" };
  return database().transaction(async (tx): Promise<RedeemClaimResult> => {
    const [session] = await tx
      .select()
      .from(householdSession)
      .where(
        and(
          eq(householdSession.id, identity.sessionId),
          eq(householdSession.userId, identity.userId),
          gt(householdSession.expiresAt, sql`now()`),
        ),
      )
      .for("share");
    if (!session) return { outcome: "refused", reason: "session_expired" };
    const periodForClaim = tx.select({ id: claim.periodId }).from(claim).where(eq(claim.id, id));
    const deviceForClaim = tx
      .select({ id: period.deviceId })
      .from(period)
      .where(eq(period.id, periodForClaim));
    const [source] = await tx
      .select({ id: device.deviceId })
      .from(device)
      .where(and(eq(device.deviceId, deviceForClaim), isNull(device.revokedAt)))
      .for("share");
    if (!source) return { outcome: "refused", reason: "expired_or_used" };
    const [ownership] = await tx.select().from(period).where(eq(period.id, periodForClaim)).for("update");
    if (!ownership || ownership.closedAt) return { outcome: "refused", reason: "expired_or_used" };
    // Read the claim after acquiring the lock so a waiting retry sees the committed winner.
    const [current] = await tx.select(claimDetails).from(claim).where(eq(claim.id, id));
    if (!current || current.digest !== secretHash(code)) return { outcome: "refused", reason: "invalid_code" };
    const redeemed: RedeemClaimResult = {
      outcome: "redeemed",
      printerId: ownership.id,
      joinedByInvitation: Boolean(current.invitedBy),
    };
    const [member] = await tx
      .select({ id: membership.userId })
      .from(membership)
      .where(and(eq(membership.periodId, ownership.id), eq(membership.userId, identity.userId)));
    if (current.redeemedBy) {
      return member && current.redeemedBy === identity.userId
        ? redeemed
        : { outcome: "refused", reason: current.invitedBy ? "expired_or_used" : "already_claimed" };
    }
    if (!current.invitedBy && ownership.firstMember) return { outcome: "refused", reason: "already_claimed" };
    if (current.invitedBy && !ownership.firstMember) return { outcome: "refused", reason: "expired_or_used" };
    if (current.replacedAt || !current.unexpired) return { outcome: "refused", reason: "expired_or_used" };
    if (member) return redeemed;
    const [spent] = await tx
      .update(claim)
      .set({ redeemedBy: identity.userId })
      .where(
        and(
          eq(claim.id, id),
          isNull(claim.replacedAt),
          isNull(claim.redeemedBy),
          gt(claim.expiresAt, sql`now()`),
        ),
      )
      .returning({ printJobId: claim.printJobId });
    if (!spent) return { outcome: "refused", reason: "expired_or_used" };
    // A spent code must not print again after a lost acknowledgment.
    if (spent.printJobId) await cancelPendingPrintJobs(tx, [spent.printJobId]);
    if (!current.invitedBy)
      await tx.update(period).set({ firstMember: identity.userId }).where(eq(period.id, ownership.id));
    await tx.insert(membership).values({ userId: identity.userId, periodId: ownership.id });
    await tx
      .update(user)
      .set({ admittedAt: sql`coalesce(${user.admittedAt}, now())` })
      .where(eq(user.id, identity.userId));
    return redeemed;
  });
}

export async function leaveMembership(periodId: string, userId: string) {
  return database().transaction(async (tx) => {
    const [open] = await tx
      .select({ id: period.id })
      .from(period)
      .where(and(eq(period.id, periodId), isNull(period.closedAt)))
      .for("update");
    if (!open) return false;
    const removed = await tx
      .delete(membership)
      .where(and(eq(membership.periodId, periodId), eq(membership.userId, userId)))
      .returning({ id: membership.userId });
    if (!removed.length) return false;
    const retiredInvitations = await tx
      .update(claim)
      .set({ replacedAt: sql`now()` })
      .where(
        and(
          eq(claim.periodId, periodId),
          eq(claim.invitedBy, userId),
          isNull(claim.redeemedBy),
          isNull(claim.replacedAt),
        ),
      )
      .returning({ printJobId: claim.printJobId });
    await cancelPendingPrintJobs(
      tx,
      retiredInvitations.flatMap((invitation) => (invitation.printJobId ? [invitation.printJobId] : [])),
    );
    await revokeMemberPrinterGrants(tx, userId, periodId);
    return true;
  });
}
